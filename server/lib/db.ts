import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import mysql from "mysql2/promise";
import { migrate } from "./schema";

export interface Executor {
  dialect: "sqlite" | "mysql";
  /** Row lock suffix for SELECT inside a transaction. */
  forUpdate: string;
  all<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = any>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** Returns the number of affected rows. */
  run(sql: string, params?: unknown[]): Promise<number>;
}

export interface Db extends Executor {
  tx<T>(fn: (t: Executor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function executor(
  dialect: Executor["dialect"],
  query: (sql: string, params: unknown[]) => Promise<{ rows: any[]; affected: number }>,
): Executor {
  return {
    dialect,
    forUpdate: dialect === "mysql" ? " FOR UPDATE" : "",
    all: async (sql, params = []) => (await query(sql, params)).rows,
    get: async (sql, params = []) => (await query(sql, params)).rows[0],
    run: async (sql, params = []) => (await query(sql, params)).affected,
  };
}

export function sqlitePath() {
  if (process.env.LOCAL_DB_PATH) return path.resolve(process.env.LOCAL_DB_PATH);
  const dir =
    process.env.LOCAL_DB_DIR ??
    (process.env.PORTABLE_EXECUTABLE_DIR
      ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, "data")
      : "data");
  return path.resolve(dir, "app.db");
}

function openSqlite(): Db {
  const file = sqlitePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma("journal_mode = WAL");
  raw.pragma("foreign_keys = ON");

  const direct = executor("sqlite", async (sql, params) => {
    const st = raw.prepare(sql);
    if (st.reader) return { rows: st.all(...params), affected: 0 };
    return { rows: [], affected: st.run(...params).changes };
  });

  // One connection: queue work so a transaction is never interleaved with other queries.
  let queue: Promise<unknown> = Promise.resolve();
  const locked = <T>(fn: () => Promise<T>): Promise<T> => {
    const result = queue.then(fn);
    queue = result.catch(() => undefined);
    return result;
  };

  return {
    ...direct,
    all: (sql, params) => locked(() => direct.all(sql, params)),
    get: (sql, params) => locked(() => direct.get(sql, params)),
    run: (sql, params) => locked(() => direct.run(sql, params)),
    tx: (fn) =>
      locked(async () => {
        raw.exec("BEGIN IMMEDIATE");
        try {
          const value = await fn(direct);
          raw.exec("COMMIT");
          return value;
        } catch (error) {
          raw.exec("ROLLBACK");
          throw error;
        }
      }),
    close: async () => void raw.close(),
  };
}

async function openMysql(): Promise<Db> {
  const pool = mysql.createPool({
    host: process.env.MYSQL_HOST,
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    connectionLimit: 10,
    charset: "utf8mb4_general_ci",
    // Keep DATE values as text so time zones cannot shift them by a day.
    dateStrings: true,
  });
  const on = (conn: mysql.Pool | mysql.PoolConnection) =>
    executor("mysql", async (sql, params) => {
      const [result] = await conn.query(sql, params);
      return Array.isArray(result)
        ? { rows: result as any[], affected: 0 }
        : { rows: [], affected: (result as mysql.ResultSetHeader).affectedRows };
    });

  // MySQL may still be starting when the app container boots.
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query("SELECT 1");
      break;
    } catch (error) {
      if (attempt >= 15) throw error;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  return {
    ...on(pool),
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const value = await fn(on(conn));
        await conn.commit();
        return value;
      } catch (error) {
        await conn.rollback();
        throw error;
      } finally {
        conn.release();
      }
    },
    close: () => pool.end(),
  };
}

let ready: Promise<Db> | null = null;

/** Opens the configured database once. There is deliberately no silent fallback. */
export function getDb(): Promise<Db> {
  ready ??= (async () => {
    const useMysql = Boolean(
      process.env.MYSQL_HOST && process.env.MYSQL_DATABASE && process.env.MYSQL_USER,
    );
    const db = useMysql ? await openMysql() : openSqlite();
    await migrate(db);
    return db;
  })().catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function closeDb() {
  if (ready) await (await ready).close();
  ready = null;
}
