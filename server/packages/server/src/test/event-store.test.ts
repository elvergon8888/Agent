import test from "node:test";
import assert from "node:assert/strict";
import { openSqliteDatabase } from "../db/client.js";
import { runMigrations } from "../db/migrations.js";
import { SessionStore } from "../session/store.js";
import { foldEvents } from "../session/fold.js";
import { forkSession } from "../session/fork.js";

test("SessionStore appends sequential events and updates projections atomically", () => {
  const db = openSqliteDatabase(":memory:");
  runMigrations(db);
  const store = new SessionStore(db);

  const { session } = store.createSession({ title: "Test Session", workspaceDir: "/tmp/ws" });
  const ev2 = store.appendEvent(session.id, "user.message", {
    messageId: "m1",
    role: "user",
    text: "Hello OpenCode",
  });
  const ev3 = store.appendEvent(session.id, "message.created", {
    messageId: "m2",
    role: "assistant",
  });
  store.appendEvent(session.id, "message.part.updated", {
    messageId: "m2",
    partId: "m2:text",
    type: "text",
    delta: "Hi ",
  });
  const ev5 = store.appendEvent(session.id, "message.part.updated", {
    messageId: "m2",
    partId: "m2:text",
    type: "text",
    delta: "there!",
  });

  assert.equal(ev2.seq, 2);
  assert.equal(ev3.seq, 3);
  assert.equal(ev5.seq, 5);

  const events = store.getEvents(session.id);
  const state = foldEvents(session.id, events);
  assert.equal(state.messages.length, 2);
  assert.equal(state.messages[1].parts[0].text, "Hi there!");

  // Fork at seq 3 (before assistant text deltas)
  const forked = forkSession(store, session.id, 3);
  const forkedState = store.getSessionState(forked.id);
  assert.equal(forked.parentId, session.id);
  assert.equal(forkedState.messages.length, 2);
  assert.equal(forkedState.messages[1].parts.length, 0);

  db.close();
});
