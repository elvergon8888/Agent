export interface StoredEvent {
  id: string;
  aggregateId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  createdAt: number;
}

export interface FoldedPart {
  id: string;
  messageId: string;
  type: "text" | "reasoning" | "tool_call" | "tool_result" | "diff" | "attachment";
  text?: string;
  tool?: string;
  callId?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  status?: "running" | "completed" | "error" | "denied";
  filePath?: string;
  diff?: string;
  createdAt: number;
}

export interface FoldedMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant" | "system" | "tool";
  agent: string;
  model: string;
  parts: FoldedPart[];
  createdAt: number;
}

export interface FoldedTodo {
  id: string;
  content: string;
  status: "pending" | "in_progress" | "completed" | "cancelled";
  priority: "low" | "medium" | "high";
  createdAt: number;
}

export interface FoldedSnapshot {
  id: string;
  seq: number;
  ref: string;
  tool: string;
  createdAt: number;
}

export interface FoldedPermission {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  decision: "pending" | "allow" | "deny";
  rememberForSession: boolean;
  createdAt: number;
}

export interface SessionState {
  sessionId: string;
  parentId: string | null;
  title: string;
  agent: string;
  model: string;
  lastSeq: number;
  busy: boolean;
  messages: FoldedMessage[];
  todos: FoldedTodo[];
  snapshots: FoldedSnapshot[];
  pendingPermissions: FoldedPermission[];
  rememberedPermissions: Record<string, "allow" | "deny">;
}

export function createInitialSessionState(sessionId: string): SessionState {
  return {
    sessionId,
    parentId: null,
    title: "New Session",
    agent: "build",
    model: "",
    lastSeq: 0,
    busy: false,
    messages: [],
    todos: [],
    snapshots: [],
    pendingPermissions: [],
    rememberedPermissions: {},
  };
}

export function foldEvent(state: SessionState, ev: StoredEvent): SessionState {
  const next: SessionState = {
    ...state,
    lastSeq: Math.max(state.lastSeq, ev.seq),
    messages: state.messages.map((m) => ({ ...m, parts: [...m.parts] })),
    todos: [...state.todos],
    snapshots: [...state.snapshots],
    pendingPermissions: [...state.pendingPermissions],
    rememberedPermissions: { ...state.rememberedPermissions },
  };

  const d = ev.data;

  switch (ev.type) {
    case "session.created":
    case "session.updated": {
      if (typeof d.parentId === "string" || d.parentId === null) {
        next.parentId = (d.parentId as string | null) ?? null;
      }
      if (typeof d.title === "string") next.title = d.title;
      if (typeof d.agent === "string") next.agent = d.agent;
      if (typeof d.model === "string") next.model = d.model;
      if (typeof d.busy === "boolean") next.busy = d.busy;
      break;
    }

    case "user.message":
    case "message.created": {
      const msgId = String(d.messageId ?? ev.id);
      if (!next.messages.some((m) => m.id === msgId)) {
        const parts: FoldedPart[] = [];
        if (typeof d.text === "string" && d.text.length > 0) {
          parts.push({
            id: `${msgId}:text`,
            messageId: msgId,
            type: "text",
            text: d.text,
            createdAt: ev.createdAt,
          });
        }
        next.messages.push({
          id: msgId,
          sessionId: next.sessionId,
          role: (d.role as FoldedMessage["role"]) ?? (ev.type === "user.message" ? "user" : "assistant"),
          agent: String(d.agent ?? next.agent),
          model: String(d.model ?? next.model),
          parts,
          createdAt: ev.createdAt,
        });
      }
      break;
    }

    case "message.part.updated": {
      const msgId = String(d.messageId ?? "");
      const partId = String(d.partId ?? ev.id);
      const msg = next.messages.find((m) => m.id === msgId);
      if (msg) {
        const existingIdx = msg.parts.findIndex((p) => p.id === partId);
        const partType = (d.type as FoldedPart["type"]) ?? "text";
        const delta = typeof d.delta === "string" ? d.delta : undefined;
        if (existingIdx >= 0) {
          const existing = msg.parts[existingIdx];
          msg.parts[existingIdx] = {
            ...existing,
            text: delta !== undefined ? (existing.text ?? "") + delta : (d.text as string | undefined) ?? existing.text,
            status: (d.status as FoldedPart["status"]) ?? existing.status,
            result: d.result !== undefined ? d.result : existing.result,
            diff: typeof d.diff === "string" ? d.diff : existing.diff,
            filePath: typeof d.filePath === "string" ? d.filePath : existing.filePath,
          };
        } else {
          msg.parts.push({
            id: partId,
            messageId: msgId,
            type: partType,
            text: delta ?? (typeof d.text === "string" ? d.text : ""),
            tool: typeof d.tool === "string" ? d.tool : undefined,
            callId: typeof d.callId === "string" ? d.callId : undefined,
            args: (d.args as Record<string, unknown> | undefined) ?? undefined,
            result: d.result,
            status: (d.status as FoldedPart["status"]) ?? undefined,
            filePath: typeof d.filePath === "string" ? d.filePath : undefined,
            diff: typeof d.diff === "string" ? d.diff : undefined,
            createdAt: ev.createdAt,
          });
        }
      }
      break;
    }

    case "tool.call.started": {
      const msgId = String(d.messageId ?? "");
      const callId = String(d.callId ?? ev.id);
      const msg = next.messages.find((m) => m.id === msgId);
      if (msg) {
        const partId = `tool:${callId}`;
        if (!msg.parts.some((p) => p.id === partId)) {
          msg.parts.push({
            id: partId,
            messageId: msgId,
            type: "tool_call",
            callId,
            tool: String(d.tool ?? "unknown"),
            args: (d.args as Record<string, unknown>) ?? {},
            status: "running",
            createdAt: ev.createdAt,
          });
        }
      }
      break;
    }

    case "tool.call.finished": {
      const msgId = String(d.messageId ?? "");
      const callId = String(d.callId ?? "");
      const msg = next.messages.find((m) => m.id === msgId);
      if (msg) {
        const partId = `tool:${callId}`;
        const idx = msg.parts.findIndex((p) => p.id === partId);
        if (idx >= 0) {
          msg.parts[idx] = {
            ...msg.parts[idx],
            result: d.result,
            status: d.denied ? "denied" : d.isError ? "error" : "completed",
          };
        }
      }
      break;
    }

    case "permission.ask": {
      const permId = String(d.permissionId ?? ev.id);
      if (!next.pendingPermissions.some((p) => p.id === permId)) {
        next.pendingPermissions.push({
          id: permId,
          tool: String(d.tool ?? ""),
          args: (d.args as Record<string, unknown>) ?? {},
          decision: "pending",
          rememberForSession: false,
          createdAt: ev.createdAt,
        });
      }
      break;
    }

    case "permission.decided": {
      const permId = String(d.permissionId ?? "");
      const decision = (d.decision as "allow" | "deny") ?? "deny";
      next.pendingPermissions = next.pendingPermissions.filter((p) => p.id !== permId);
      if (d.rememberForSession && typeof d.tool === "string") {
        next.rememberedPermissions[d.tool] = decision;
      }
      break;
    }

    case "todo.updated": {
      if (Array.isArray(d.todos)) {
        next.todos = d.todos.map((t: Record<string, unknown>) => ({
          id: String(t.id ?? ""),
          content: String(t.content ?? ""),
          status: (t.status as FoldedTodo["status"]) ?? "pending",
          priority: (t.priority as FoldedTodo["priority"]) ?? "medium",
          createdAt: Number(t.createdAt ?? ev.createdAt),
        }));
      }
      break;
    }

    case "snapshot.created": {
      next.snapshots.push({
        id: String(d.snapshotId ?? ev.id),
        seq: ev.seq,
        ref: String(d.ref ?? ""),
        tool: String(d.tool ?? ""),
        createdAt: ev.createdAt,
      });
      break;
    }

    case "error": {
      next.busy = false;
      break;
    }
  }

  return next;
}

export function foldEvents(sessionId: string, events: StoredEvent[]): SessionState {
  return events.reduce(foldEvent, createInitialSessionState(sessionId));
}
