import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Db } from "../src/lib/server/db";
import { openTestDb } from "./testDb";
import {
  AppError,
  createGame,
  executeCommand,
  getDisplayPayload,
  getDisplayToken,
  getRemoteToken,
  regenerateRemoteToken,
  requireRemoteToken,
  toRemoteSnapshot,
  getGameDetail,
  getLiveGameId,
  listGames,
  regenerateDisplayToken,
} from "../src/lib/server/games";
import { exportBackup, importBackup } from "../src/lib/server/backup";
import { rankTeams, revealedCount, standings } from "../src/lib/shared/ranking";
import { DEFAULT_SETTINGS, REMOTE_COMMANDS, TEAM_COLORS, type Command, type GameSettings } from "../src/lib/shared/types";

let db: Db;

beforeAll(async () => {
  db = await openTestDb();
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await db.query("delete from games");
  await db.query("delete from app_settings");
});

async function newGame(teamCount = 3, settings: Partial<GameSettings> = {}) {
  const id = await createGame(db, {
    name: "Quiz night",
    teams: Array.from({ length: teamCount }, (_, i) => ({ name: `Team ${i + 1}`, color: TEAM_COLORS[i % 12] })),
    settings: { ...DEFAULT_SETTINGS, ...settings },
  });
  const run = (command: Command, commandId = randomUUID()) => executeCommand(db, id, commandId, command);
  const snap = await run({ type: "renameGame", name: "Quiz night" });
  return { id, run, teams: snap.teams.map((t) => t.id) };
}

const scores = (s: { teams: { score: number }[] }) => s.teams.map((t) => t.score);

describe("scoring", () => {
  it("adds, deducts and applies custom amounts", async () => {
    const { run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[0], delta: 10 });
    await run({ type: "adjust", teamId: teams[1], delta: 37, note: "bonus" });
    const s = await run({ type: "adjust", teamId: teams[0], delta: -3 });
    expect(scores(s)).toEqual([7, 37, 0]);
    expect(s.recent.map((e) => e.delta)).toEqual([10, 37, -3]);
    expect(s.recent[1].note).toBe("bonus");
  });

  it("allows negative scores when enabled", async () => {
    const { run, teams } = await newGame(2, { allowNegative: true });
    const s = await run({ type: "adjust", teamId: teams[0], delta: -5 });
    expect(scores(s)).toEqual([-5, 0]);
  });

  it("clamps at zero when negative scores are disabled and records the real change", async () => {
    const { run, teams } = await newGame(2, { allowNegative: false });
    await run({ type: "adjust", teamId: teams[0], delta: 3 });
    const s = await run({ type: "adjust", teamId: teams[0], delta: -10 });
    expect(scores(s)).toEqual([0, 0]);
    expect(s.recent.at(-1)!.delta).toBe(-3);
    const again = await run({ type: "adjust", teamId: teams[0], delta: -10 });
    expect(again.recent).toHaveLength(2); // no-op leaves no event
    const undone = await run({ type: "undo" });
    expect(scores(undone)).toEqual([3, 0]);
  });

  it("applies a repeated command id only once", async () => {
    const { run, teams } = await newGame();
    const cid = randomUUID();
    await run({ type: "adjust", teamId: teams[0], delta: 5 }, cid);
    const s = await run({ type: "adjust", teamId: teams[0], delta: 5 }, cid);
    expect(scores(s)).toEqual([5, 0, 0]);
    expect(s.recent).toHaveLength(1);
  });

  it("keeps every update from a rapid burst", async () => {
    const { id, run, teams } = await newGame();
    await Promise.all(
      Array.from({ length: 40 }, (_, i) => run({ type: "adjust", teamId: teams[i % 3], delta: i % 2 ? 2 : 1 })),
    );
    const detail = await getGameDetail(db, id);
    expect(detail.teams.reduce((n, t) => n + t.score, 0)).toBe(60);
    expect(detail.events.map((e) => e.seq)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it("rejects adjustments for unknown teams", async () => {
    const { run } = await newGame();
    await expect(run({ type: "adjust", teamId: randomUUID(), delta: 1 })).rejects.toMatchObject({ status: 404 });
  });
});

describe("undo and redo", () => {
  it("undoes and redoes in order without deleting history", async () => {
    const { id, run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[0], delta: 10 });
    await run({ type: "adjust", teamId: teams[1], delta: 5 });
    let s = await run({ type: "undo" });
    expect(scores(s)).toEqual([10, 0, 0]);
    expect(s.canUndo).toBe(true);
    expect(s.canRedo).toBe(true);
    s = await run({ type: "undo" });
    expect(scores(s)).toEqual([0, 0, 0]);
    expect(s.canUndo).toBe(false);
    s = await run({ type: "redo" });
    expect(scores(s)).toEqual([10, 0, 0]);
    s = await run({ type: "redo" });
    expect(scores(s)).toEqual([10, 5, 0]);
    expect(s.canRedo).toBe(false);

    const detail = await getGameDetail(db, id);
    expect(detail.events.map((e) => e.kind)).toEqual(["adjust", "adjust", "undo", "undo", "redo", "redo"]);
    // The log always sums to the score.
    for (const t of detail.teams) {
      const sum = detail.events.filter((e) => e.teamId === t.id).reduce((n, e) => n + e.delta, 0);
      expect(sum).toBe(t.score);
    }
  });

  it("clears the redo chain after a new adjustment", async () => {
    const { id, run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[0], delta: 10 });
    await run({ type: "undo" });
    let s = await run({ type: "adjust", teamId: teams[1], delta: 1 });
    expect(s.canRedo).toBe(false);
    s = await run({ type: "redo" });
    expect(scores(s)).toEqual([0, 1, 0]);
    const detail = await getGameDetail(db, id);
    expect(detail.events[0].state).toBe("discarded");
  });

  it("does nothing when there is nothing to undo or redo", async () => {
    const { run } = await newGame();
    const s = await run({ type: "undo" });
    expect(s.recent).toHaveLength(0);
    expect((await run({ type: "redo" })).recent).toHaveLength(0);
  });

  it("resets all scores as one undoable step", async () => {
    const { run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[0], delta: 10 });
    await run({ type: "adjust", teamId: teams[2], delta: 4 });
    let s = await run({ type: "resetScores" });
    expect(scores(s)).toEqual([0, 0, 0]);
    s = await run({ type: "undo" });
    expect(scores(s)).toEqual([10, 0, 4]);
    s = await run({ type: "redo" });
    expect(scores(s)).toEqual([0, 0, 0]);
  });
});

describe("rankings and results", () => {
  it("ranks with shared positions on ties", async () => {
    const { run, teams } = await newGame(4);
    await run({ type: "adjust", teamId: teams[0], delta: 5 });
    await run({ type: "adjust", teamId: teams[1], delta: 9 });
    const s = await run({ type: "adjust", teamId: teams[2], delta: 5 });
    expect(s.teams.map((t) => t.rank)).toEqual([2, 1, 2, 4]);
  });

  it("supports lowest-score-wins", async () => {
    const { run, teams } = await newGame(3, { winRule: "lowest" });
    await run({ type: "adjust", teamId: teams[0], delta: 5 });
    const s = await run({ type: "adjust", teamId: teams[1], delta: 2 });
    expect(s.teams.map((t) => t.rank)).toEqual([3, 2, 1]);
  });

  it("records a winner, final ranks and makes the game immutable", async () => {
    const { id, run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[1], delta: 3 });
    const s = await run({ type: "endGame" });
    expect(s.game.status).toBe("finished");
    expect(s.game.result).toEqual({ kind: "winner", teamIds: [teams[1]] });
    expect(s.game.endedAt).not.toBeNull();
    const detail = await getGameDetail(db, id);
    expect(detail.teams.map((t) => t.finalRank)).toEqual([2, 1, 2]);
    await expect(run({ type: "adjust", teamId: teams[0], delta: 1 })).rejects.toMatchObject({ code: "finished" });
    await expect(run({ type: "undo" })).rejects.toBeInstanceOf(AppError);
  });

  it("records a draw when the top score is shared", async () => {
    const { run, teams } = await newGame();
    await run({ type: "adjust", teamId: teams[0], delta: 3 });
    await run({ type: "adjust", teamId: teams[2], delta: 3 });
    const s = await run({ type: "endGame" });
    expect(s.game.result).toEqual({ kind: "draw", teamIds: [teams[0], teams[2]] });
  });

  it("reveals a finished result one team at a time, forward only", async () => {
    const { id, run, teams } = await newGame(3);
    await run({ type: "adjust", teamId: teams[1], delta: 3 });
    await expect(run({ type: "reveal", count: 1 })).rejects.toMatchObject({ code: "not_finished" });
    let s = await run({ type: "endGame" });
    expect(s.game.revealed).toBe(0);
    const endedAt = s.game.endedAt;
    s = await run({ type: "reveal", count: 1 });
    expect(s.game.revealed).toBe(1);
    // A second click sent from the same state asks for the same count and changes nothing.
    s = await run({ type: "reveal", count: 1 });
    expect(s.game.revealed).toBe(1);
    s = await run({ type: "reveal", count: 2 });
    // "Reveal all" may ask for more than there are; it never goes back.
    s = await run({ type: "reveal", count: 40 });
    expect(s.game.revealed).toBe(3);
    s = await run({ type: "reveal", count: 1 });
    expect(s.game.revealed).toBe(3);
    // Revealing changes no scores and does not move the finish time.
    expect(scores(s)).toEqual([0, 3, 0]);
    expect(s.game.endedAt).toBe(endedAt);
    expect((await getGameDetail(db, id)).game.result).toEqual({ kind: "winner", teamIds: [teams[1]] });
    await expect(run({ type: "adjust", teamId: teams[0], delta: 1 })).rejects.toMatchObject({ code: "finished" });
  });

  it("counts a result with nothing to step through as fully revealed", async () => {
    const { id, run } = await newGame(2);
    await run({ type: "endGame" });
    // A scoreboard finished before the step-by-step reveal existed.
    await db.query("update games set revealed = null where id = $1", [id]);
    const s = await run({ type: "reveal", count: 1 });
    expect(s.game.revealed).toBe(2);
  });

  it("orders the reveal by the existing ranks, ties and single teams included", () => {
    const team = (id: string, score: number, position: number) => ({ id, score, position });
    const withRanks = (list: ReturnType<typeof team>[]) => {
      const ranks = rankTeams(list, "highest");
      return list.map((t) => ({ ...t, rank: ranks.get(t.id)! }));
    };
    const tied = standings(withRanks([team("a", 5, 0), team("b", 9, 1), team("c", 5, 2), team("d", 1, 3)]));
    expect(tied.map((t) => `${t.rank}${t.id}`)).toEqual(["1b", "2a", "2c", "4d"]);
    // Revealed from the end: d (4th), then c and a (both 2nd), then b.
    const finished = { status: "finished" as const };
    expect(revealedCount({ ...finished, revealed: 0 }, 4)).toBe(0);
    expect(revealedCount({ ...finished, revealed: 9 }, 4)).toBe(4);
    expect(revealedCount({ ...finished, revealed: null }, 4)).toBe(4);
    expect(revealedCount({ status: "live", revealed: null }, 4)).toBe(4);
    // One team: a single step, straight to the result. No teams: nothing to wait for.
    expect(revealedCount({ ...finished, revealed: 0 }, 1)).toBe(0);
    expect(revealedCount({ ...finished, revealed: 1 }, 1)).toBe(1);
    expect(revealedCount({ ...finished, revealed: 0 }, 0)).toBe(0);
    expect(standings(withRanks([team("solo", 3, 0)])).map((t) => t.rank)).toEqual([1]);
  });

  it("treats a retried endGame as already applied", async () => {
    const { run } = await newGame();
    const cid = randomUUID();
    await run({ type: "endGame" }, cid);
    const s = await run({ type: "endGame" }, cid);
    expect(s.game.status).toBe("finished");
  });
});

describe("display controls and settings", () => {
  it("switches the display view and replays intros without touching scores or settings", async () => {
    const { run, teams } = await newGame(2, { showLeader: false, quickValues: [2, 4] });
    await run({ type: "adjust", teamId: teams[0], delta: 3 });
    let s = await run({ type: "setDisplayView", view: "leaderboard" });
    expect(s.game.displayView).toBe("leaderboard");
    s = await run({ type: "playIntro" });
    s = await run({ type: "playIntro" });
    expect(s.game.introSeq).toBe(2);
    expect(scores(s)).toEqual([3, 0]);
    expect(s.game.settings).toMatchObject({ showLeader: false, quickValues: [2, 4] });
    expect(s.canUndo).toBe(true);
  });

  it("changes only the settings that were sent", async () => {
    const { run } = await newGame(2, { showLeader: false, quickValues: [2, 4], confirmDeductionAt: 7, winRule: "lowest" });
    const s = await run({ type: "updateSettings", settings: { showTimer: true } });
    expect(s.game.settings).toEqual({
      winRule: "lowest",
      allowNegative: true,
      quickValues: [2, 4],
      confirmDeductionAt: 7,
      showLeader: false,
      showRanks: true,
      animations: true,
      showTimer: true,
      sound: true,
    });
  });

  it("stores each team's entrance effect", async () => {
    const { run, teams } = await newGame(2);
    let s = await run({ type: "updateTeam", teamId: teams[0], entrance: "smash" });
    expect(s.teams.map((t) => t.entrance)).toEqual(["smash", "random"]);
    s = await run({ type: "addTeam", team: { name: "New", color: "#112233", entrance: "rocket" } });
    expect(s.teams[2].entrance).toBe("rocket");
    s = await run({ type: "updateTeam", teamId: teams[0], name: "Renamed" });
    expect(s.teams[0].entrance).toBe("smash");
  });
});

describe("remote control link", () => {
  it("accepts only its own token and can be replaced", async () => {
    const token = await getRemoteToken(db);
    expect(await getRemoteToken(db)).toBe(token);
    expect(token).not.toBe(await getDisplayToken(db));
    await requireRemoteToken(db, token);
    await expect(requireRemoteToken(db, "nope")).rejects.toMatchObject({ status: 404 });
    await expect(requireRemoteToken(db, await getDisplayToken(db))).rejects.toMatchObject({ status: 404 });
    const fresh = await regenerateRemoteToken(db);
    await expect(requireRemoteToken(db, token)).rejects.toMatchObject({ status: 404 });
    await requireRemoteToken(db, fresh);
  });

  it("hides the activity log and screen count from remotes", async () => {
    const { run, teams } = await newGame(2);
    const snap = await run({ type: "adjust", teamId: teams[0], delta: 4, note: "private note" });
    const remote = toRemoteSnapshot(snap);
    expect(remote.recent).toEqual([]);
    expect(remote.displays).toBe(0);
    expect(remote.teams[0].score).toBe(4);
    expect(remote.canUndo).toBe(true);
    expect(JSON.stringify(remote)).not.toContain("private note");
  });

  it("allows scoring commands only", () => {
    expect([...REMOTE_COMMANDS].sort()).toEqual(["adjust", "redo", "undo"]);
  });
});

describe("team management", () => {
  it("adds, renames, recolours, reorders and removes teams", async () => {
    const { id, run, teams } = await newGame(3);
    let s = await run({ type: "addTeam", team: { name: "Late", color: "#123456" } });
    expect(s.teams).toHaveLength(4);
    const late = s.teams[3].id;
    s = await run({ type: "updateTeam", teamId: late, name: "Latecomers", color: "#abcdef" });
    expect(s.teams[3]).toMatchObject({ name: "Latecomers", color: "#abcdef" });
    s = await run({ type: "reorderTeams", teamIds: [late, teams[2], teams[1], teams[0]] });
    expect(s.teams.map((t) => t.id)).toEqual([late, teams[2], teams[1], teams[0]]);
    await run({ type: "adjust", teamId: teams[1], delta: 6 });
    s = await run({ type: "removeTeam", teamId: teams[1] });
    expect(s.teams.map((t) => t.id)).toEqual([late, teams[2], teams[0]]);
    const detail = await getGameDetail(db, id);
    expect(detail.teams.find((t) => t.id === teams[1])).toMatchObject({ removed: true, score: 6 });
    await expect(run({ type: "adjust", teamId: teams[1], delta: 1 })).rejects.toMatchObject({ status: 404 });
  });

  it("stores and clears a logo", async () => {
    const { run, teams } = await newGame(2);
    const logo = "data:image/png;base64,iVBORw0KGgo=";
    let s = await run({ type: "updateTeam", teamId: teams[0], logo });
    expect(s.teams[0].logoV).toMatch(/^[0-9a-f]{8}$/);
    s = await run({ type: "updateTeam", teamId: teams[0], name: "Renamed" });
    expect(s.teams[0].logoV).not.toBeNull();
    s = await run({ type: "updateTeam", teamId: teams[0], logo: null });
    expect(s.teams[0].logoV).toBeNull();
  });

  it("refuses to drop below two teams or accept a stale order", async () => {
    const { run, teams } = await newGame(2);
    await expect(run({ type: "removeTeam", teamId: teams[0] })).rejects.toMatchObject({ status: 400 });
    await expect(run({ type: "reorderTeams", teamIds: [teams[0]] })).rejects.toMatchObject({ code: "stale_order" });
  });
});

describe("games and history", () => {
  it("allows only one live game and keeps finished games unchanged by later ones", async () => {
    const first = await newGame(2);
    await expect(newGame(2)).rejects.toMatchObject({ code: "live_exists" });
    await first.run({ type: "adjust", teamId: first.teams[0], delta: 8 });
    await first.run({ type: "endGame" });
    const before = await getGameDetail(db, first.id);

    const second = await newGame(5);
    await second.run({ type: "updateTeam", teamId: second.teams[0], name: "Renamed", color: "#000000" });
    await second.run({ type: "adjust", teamId: second.teams[0], delta: 99 });
    expect(await getLiveGameId(db)).toBe(second.id);

    const after = await getGameDetail(db, first.id);
    expect(after).toEqual(before);
    const list = await listGames(db);
    expect(list.map((g) => g.id)).toEqual([second.id, first.id]);
    expect(list[1].teams.map((t) => t.rank)).toEqual([1, 2]);
    expect((await listGames(db, { search: "renamed" })).map((g) => g.id)).toEqual([second.id]);
    expect(await listGames(db, { search: "100%" })).toEqual([]);
  });
});

describe("timer", () => {
  it("sets, starts, pauses and resets", async () => {
    const { run } = await newGame(2);
    let s = await run({ type: "timerSet", mode: "countdown", durationMs: 60_000 });
    expect(s.game.timer).toMatchObject({ running: false, elapsedMs: 0 });
    s = await run({ type: "timerStart" });
    expect(s.game.timer!.running).toBe(true);
    expect(s.game.timer!.startedAt).toBeTypeOf("number");
    s = await run({ type: "timerPause" });
    expect(s.game.timer!.running).toBe(false);
    expect(s.game.timer!.elapsedMs).toBeGreaterThanOrEqual(0);
    s = await run({ type: "timerReset" });
    expect(s.game.timer).toMatchObject({ running: false, elapsedMs: 0, startedAt: null });
  });
});

describe("audience display", () => {
  it("serves the live game, skips unchanged polls and rejects bad tokens", async () => {
    const token = await getDisplayToken(db);
    expect(await getDisplayToken(db)).toBe(token);
    let res = await getDisplayPayload(db, token, null, "tv-1");
    expect(res.payload).toMatchObject({ state: "idle" });

    const { run, teams } = await newGame(2);
    res = await getDisplayPayload(db, token, res.tag, null);
    expect(res.payload).toMatchObject({ state: "game" });
    const same = await getDisplayPayload(db, token, res.tag, null);
    expect(same.payload).toBeNull();

    const op = await run({ type: "adjust", teamId: teams[0], delta: 2 });
    expect(op.displays).toBe(1);
    const next = await getDisplayPayload(db, token, res.tag, null);
    expect(next.payload && next.payload.state === "game" && next.payload.teams[0].score).toBe(2);
    // Display data never includes operator-only fields or the adjustment log.
    expect(next.payload).not.toHaveProperty("canUndo");
    expect(next.payload && next.payload.state === "game" && next.payload.recent).toEqual([]);

    await expect(getDisplayPayload(db, "wrong", null, null)).rejects.toMatchObject({ status: 404 });
    const fresh = await regenerateDisplayToken(db);
    await expect(getDisplayPayload(db, token, null, null)).rejects.toMatchObject({ status: 404 });
    expect((await getDisplayPayload(db, fresh, null, null)).payload).not.toBeNull();
  });

  it("keeps showing a finished game's result", async () => {
    const token = await getDisplayToken(db);
    const { run } = await newGame(2);
    await run({ type: "endGame" });
    const res = await getDisplayPayload(db, token, null, null);
    expect(res.payload && res.payload.state === "game" && res.payload.game.status).toBe("finished");
  });
});

describe("backup and restore", () => {
  it("round-trips every game and never overwrites existing ones", async () => {
    const a = await newGame(3);
    await a.run({ type: "adjust", teamId: a.teams[0], delta: 12 });
    await a.run({ type: "updateTeam", teamId: a.teams[0], entrance: "teleport" });
    await a.run({ type: "adjust", teamId: a.teams[1], delta: 4 });
    await a.run({ type: "undo" });
    await a.run({ type: "endGame" });
    const detail = await getGameDetail(db, a.id);
    const backup = await exportBackup(db);

    // Restoring onto a database that already has the game changes nothing.
    expect(await importBackup(db, backup)).toMatchObject({ imported: 0, skipped: 1 });

    await db.query("delete from games");
    const res = await importBackup(db, JSON.parse(JSON.stringify(backup)));
    expect(res).toMatchObject({ imported: 1, skipped: 0 });
    expect(await getGameDetail(db, a.id)).toEqual(detail);
  });

  it("skips damaged or hostile games without touching existing ones", async () => {
    const victim = await newGame(2);
    await victim.run({ type: "adjust", teamId: victim.teams[0], delta: 9 });
    await victim.run({ type: "endGame" });
    const before = await getGameDetail(db, victim.id);

    const donor = await newGame(2);
    await donor.run({ type: "adjust", teamId: donor.teams[0], delta: 5 });
    const good = (await exportBackup(db)).games.find((g) => g.id === donor.id)!;
    await db.query("delete from games where id = $1", [donor.id]);
    const wrap = (game: unknown) => ({ format: "score-count-backup", version: 1, exportedAt: new Date().toISOString(), games: [game] });
    const clone = () => JSON.parse(JSON.stringify(good));

    // An adjustment pointing at another game's team must not be accepted.
    const crossGame = clone();
    crossGame.events[0].teamId = victim.teams[0];
    expect(await importBackup(db, wrap(crossGame))).toMatchObject({ imported: 0, skipped: 1 });

    // A score that the log does not add up to.
    const wrongScore = clone();
    wrongScore.teams[0].score = 999;
    expect(await importBackup(db, wrap(wrongScore))).toMatchObject({ imported: 0, skipped: 1 });

    // Malformed settings, timer or result are rejected outright.
    for (const patch of [{ settings: { quickValues: "boom" } }, { timer: { junk: true } }, { result: "nope" }]) {
      await expect(importBackup(db, wrap({ ...clone(), ...patch }))).rejects.toMatchObject({ status: 400 });
    }

    expect(await listGames(db)).toHaveLength(1);
    expect(await getGameDetail(db, victim.id)).toEqual(before);

    // A stale event counter is repaired, so the restored live game keeps working.
    const staleSeq = clone();
    staleSeq.eventSeq = 0;
    expect(await importBackup(db, wrap(staleSeq))).toMatchObject({ imported: 1 });
    const s = await donor.run({ type: "adjust", teamId: donor.teams[1], delta: 2 });
    expect(scores(s)).toEqual([5, 2]);
  });

  it("restores a live game as finished, dated by its last activity, when another is live", async () => {
    const old = await newGame(2);
    await old.run({ type: "adjust", teamId: old.teams[1], delta: 4 });
    const backup = await exportBackup(db);
    await db.query("delete from games");
    const current = await newGame(2);

    const res = await importBackup(db, backup);
    expect(res.imported).toBe(1);
    expect(res.notes[0]).toContain("restored as finished");
    const detail = await getGameDetail(db, old.id);
    expect(detail.game.status).toBe("finished");
    expect(detail.game.result).toEqual({ kind: "winner", teamIds: [old.teams[1]] });
    expect(detail.game.endedAt).toBe(detail.events.at(-1)!.at);
    expect(await getLiveGameId(db)).toBe(current.id);
  });

  it("restores backups made before entrance effects existed", async () => {
    const g = await newGame(2);
    await g.run({ type: "endGame" });
    const backup = JSON.parse(JSON.stringify(await exportBackup(db)));
    for (const t of backup.games[0].teams) delete t.entrance;
    await db.query("delete from games");
    expect(await importBackup(db, backup)).toMatchObject({ imported: 1 });
    expect((await getGameDetail(db, g.id)).teams.map((t) => t.entrance)).toEqual(["random", "random"]);
  });

  it("rejects files that are not backups", async () => {
    await expect(importBackup(db, { hello: "world" })).rejects.toMatchObject({ status: 400 });
  });
});
