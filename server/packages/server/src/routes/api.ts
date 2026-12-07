import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { ConfigManager } from "../config/loader.js";
import type { SessionStore } from "../session/store.js";
import { forkSession } from "../session/fork.js";
import type { SnapshotEngine } from "../session/snapshot.js";
import type { EventBus } from "../event-bus/bus.js";
import type { ModelsDevCatalog } from "../provider/models-dev.js";
import type { ToolService } from "../tool/service.js";
import type { PermissionInterceptor } from "../permission/interceptor.js";
import type { McpClientManager } from "../mcp/client.js";
import type { LspClientManager } from "../lsp/client.js";
import type { PluginManager } from "../plugin/loader.js";
import type { AgenticKernel } from "../agent/kernel.js";

export interface ApiDependencies {
  config: ConfigManager;
  store: SessionStore;
  snapshots: SnapshotEngine;
  bus: EventBus;
  catalog: ModelsDevCatalog;
  tools: ToolService;
  permissions: PermissionInterceptor;
  mcp: McpClientManager;
  lsp: LspClientManager;
  plugins: PluginManager;
  kernel: AgenticKernel;
}

export function createApiApp(deps: ApiDependencies): Hono {
  const app = new Hono();

  app.get("/health", (c) =>
    c.json({
      ok: true,
      version: "2.0.0",
      workspaceDir: deps.tools.workspaceDir,
      plugins: deps.plugins.listLoaded(),
    })
  );

  // Sessions
  app.post("/session", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      agent?: string;
      model?: string;
    };
    const cfg = deps.config.get();
    const created = deps.store.createSession({
      title: body.title ?? "New Session",
      agent: body.agent ?? cfg.default_agent,
      model: body.model ?? cfg.model,
      workspaceDir: deps.tools.workspaceDir,
    });
    await deps.plugins.runHook(
      "session.start",
      {
        sessionId: created.session.id,
        parentId: created.session.parentId,
        title: created.session.title,
      },
      created.session.id
    );
    return c.json(created.session, 201);
  });

  app.get("/session", (c) => {
    return c.json(deps.store.listSessions());
  });

  app.get("/session/:id", (c) => {
    const id = c.req.param("id");
    const proj = deps.store.getProjections(id);
    if (!proj) return c.json({ error: "Session not found" }, 404);
    const state = deps.store.getSessionState(id);
    return c.json({ ...proj, state });
  });

  app.patch("/session/:id", async (c) => {
    const id = c.req.param("id");
    const body = (await c.req.json()) as { title?: string; agent?: string; model?: string };
    const existing = deps.store.getSessionSummary(id);
    if (!existing) return c.json({ error: "Session not found" }, 404);
    await deps.bus.publish(id, "session.updated", body);
    return c.json(deps.store.getSessionSummary(id));
  });

  app.delete("/session/:id", async (c) => {
    const id = c.req.param("id");
    await deps.kernel.abortSession(id);
    await deps.plugins.runHook("session.end", { sessionId: id }, id);
    const deleted = deps.store.deleteSession(id);
    return c.json({ deleted });
  });

  // SSE per session with replay since=seq
  app.get("/session/:id/events", (c) => {
    const id = c.req.param("id");
    const since = Number(c.req.query("since") ?? 0);

    return streamSSE(c, async (stream) => {
      const backlog = deps.store.getEvents(id, since);
      for (const ev of backlog) {
        await stream.writeSSE({
          id: String(ev.seq),
          event: ev.type,
          data: JSON.stringify(ev),
        });
      }

      let closed = false;
      const unsub = deps.bus.subscribe(id, (ev) => {
        if (closed || ev.seq <= since) return;
        void stream.writeSSE({
          id: String(ev.seq),
          event: ev.type,
          data: JSON.stringify(ev),
        });
      });

      const heartbeat = setInterval(() => {
        if (!closed) {
          void stream.writeSSE({ event: "heartbeat", data: "" });
        }
      }, 15_000);

      stream.onAbort(() => {
        closed = true;
        clearInterval(heartbeat);
        unsub();
      });

      while (!closed) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    });
  });

  // Global SSE stream for Logs panel
  app.get("/events", (c) => {
    return streamSSE(c, async (stream) => {
      let closed = false;
      const unsub = deps.bus.subscribeAll((ev) => {
        if (closed) return;
        void stream.writeSSE({
          id: String(ev.seq),
          event: ev.type,
          data: JSON.stringify(ev),
        });
      });
      stream.onAbort(() => {
        closed = true;
        unsub();
      });
      while (!closed) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    });
  });

  app.post("/session/:id/prompt", async (c) => {
    const sessionId = c.req.param("id");
    const body = (await c.req.json()) as {
      text: string;
      agent?: string;
      model?: string;
      attachments?: Array<{ name: string; path: string; mimeType?: string }>;
    };
    const res = await deps.kernel.submitPrompt({
      sessionId,
      text: body.text,
      agent: body.agent,
      model: body.model,
      attachments: body.attachments,
    });
    return c.json({ accepted: true, messageId: res.messageId });
  });

  app.post("/session/:id/abort", async (c) => {
    const sessionId = c.req.param("id");
    const aborted = await deps.kernel.abortSession(sessionId);
    return c.json({ aborted });
  });

  app.post("/session/:id/fork", async (c) => {
    const sessionId = c.req.param("id");
    const body = (await c.req.json().catch(() => ({}))) as { atSeq?: number };
    const forked = forkSession(deps.store, sessionId, body.atSeq);
    await deps.plugins.runHook(
      "session.fork",
      {
        sourceSessionId: sessionId,
        targetSessionId: forked.id,
        atSeq: body.atSeq ?? 0,
      },
      forked.id
    );
    return c.json(forked, 201);
  });

  app.post("/session/:id/revert", async (c) => {
    const sessionId = c.req.param("id");
    const body = (await c.req.json()) as { seq: number };
    const res = await deps.snapshots.revertToSeq(deps.store, sessionId, body.seq);
    return c.json({ reverted: res.reverted, seq: body.seq, ref: res.ref });
  });

  app.post("/session/:id/permission/:pid", async (c) => {
    const pid = c.req.param("pid");
    const body = (await c.req.json()) as {
      decision: "allow" | "deny";
      rememberForSession?: boolean;
    };
    const ok = deps.permissions.resolve(pid, body.decision, Boolean(body.rememberForSession));
    return c.json({ ok });
  });

  // Config
  app.get("/config", (c) => c.json(deps.config.get()));

  app.put("/config", async (c) => {
    const body = await c.req.json();
    const saved = deps.config.save(body);
    await deps.plugins.runHook("config.loaded", saved as unknown as Record<string, unknown>);
    return c.json(saved);
  });

  // Providers & Models
  app.get("/providers", (c) => c.json(deps.catalog.listProviders()));

  app.post("/providers/keys", async (c) => {
    const body = (await c.req.json()) as Record<string, string>;
    for (const [k, v] of Object.entries(body)) {
      if (typeof v === "string" && v.length > 0) {
        process.env[k] = v;
      } else {
        delete process.env[k];
      }
    }
    return c.json({ updated: Object.keys(body).length });
  });

  app.get("/models", async (c) => {
    await deps.catalog.refresh();
    return c.json(deps.catalog.listModels());
  });

  // Tools
  app.get("/tools", async (c) => c.json(await deps.tools.listTools()));

  // MCP
  app.post("/mcp/:server/connect", async (c) => {
    const serverName = c.req.param("server");
    const result = await deps.mcp.connectServer(serverName);
    return c.json(result);
  });

  // LSP
  app.get("/lsp/:lang/status", (c) => {
    const lang = c.req.param("lang");
    return c.json(deps.lsp.getStatus(lang));
  });

  return app;
}
