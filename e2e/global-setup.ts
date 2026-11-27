import { createPgDb, migrate } from "../src/lib/server/db";

/** The browser tests expect an empty scoreboard; clear the real test database first. */
export default async function globalSetup() {
  const url = process.env.USE_TEST_DB ? process.env.TEST_DATABASE_URL : undefined;
  if (!url) return;
  const db = await createPgDb(url);
  await migrate(db);
  for (const table of ["games", "app_settings", "login_attempts", "display_clients"]) await db.query(`delete from ${table}`);
  await db.close();
}
