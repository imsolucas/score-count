import { createHash, timingSafeEqual } from "node:crypto";
import type { Db } from "./db";

const WINDOW = "15 minutes";
export const MAX_FAILS_PER_IP = 8;

const sha = (s: string) => createHash("sha256").update(s).digest();

/**
 * Checks a passcode attempt with rate limiting. Attempt counts live in the
 * database because function instances share no memory. A per-address advisory
 * lock makes parallel guesses queue up, so they cannot all slip past the count
 * before any of them is recorded.
 */
export async function checkPasscode(db: Db, attempt: string, real: string, ip: string): Promise<"ok" | "wrong" | "limited"> {
  return db.tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(7426002, hashtext($1))", [ip]);
    const { rows } = await q.query<{ fails: number }>(
      `select count(*)::int as fails from login_attempts where ip = $1 and at > now() - interval '${WINDOW}'`,
      [ip],
    );
    if (rows[0].fails >= MAX_FAILS_PER_IP) return "limited";
    if (timingSafeEqual(sha(attempt), sha(real))) return "ok";
    await q.query("insert into login_attempts (ip) values ($1)", [ip]);
    await q.query("delete from login_attempts where at < now() - interval '1 day'");
    return "wrong";
  });
}
