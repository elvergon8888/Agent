import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

export interface StatementResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface SqliteStatement {
  run(...params: unknown[]): StatementResult;
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
}

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  transaction<T>(fn: () => T): T;
  close(): void;
}

function wrapNodeSqlite(db: {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...p: unknown[]): unknown;
    all(...p: unknown[]): unknown[];
  };
  close(): void;
}): SqliteDatabase {
  return {
    exec: (sql: string) => db.exec(sql),
    prepare: (sql: string) => {
      const stmt = db.prepare(sql);
      return {
        run: (...params: unknown[]) => {
          const res = stmt.run(...params);
          return { changes: Number(res.changes), lastInsertRowid: res.lastInsertRowid };
        },
        get: <T>(...params: unknown[]) => stmt.get(...params) as T | undefined,
        all: <T>(...params: unknown[]) => stmt.all(...params) as T[],
      };
    },
    transaction: <T>(fn: () => T): T => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        db.exec("COMMIT");
        return result;
      } catch (err) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    },
    close: () => db.close(),
  };
}

function openBetterSqlite3(req: NodeRequire, dbPath: string): SqliteDatabase {
  const BetterSqlite3 = req("better-sqlite3") as new (p: string) => {
    pragma(s: string): void;
    exec(s: string): void;
    prepare(s: string): SqliteStatement;
    transaction<T>(fn: () => T): () => T;
    close(): void;
  };
  const db = new BetterSqlite3(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  return {
    exec: (sql: string) => db.exec(sql),
    prepare: (sql: string) => db.prepare(sql),
    transaction: <T>(fn: () => T): T => db.transaction(fn)(),
    close: () => db.close(),
  };
}

function openNodeSqlite(req: NodeRequire, dbPath: string): SqliteDatabase {
  const nodeSqlite = req("node:sqlite") as {
    DatabaseSync: new (p: string) => {
      exec(sql: string): void;
      prepare(sql: string): {
        run(...p: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
        get(...p: unknown[]): unknown;
        all(...p: unknown[]): unknown[];
      };
      close(): void;
    };
  };
  const db = new nodeSqlite.DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  return wrapNodeSqlite(db);
}

export function openSqliteDatabase(dbPath: string): SqliteDatabase {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const req = createRequire(import.meta.url);
  const driver = (process.env.OPENCODE_SQLITE_DRIVER ?? "auto").toLowerCase();

  if (driver === "better-sqlite3") {
    return openBetterSqlite3(req, dbPath);
  }
  if (driver === "node:sqlite") {
    return openNodeSqlite(req, dbPath);
  }

  // auto: prefer better-sqlite3 (NDK arm64 compiled), fallback to node:sqlite
  try {
    return openBetterSqlite3(req, dbPath);
  } catch {
    return openNodeSqlite(req, dbPath);
  }
}
