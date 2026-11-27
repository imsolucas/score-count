import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Db } from "../src/lib/server/db";
import { createGame, executeCommand, getGameDetail, listGames } from "../src/lib/server/games";
import { MAX_FAILS_PER_IP, checkPasscode } from "../src/lib/server/passcode";
import { DEFAULT_SETTINGS, TEAM_COLORS } from "../src/lib/shared/types";
import { REAL_POSTGRES, openTestDb } from "./testDb";

/**
 * These need several real connections racing each other, which the embedded
 * single-connection database cannot provide. Two separate pools stand in for
 * two server instances. Run with `pnpm test:pg`.
 */
describe.skipIf(!REAL_POSTGRES)("concurrency on real Postgres", () => {
  let a: Db;
  let b: Db;
  const pick = (i: number) => (i % 2 ? a : b);

  beforeAll(async () => {
    a = await openTestDb();
    b = await openTestDb();
  });
  afterAll(async () => {
    await a?.close();
    await b?.close();
  });
  beforeEach(async () => {
    await a.query("delete from games");
    await a.query("delete from login_attempts");
  });

  const teams = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Team ${i + 1}`, color: TEAM_COLORS[i] }));
  async function newGame() {
    const id = await createGame(a, { name: "Race", teams: teams(3), settings: DEFAULT_SETTINGS });
    const detail = await getGameDetail(a, id);
    return { id, teamIds: detail.teams.map((t) => t.id) };
  }

  it("applies every parallel adjustment exactly once, in a gap-free order", async () => {
    const { id, teamIds } = await newGame();
    const N = 60;
    await Promise.all(
      Array.from({ length: N }, (_, i) =>
        executeCommand(pick(i), id, randomUUID(), { type: "adjust", teamId: teamIds[i % 3], delta: (i % 5) + 1 }),
      ),
    );
    const detail = await getGameDetail(a, id);
    const expected = Array.from({ length: N }, (_, i) => (i % 5) + 1).reduce((x, y) => x + y, 0);
    expect(detail.teams.reduce((n, t) => n + t.score, 0)).toBe(expected);
    expect(detail.events.map((e) => e.seq)).toEqual(Array.from({ length: N }, (_, i) => i + 1));
    for (const t of detail.teams) {
      expect(detail.events.filter((e) => e.teamId === t.id).reduce((n, e) => n + e.delta, 0)).toBe(t.score);
    }
    expect(detail.game.version).toBe(N + 1);
  });

  it("applies one command id once even when it arrives twelve times at once", async () => {
    const { id, teamIds } = await newGame();
    const commandId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => executeCommand(pick(i), id, commandId, { type: "adjust", teamId: teamIds[0], delta: 7 })),
    );
    for (const r of results) expect(r.teams[0].score).toBe(7);
    const detail = await getGameDetail(a, id);
    expect(detail.events).toHaveLength(1);
    expect(detail.teams[0].score).toBe(7);
  });

  it("lets exactly one of several simultaneous game creations win", async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) => createGame(pick(i), { name: `G${i}`, teams: teams(2), settings: DEFAULT_SETTINGS })),
    );
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    for (const o of outcomes) {
      if (o.status === "rejected") expect(o.reason).toMatchObject({ code: "live_exists" });
    }
    expect((await listGames(a)).filter((g) => g.status === "live")).toHaveLength(1);
  });

  it("keeps undo, redo and new adjustments consistent when they race", async () => {
    const { id, teamIds } = await newGame();
    for (let i = 0; i < 10; i++) await executeCommand(a, id, randomUUID(), { type: "adjust", teamId: teamIds[0], delta: 10 });
    await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        executeCommand(
          pick(i),
          id,
          randomUUID(),
          i % 3 === 0 ? { type: "undo" } : i % 3 === 1 ? { type: "redo" } : { type: "adjust", teamId: teamIds[1], delta: 1 },
        ),
      ),
    );
    const detail = await getGameDetail(a, id);
    for (const t of detail.teams) {
      // Score equals the full log, and also equals the adjustments still active.
      const mine = detail.events.filter((e) => e.teamId === t.id);
      expect(mine.reduce((n, e) => n + e.delta, 0)).toBe(t.score);
      expect(mine.filter((e) => e.kind === "adjust" && e.state === "active").reduce((n, e) => n + e.delta, 0)).toBe(t.score);
    }
    expect(new Set(detail.events.map((e) => e.seq)).size).toBe(detail.events.length);
  });

  it("ends the game once when ending races with scoring, and nothing lands afterwards", async () => {
    const { id, teamIds } = await newGame();
    const outcomes = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        executeCommand(pick(i), id, randomUUID(), i === 10 ? { type: "endGame" } : { type: "adjust", teamId: teamIds[0], delta: 1 }),
      ),
    );
    const applied = outcomes.filter((o) => o.status === "fulfilled").length - 1;
    for (const o of outcomes) if (o.status === "rejected") expect(o.reason).toMatchObject({ code: "finished" });
    const detail = await getGameDetail(a, id);
    expect(detail.game.status).toBe("finished");
    expect(detail.teams[0].score).toBe(applied);
    expect(detail.events).toHaveLength(applied);
  });

  it("holds the passcode limit against parallel guesses", async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 40 }, (_, i) => checkPasscode(pick(i), `guess-${i}`, "the-real-passcode", "203.0.113.9")),
    );
    expect(outcomes.filter((o) => o === "wrong")).toHaveLength(MAX_FAILS_PER_IP);
    expect(outcomes.filter((o) => o === "limited")).toHaveLength(40 - MAX_FAILS_PER_IP);
    expect(await checkPasscode(a, "the-real-passcode", "the-real-passcode", "203.0.113.9")).toBe("limited");
    expect(await checkPasscode(a, "the-real-passcode", "the-real-passcode", "198.51.100.4")).toBe("ok");
  });
});
