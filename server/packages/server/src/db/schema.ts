import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const sessionTable = sqliteTable("session", {
  id: text("id").primaryKey(),
  parentId: text("parent_id"),
  title: text("title").notNull().default("New Session"),
  agent: text("agent").notNull().default("build"),
  model: text("model").notNull().default(""),
  workspaceDir: text("workspace_dir").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const eventTable = sqliteTable(
  "event",
  {
    id: text("id").primaryKey(),
    aggregateId: text("aggregate_id").notNull(),
    seq: integer("seq").notNull(),
    type: text("type").notNull(),
    dataJson: text("data_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("idx_event_aggregate_seq").on(t.aggregateId, t.seq),
  ]
);

export const messageTable = sqliteTable(
  "message",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    role: text("role").notNull(),
    agent: text("agent").notNull().default("build"),
    model: text("model").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_message_session_created").on(t.sessionId, t.createdAt),
  ]
);

export const partTable = sqliteTable(
  "part",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id").notNull(),
    sessionId: text("session_id").notNull(),
    type: text("type").notNull(),
    dataJson: text("data_json").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_part_session_created").on(t.sessionId, t.createdAt),
  ]
);

export const todoTable = sqliteTable(
  "todo",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    content: text("content").notNull(),
    status: text("status").notNull().default("pending"),
    priority: text("priority").notNull().default("medium"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_todo_session_created").on(t.sessionId, t.createdAt),
  ]
);

export const snapshotTable = sqliteTable(
  "snapshot",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    seq: integer("seq").notNull().default(0),
    ref: text("ref").notNull(),
    tool: text("tool").notNull().default(""),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_snapshot_session_created").on(t.sessionId, t.createdAt),
  ]
);

export const permissionTable = sqliteTable(
  "permission",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id").notNull(),
    tool: text("tool").notNull(),
    argsJson: text("args_json").notNull(),
    decision: text("decision").notNull(),
    remember: integer("remember").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_permission_session_created").on(t.sessionId, t.createdAt),
  ]
);
