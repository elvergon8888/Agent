import crypto from "node:crypto";
import type { SqliteDatabase } from "../db/client.js";
import { foldEvents, type SessionState, type StoredEvent } from "./fold.js";

export interface SessionSummary {
  id: string;
  parentId: string | null;
  title: string;
  agent: string;
  model: string;
  workspaceDir: string;
  createdAt: number;
  updatedAt: number;
}

export class SessionStore {
  constructor(private readonly db: SqliteDatabase) {}

  createSession(input: {
    id?: string;
    parentId?: string | null;
    title?: string;
    agent?: string;
    model?: string;
    workspaceDir: string;
  }): { session: SessionSummary; event: StoredEvent } {
    const id = input.id ?? crypto.randomUUID();
    const now = Date.now();
    const title = input.title ?? "New Session";
    const agent = input.agent ?? "build";
    const model = input.model ?? "";
    const parentId = input.parentId ?? null;

    const ev = this.appendEvent(id, "session.created", {
      parentId,
      title,
      agent,
      model,
      workspaceDir: input.workspaceDir,
      busy: false,
    });

    const session = this.getSessionSummary(id)!;
    return { session, event: ev };
  }

  appendEvent(aggregateId: string, type: string, data: Record<string, unknown>): StoredEvent {
    const now = Date.now();
    const eventId = crypto.randomUUID();

    return this.db.transaction(() => {
      const row = this.db
        .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM event WHERE aggregate_id = ?")
        .get<{ max_seq: number }>(aggregateId);
      const seq = (row?.max_seq ?? 0) + 1;
      const dataJson = JSON.stringify(data);

      this.db
        .prepare(
          "INSERT INTO event (id, aggregate_id, seq, type, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        )
        .run(eventId, aggregateId, seq, type, dataJson, now);

      this.applyProjection(aggregateId, seq, type, data, now, eventId);

      return {
        id: eventId,
        aggregateId,
        seq,
        type,
        data,
        createdAt: now,
      };
    });
  }

  private applyProjection(
    sessionId: string,
    seq: number,
    type: string,
    d: Record<string, unknown>,
    now: number,
    eventId: string
  ): void {
    switch (type) {
      case "session.created": {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO session (id, parent_id, title, agent, model, workspace_dir, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            sessionId,
            (d.parentId as string | null) ?? null,
            String(d.title ?? "New Session"),
            String(d.agent ?? "build"),
            String(d.model ?? ""),
            String(d.workspaceDir ?? ""),
            now,
            now
          );
        break;
      }

      case "session.updated": {
        const existing = this.getSessionSummary(sessionId);
        if (existing) {
          this.db
            .prepare(
              "UPDATE session SET title = ?, agent = ?, model = ?, updated_at = ? WHERE id = ?"
            )
            .run(
              typeof d.title === "string" ? d.title : existing.title,
              typeof d.agent === "string" ? d.agent : existing.agent,
              typeof d.model === "string" ? d.model : existing.model,
              now,
              sessionId
            );
        }
        break;
      }

      case "user.message":
      case "message.created": {
        const messageId = String(d.messageId ?? eventId);
        const role = String(d.role ?? (type === "user.message" ? "user" : "assistant"));
        this.db
          .prepare(
            `INSERT OR IGNORE INTO message (id, session_id, role, agent, model, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            messageId,
            sessionId,
            role,
            String(d.agent ?? "build"),
            String(d.model ?? ""),
            now
          );

        if (typeof d.text === "string" && d.text.length > 0) {
          this.db
            .prepare(
              `INSERT OR REPLACE INTO part (id, message_id, session_id, type, data_json, created_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            )
            .run(
              `${messageId}:text`,
              messageId,
              sessionId,
              "text",
              JSON.stringify({ text: d.text }),
              now
            );
        }
        this.db.prepare("UPDATE session SET updated_at = ? WHERE id = ?").run(now, sessionId);
        break;
      }

      case "message.part.updated": {
        const messageId = String(d.messageId ?? "");
        const partId = String(d.partId ?? eventId);
        const existing = this.db
          .prepare("SELECT data_json FROM part WHERE id = ?")
          .get<{ data_json: string }>(partId);

        let merged: Record<string, unknown> = {};
        if (existing) {
          try {
            merged = JSON.parse(existing.data_json) as Record<string, unknown>;
          } catch {
            merged = {};
          }
        }

        if (typeof d.delta === "string") {
          merged.text = String(merged.text ?? "") + d.delta;
        } else if (typeof d.text === "string") {
          merged.text = d.text;
        }
        for (const k of ["tool", "callId", "args", "result", "status", "filePath", "diff"]) {
          if (d[k] !== undefined) merged[k] = d[k];
        }

        this.db
          .prepare(
            `INSERT OR REPLACE INTO part (id, message_id, session_id, type, data_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            partId,
            messageId,
            sessionId,
            String(d.type ?? "text"),
            JSON.stringify(merged),
            now
          );
        this.db.prepare("UPDATE session SET updated_at = ? WHERE id = ?").run(now, sessionId);
        break;
      }

      case "tool.call.started": {
        const messageId = String(d.messageId ?? "");
        const callId = String(d.callId ?? eventId);
        const partId = `tool:${callId}`;
        this.db
          .prepare(
            `INSERT OR REPLACE INTO part (id, message_id, session_id, type, data_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            partId,
            messageId,
            sessionId,
            "tool_call",
            JSON.stringify({
              callId,
              tool: d.tool,
              args: d.args ?? {},
              status: "running",
            }),
            now
          );
        break;
      }

      case "tool.call.finished": {
        const callId = String(d.callId ?? "");
        const partId = `tool:${callId}`;
        const existing = this.db
          .prepare("SELECT message_id, data_json FROM part WHERE id = ?")
          .get<{ message_id: string; data_json: string }>(partId);
        if (existing) {
          const prev = JSON.parse(existing.data_json) as Record<string, unknown>;
          prev.result = d.result;
          prev.status = d.denied ? "denied" : d.isError ? "error" : "completed";
          this.db
            .prepare("UPDATE part SET data_json = ? WHERE id = ?")
            .run(JSON.stringify(prev), partId);
        }
        break;
      }

      case "todo.updated": {
        if (Array.isArray(d.todos)) {
          this.db.prepare("DELETE FROM todo WHERE session_id = ?").run(sessionId);
          const stmt = this.db.prepare(
            `INSERT INTO todo (id, session_id, content, status, priority, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          );
          for (const t of d.todos as Array<Record<string, unknown>>) {
            stmt.run(
              String(t.id ?? crypto.randomUUID()),
              sessionId,
              String(t.content ?? ""),
              String(t.status ?? "pending"),
              String(t.priority ?? "medium"),
              Number(t.createdAt ?? now)
            );
          }
        }
        break;
      }

      case "snapshot.created": {
        this.db
          .prepare(
            `INSERT INTO snapshot (id, session_id, seq, ref, tool, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            String(d.snapshotId ?? eventId),
            sessionId,
            seq,
            String(d.ref ?? ""),
            String(d.tool ?? ""),
            now
          );
        break;
      }

      case "permission.ask": {
        this.db
          .prepare(
            `INSERT OR REPLACE INTO permission (id, session_id, tool, args_json, decision, remember, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            String(d.permissionId ?? eventId),
            sessionId,
            String(d.tool ?? ""),
            JSON.stringify(d.args ?? {}),
            "pending",
            0,
            now
          );
        break;
      }

      case "permission.decided": {
        this.db
          .prepare("UPDATE permission SET decision = ?, remember = ? WHERE id = ?")
          .run(
            String(d.decision ?? "deny"),
            d.rememberForSession ? 1 : 0,
            String(d.permissionId ?? "")
          );
        break;
      }
    }
  }

  getEvents(aggregateId: string, sinceSeq = 0): StoredEvent[] {
    const rows = this.db
      .prepare(
        "SELECT id, aggregate_id, seq, type, data_json, created_at FROM event WHERE aggregate_id = ? AND seq > ? ORDER BY seq ASC"
      )
      .all<{
        id: string;
        aggregate_id: string;
        seq: number;
        type: string;
        data_json: string;
        created_at: number;
      }>(aggregateId, sinceSeq);

    return rows.map((r) => ({
      id: r.id,
      aggregateId: r.aggregate_id,
      seq: r.seq,
      type: r.type,
      data: JSON.parse(r.data_json) as Record<string, unknown>,
      createdAt: r.created_at,
    }));
  }

  getSessionState(sessionId: string): SessionState {
    const events = this.getEvents(sessionId, 0);
    return foldEvents(sessionId, events);
  }

  getSessionSummary(sessionId: string): SessionSummary | null {
    const row = this.db
      .prepare(
        "SELECT id, parent_id, title, agent, model, workspace_dir, created_at, updated_at FROM session WHERE id = ?"
      )
      .get<{
        id: string;
        parent_id: string | null;
        title: string;
        agent: string;
        model: string;
        workspace_dir: string;
        created_at: number;
        updated_at: number;
      }>(sessionId);
    if (!row) return null;
    return {
      id: row.id,
      parentId: row.parent_id,
      title: row.title,
      agent: row.agent,
      model: row.model,
      workspaceDir: row.workspace_dir,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  listSessions(): SessionSummary[] {
    const rows = this.db
      .prepare(
        "SELECT id, parent_id, title, agent, model, workspace_dir, created_at, updated_at FROM session ORDER BY updated_at DESC"
      )
      .all<{
        id: string;
        parent_id: string | null;
        title: string;
        agent: string;
        model: string;
        workspace_dir: string;
        created_at: number;
        updated_at: number;
      }>();
    return rows.map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      title: r.title,
      agent: r.agent,
      model: r.model,
      workspaceDir: r.workspace_dir,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  deleteSession(sessionId: string): boolean {
    return this.db.transaction(() => {
      this.db.prepare("DELETE FROM permission WHERE session_id = ?").run(sessionId);
      this.db.prepare("DELETE FROM snapshot WHERE session_id = ?").run(sessionId);
      this.db.prepare("DELETE FROM todo WHERE session_id = ?").run(sessionId);
      this.db.prepare("DELETE FROM part WHERE session_id = ?").run(sessionId);
      this.db.prepare("DELETE FROM message WHERE session_id = ?").run(sessionId);
      this.db.prepare("DELETE FROM event WHERE aggregate_id = ?").run(sessionId);
      const res = this.db.prepare("DELETE FROM session WHERE id = ?").run(sessionId);
      return res.changes > 0;
    });
  }

  getProjections(sessionId: string) {
    const session = this.getSessionSummary(sessionId);
    if (!session) return null;
    const messages = this.db
      .prepare("SELECT * FROM message WHERE session_id = ? ORDER BY created_at ASC")
      .all(sessionId);
    const parts = this.db
      .prepare("SELECT * FROM part WHERE session_id = ? ORDER BY created_at ASC")
      .all(sessionId);
    const todos = this.db
      .prepare("SELECT * FROM todo WHERE session_id = ? ORDER BY created_at ASC")
      .all(sessionId);
    const snapshots = this.db
      .prepare("SELECT * FROM snapshot WHERE session_id = ? ORDER BY seq ASC")
      .all(sessionId);
    return { session, messages, parts, todos, snapshots };
  }

  getDb(): SqliteDatabase {
    return this.db;
  }
}
