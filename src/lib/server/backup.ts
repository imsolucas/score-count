import { z } from "zod";
import type { Db } from "./db";
import { computeResult } from "../shared/ranking";
import { AppError, getDefaults, saveDefaults } from "./games";
import { ENTRANCES, LIMITS, defaultsSchema, gameSettingsSchema } from "../shared/types";

const iso = z.iso.datetime({ offset: true });
const uuid = z.uuid();

const timerSchema = z.object({
  mode: z.enum(["countdown", "stopwatch"]),
  durationMs: z.number().int().min(0),
  running: z.boolean(),
  startedAt: z.number().nullable(),
  elapsedMs: z.number().min(0),
});
const resultSchema = z.object({ kind: z.enum(["winner", "draw"]), teamIds: z.array(uuid).min(1) });
const logoSchema = z
  .string()
  .max(LIMITS.logoMaxChars)
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/);

const gameBackupSchema = z.object({
  id: uuid,
  name: z.string().min(1).max(200),
  status: z.enum(["live", "finished"]),
  settings: gameSettingsSchema,
  version: z.number().int(),
  eventSeq: z.number().int(),
  currentRound: z.number().int(),
  timer: timerSchema.nullable(),
  result: resultSchema.nullable(),
  startedAt: iso,
  endedAt: iso.nullable(),
  /** How far the host got in revealing the result. Absent in older backups: everything shows. */
  revealed: z.number().int().min(0).nullable().optional(),
  teams: z.array(
    z.object({
      id: uuid,
      name: z.string().min(1).max(200),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      logo: logoSchema.nullable(),
      position: z.number().int(),
      score: z.number().int(),
      finalRank: z.number().int().nullable(),
      removedAt: iso.nullable(),
      // Absent in backups made before entrance effects existed.
      entrance: z.string().max(40).default("random"),
    }),
  ),
  rounds: z.array(
    z.object({ number: z.number().int().min(1), name: z.string().max(200).nullable(), startedAt: iso, endedAt: iso.nullable() }),
  ),
  events: z.array(
    z.object({
      id: uuid,
      seq: z.number().int(),
      teamId: uuid,
      round: z.number().int(),
      kind: z.enum(["adjust", "undo", "redo"]),
      delta: z.number().int(),
      note: z.string().max(500).nullable(),
      targetEventId: uuid.nullable(),
      batchId: uuid,
      state: z.enum(["active", "undone", "discarded"]).nullable(),
      createdAt: iso,
    }),
  ),
});

const backupSchema = z.object({
  format: z.literal("score-count-backup"),
  version: z.literal(1),
  exportedAt: iso,
  defaults: defaultsSchema.optional(),
  games: z.array(gameBackupSchema),
});
export type Backup = z.infer<typeof backupSchema>;

const d = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString());

export async function exportBackup(db: Db): Promise<Backup> {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  // One snapshot for all four reads, so a backup taken mid-game is consistent.
  const { games, teams, rounds, events } = await db.tx(async (q) => {
    await q.query("set transaction isolation level repeatable read");
    return {
      games: (await q.query<any>("select * from games order by started_at")).rows,
      teams: (await q.query<any>("select * from game_teams order by position, id")).rows,
      rounds: (await q.query<any>("select * from rounds order by number")).rows,
      events: (await q.query<any>("select * from score_events order by seq")).rows,
    };
  });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return {
    format: "score-count-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    defaults: await getDefaults(db),
    games: games.map((g) => ({
      id: g.id,
      name: g.name,
      status: g.status,
      settings: g.settings,
      version: g.version,
      eventSeq: g.event_seq,
      currentRound: g.current_round,
      timer: g.timer,
      result: g.result,
      startedAt: d(g.started_at)!,
      endedAt: d(g.ended_at),
      revealed: g.revealed,
      teams: teams
        .filter((t) => t.game_id === g.id)
        .map((t) => ({
          id: t.id,
          name: t.name,
          color: t.color,
          logo: t.logo,
          position: t.position,
          score: t.score,
          finalRank: t.final_rank,
          removedAt: d(t.removed_at),
          entrance: t.entrance,
        })),
      rounds: rounds
        .filter((r) => r.game_id === g.id)
        .map((r) => ({ number: r.number, name: r.name, startedAt: d(r.started_at)!, endedAt: d(r.ended_at) })),
      events: events
        .filter((e) => e.game_id === g.id)
        .map((e) => ({
          id: e.id,
          seq: e.seq,
          teamId: e.team_id,
          round: e.round_number,
          kind: e.kind,
          delta: e.delta,
          note: e.note,
          targetEventId: e.target_event_id,
          batchId: e.batch_id,
          state: e.state,
          createdAt: d(e.created_at)!,
        })),
    })),
  };
}

/** Returns a reason when a game's records do not hang together, else null. */
function inconsistency(g: Backup["games"][number]): string | null {
  const teamIds = new Set(g.teams.map((t) => t.id));
  const eventIds = new Set(g.events.map((e) => e.id));
  const rounds = new Set(g.rounds.map((r) => r.number));
  if (teamIds.size !== g.teams.length || eventIds.size !== g.events.length) return "duplicate ids";
  if (new Set(g.events.map((e) => e.seq)).size !== g.events.length) return "duplicate event numbers";
  if (!rounds.has(g.currentRound)) return "current round is missing";
  const sums = new Map<string, number>();
  for (const e of g.events) {
    if (!teamIds.has(e.teamId)) return "an adjustment refers to a team outside the game";
    if (e.targetEventId && !eventIds.has(e.targetEventId)) return "an undo refers to a missing adjustment";
    if ((e.kind === "adjust") !== (e.state !== null)) return "adjustment states are inconsistent";
    sums.set(e.teamId, (sums.get(e.teamId) ?? 0) + e.delta);
  }
  for (const t of g.teams) {
    if ((sums.get(t.id) ?? 0) !== t.score) return `the log does not add up to ${t.name}'s score`;
  }
  if (g.result && !g.result.teamIds.every((id) => teamIds.has(id))) return "the result names an unknown team";
  if (g.status === "finished" && !g.result) return "a finished game has no result";
  return null;
}

const known = (entrance: string) => (ENTRANCES.some((e) => e.id === entrance) ? entrance : "random");

export type ImportResult = { imported: number; skipped: number; notes: string[] };

/**
 * Restores games from a backup file. It only ever adds: a game whose id is
 * already present is left untouched, so restoring can never overwrite or
 * delete existing history.
 */
export async function importBackup(db: Db, raw: unknown, opts: { restoreDefaults?: boolean } = {}): Promise<ImportResult> {
  const parsed = backupSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(400, "This file is not a valid Score Count backup.", "bad_backup");
  }
  const backup = parsed.data;
  const result: ImportResult = { imported: 0, skipped: 0, notes: [] };

  for (const g of backup.games) {
    const done = await db.tx(async (q) => {
      const exists = (await q.query("select 1 from games where id = $1", [g.id])).rows.length > 0;
      if (exists) return false;
      const problem = inconsistency(g);
      if (problem) {
        result.notes.push(`"${g.name}" was skipped because the file is damaged (${problem}).`);
        return false;
      }
      const lastSeq = g.events.reduce((m, e) => Math.max(m, e.seq), 0);
      // When a game that was live has to be stored as finished, date it by its
      // last activity so it does not pop up on the display as a fresh result.
      const lastActivity = [g.startedAt, ...g.rounds.map((r) => r.startedAt), ...g.events.map((e) => e.createdAt)]
        .map((t) => new Date(t).getTime())
        .reduce((a, b) => Math.max(a, b));
      let status = g.status;
      if (status === "live") {
        const live = (await q.query("select 1 from games where status = 'live'")).rows.length > 0;
        if (live) {
          result.notes.push(`"${g.name}" was live in the backup; it was restored as finished because another game is live.`);
          status = "finished";
        }
      }
      let gameResult = g.result;
      if (status === "finished" && !gameResult) {
        const active = g.teams.filter((t) => !t.removedAt);
        gameResult = computeResult(active.length ? active : g.teams, g.settings.winRule);
      }
      await q.query(
        `insert into games (id, name, status, settings, version, event_seq, current_round, timer, result, started_at, ended_at, revealed)
         values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, $12)`,
        [
          g.id,
          g.name,
          status,
          JSON.stringify(g.settings),
          g.version,
          Math.max(g.eventSeq, lastSeq),
          g.currentRound,
          g.timer == null ? null : JSON.stringify(g.timer),
          gameResult == null ? null : JSON.stringify(gameResult),
          g.startedAt,
          g.endedAt ?? (status === "finished" ? new Date(lastActivity).toISOString() : null),
          // A game that was live in the backup has no reveal to resume.
          g.status === "finished" ? (g.revealed ?? null) : null,
        ],
      );
      for (const t of g.teams) {
        await q.query(
          `insert into game_teams (id, game_id, name, color, logo, position, score, final_rank, removed_at, entrance)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [t.id, g.id, t.name, t.color, t.logo, t.position, t.score, t.finalRank, t.removedAt, known(t.entrance)],
        );
      }
      for (const r of g.rounds) {
        await q.query("insert into rounds (game_id, number, name, started_at, ended_at) values ($1, $2, $3, $4, $5)", [
          g.id,
          r.number,
          r.name,
          r.startedAt,
          r.endedAt,
        ]);
      }
      for (const e of [...g.events].sort((a, b) => a.seq - b.seq)) {
        await q.query(
          `insert into score_events (id, game_id, seq, team_id, round_number, kind, delta, note, target_event_id, batch_id, state, created_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [e.id, g.id, e.seq, e.teamId, e.round, e.kind, e.delta, e.note, e.targetEventId, e.batchId, e.state, e.createdAt],
        );
      }
      return true;
    }).catch((err) => {
      // Ids that collide with another game's rows mean a damaged or foreign file.
      if (err instanceof AppError) throw err;
      result.notes.push(`"${g.name}" could not be restored (${(err as Error).message}).`);
      return false;
    });
    if (done) result.imported += 1;
    else result.skipped += 1;
  }

  if (opts.restoreDefaults && backup.defaults) await saveDefaults(db, backup.defaults);
  return result;
}
