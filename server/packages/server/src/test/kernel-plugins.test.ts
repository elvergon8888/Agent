import test from "node:test";
import assert from "node:assert/strict";
import { definePlugin } from "@opencode/plugin-api";
import { openSqliteDatabase } from "../db/client.js";
import { runMigrations } from "../db/migrations.js";
import { SessionStore } from "../session/store.js";
import { EventBus } from "../event-bus/bus.js";
import { PluginManager } from "../plugin/loader.js";
import { PermissionInterceptor } from "../permission/interceptor.js";
import { SnapshotEngine } from "../session/snapshot.js";
import { LspClientManager } from "../lsp/client.js";
import { ToolService } from "../tool/service.js";
import { OpenCodeConfigSchema } from "../config/schema.js";

test("Plugin tool.execute.before blocks tool execution deterministically by weight", async () => {
  const db = openSqliteDatabase(":memory:");
  runMigrations(db);
  const store = new SessionStore(db);
  const bus = new EventBus(store);
  const cfg = OpenCodeConfigSchema.parse({});
  const plugins = new PluginManager("/tmp/cfg", "/tmp/ws", () => cfg, async (sid, type, data) => {
    await bus.publish(sid, type, data);
  });
  bus.attachPluginManager(plugins);

  const executionOrder: string[] = [];
  plugins.register(
    definePlugin({
      id: "second-weight",
      weight: 200,
      hooks: {
        "tool.execute.before": () => {
          executionOrder.push("second");
          return { action: "continue" };
        },
      },
    })
  );
  plugins.register(
    definePlugin({
      id: "first-blocker",
      weight: 50,
      hooks: {
        "tool.execute.before": (input) => {
          executionOrder.push("first");
          if (input.tool === "echo") {
            return { action: "block", reason: "Blocked by policy plugin" };
          }
          return { action: "continue" };
        },
      },
    })
  );

  const permissions = new PermissionInterceptor(() => cfg, bus, plugins);
  const snapshots = new SnapshotEngine("/tmp/ws");
  const lsp = new LspClientManager("/tmp/ws", () => cfg, plugins);
  const tools = new ToolService("/tmp/ws", () => cfg, bus, plugins, permissions, snapshots, lsp);

  tools.register({
    name: "echo",
    namespace: "builtin",
    source: "builtin",
    description: "Echo tool",
    parameters: { type: "object", properties: { msg: { type: "string" } } },
    execute: async (args) => ({ echoed: args.msg }),
  });

  const { session } = store.createSession({ workspaceDir: "/tmp/ws" });
  const outcome = await tools.execute("echo", { msg: "hello" }, {
    sessionId: session.id,
    callId: "c1",
    messageId: "m1",
    workspaceDir: "/tmp/ws",
    agentName: "build",
  });

  assert.equal(outcome.denied, true);
  assert.equal(outcome.isError, true);
  assert.deepEqual(executionOrder, ["first"]);

  db.close();
});
