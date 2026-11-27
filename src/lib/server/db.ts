import { MIGRATIONS } from "./schema";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** The underlying driver handle, needed by the sign-in library. */
export type RawDb = { kind: "pg"; pool: import("pg").Pool } | { kind: "pglite"; pglite: import("@electric-sql/pglite").PGlite };

export interface Db extends Queryable {
  raw: RawDb;
  /** Runs fn inside one transaction; rolls back if it throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Hosted Postgres (Neon) through node-postgres. */
export async function createPgDb(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  // Neon's strings say sslmode=require; node-postgres already verifies the
  // certificate fully for that mode, so say so explicitly (and avoid its warning).
  const connectionString = url.replace(/([?&])sslmode=require\b/, "$1sslmode=verify-full");
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  // An idle client erroring (e.g. the database suspending) must not crash the process.
  pool.on("error", () => {});
  if (process.env.VERCEL) {
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  }
  return {
    raw: { kind: "pg", pool },
    query: (sql, params) => pool.query(sql, params) as never,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn({ query: (sql, params) => client.query(sql, params) as never });
        await client.query("commit");
        return out;
      } catch (err) {
        await client.query("rollback").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/**
 * Embedded Postgres for local development and tests. `dir` undefined keeps
 * everything in memory. It is a single connection, so it cannot exercise
 * row-lock contention between instances.
 */
export async function createPgliteDb(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) {
    const { mkdir } = await import("node:fs/promises");
    await mkdir(dir, { recursive: true });
  }
  const pg = await PGlite.create(dir);
  return {
    raw: { kind: "pglite", pglite: pg },
    query: (sql, params) => pg.query(sql, params) as never,
    tx: (fn) => pg.transaction((t) => fn({ query: (sql, params) => t.query(sql, params) as never })) as never,
    close: () => pg.close(),
  };
}

export async function migrate(db: Db): Promise<void> {
  await db.tx(async (q) => {
    // Serialise concurrent cold starts.
    await q.query("select pg_advisory_xact_lock(7426001)");
    await q.query(
      "create table if not exists schema_migrations (version int primary key, applied_at timestamptz not null default now())",
    );
    const { rows } = await q.query<{ v: number }>("select coalesce(max(version), 0)::int as v from schema_migrations");
    const current = rows[0].v;
    for (let i = current; i < MIGRATIONS.length; i++) {
      for (const stmt of MIGRATIONS[i]) await q.query(stmt);
      await q.query("insert into schema_migrations (version) values ($1)", [i + 1]);
    }
  });
}

type Holder = { promise?: Promise<Db> };
const holder: Holder = ((globalThis as unknown as { __scoreCountDb?: Holder }).__scoreCountDb ??= {});

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    db = await createPgDb(url);
  } else if (process.env.VERCEL || (process.env.NODE_ENV === "production" && !process.env.PGLITE_DIR)) {
    // Never fall back to a throwaway local database on the hosted site.
    throw new Error("DATABASE_URL is not set. Add the Neon connection string to the environment.");
  } else {
    db = await createPgliteDb(process.env.PGLITE_DIR ?? ".data/pglite");
  }
  await migrate(db);
  return db;
}

/** Shared, lazily opened and migrated database handle. */
export function getDb(): Promise<Db> {
  if (!holder.promise) {
    holder.promise = open().catch((err) => {
      holder.promise = undefined;
      throw err;
    });
  }
  return holder.promise;
}
