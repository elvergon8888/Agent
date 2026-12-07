import test from "node:test";
import assert from "node:assert/strict";
import { openSqliteDatabase } from "../db/client.js";
import { runMigrations } from "../db/migrations.js";
import { SessionStore } from "../session/store.js";
import { EventBus } from "../event-bus/bus.js";
import { PluginManager } from "../plugin/loader.js";
import { PermissionInterceptor } from "../permission/interceptor.js";
import { OpenCodeConfigSchema } from "../config/schema.js";

test("PermissionInterceptor evaluates glob rules, emits permission.ask, and remembers decisions", async () => {
  const db = openSqliteDatabase(":memory:");
  runMigrations(db);
  const store = new SessionStore(db);
  const bus = new EventBus(store);
  const cfg = OpenCodeConfigSchema.parse({});
  const plugins = new PluginManager("/tmp/cfg", "/tmp/ws", () => cfg, async () => {});
  const interceptor = new PermissionInterceptor(() => cfg, bus, plugins);

  const { session } = store.createSession({ workspaceDir: "/tmp/ws" });

  // Allowed by glob rule "ls*"
  const lsRes = await interceptor.check(session.id, "bash", { command: "ls -la" });
  assert.equal(lsRes.allowed, true);

  // Ask by glob rule "*"
  let askedPermissionId = "";
  const unsub = bus.subscribe(session.id, (ev) => {
    if (ev.type === "permission.ask") {
      askedPermissionId = String(ev.data.permissionId);
      setImmediate(() => {
        interceptor.resolve(askedPermissionId, "deny", true);
      });
    }
  });

  const rmRes = await interceptor.check(session.id, "bash", { command: "rm -rf /tmp/x" });
  unsub();

  assert.equal(rmRes.allowed, false);
  assert.ok(askedPermissionId.length > 0);
  if (!rmRes.allowed) {
    assert.match(rmRes.reason, /denied/i);
  }

  // Subsequent call should remember "deny" without emitting permission.ask
  const second = await interceptor.check(session.id, "bash", { command: "echo hi" });
  assert.equal(second.allowed, false);

  db.close();
});
