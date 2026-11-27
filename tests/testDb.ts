import { createPgDb, createPgliteDb, migrate, type Db } from "../src/lib/server/db";

/**
 * Tests run against embedded Postgres by default. Set TEST_DATABASE_URL (see
 * .env.test.local) to run them against a real database instead. The suite
 * deletes every game, so that URL must never point at production data.
 */
export const REAL_POSTGRES = !!process.env.TEST_DATABASE_URL;

export async function openTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  const db = url ? await createPgDb(url) : await createPgliteDb();
  await migrate(db);
  return db;
}
