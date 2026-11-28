import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Db, Queryable } from "./db";
import { computeResult, rankTeams, timerElapsed } from "../shared/ranking";
import {
  DEFAULT_DEFAULTS,
  LIMITS,
  defaultsSchema,
  gameSettingsSchema,
  type Command,
  type CreateGameInput,
  type Defaults,
  type DisplayView,
  type EntranceId,
  type DisplayPayload,
  type EventView,
  type GameDetail,
  type GameResult,
  type GameSettings,
  type GameSummary,
  type GameView,
  type OperatorSnapshot,
  type Snapshot,
  type TeamView,
  type TimerState,
} from "../shared/types";

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

type GameRow = {
  id: string;
  name: string;
  status: "live" | "finished";
  settings: unknown;
  version: number;
  event_seq: number;
  current_round: number;
  timer: TimerState | null;
  result: GameResult | null;
  started_at: Date;
  ended_at: Date | null;
  round_name?: string | null;
  display_view: DisplayView;
  intro_seq: number;
  revealed: number | null;
};

type TeamRow = {
  id: string;
  name: string;
  color: string;
  logo_v: string | null;
  position: number;
  score: number;
  final_rank: number | null;
  removed_at: Date | null;
  entrance: EntranceId;
};

type EventRow = {
  id: string;
  seq: number;
  team_id: string;
  kind: "adjust" | "undo" | "redo";
  delta: number;
  note: string | null;
  round_number: number;
  batch_id: string;
  state: "active" | "undone" | "discarded" | null;
  created_at: Date;
};

const TEAM_COLS = `id, name, color, case when logo is null then null else substr(md5(logo), 1, 8) end as logo_v,
  position, score, final_rank, removed_at, entrance`;
const EVENT_COLS = "id, seq, team_id, kind, delta, note, round_number, batch_id, state, created_at";
const RECENT_EVENTS = 30;

const ms = (d: Date | string) => new Date(d).getTime();

function parseSettings(raw: unknown): GameSettings {
  return gameSettingsSchema.parse(raw ?? {});
}

function toGameView(g: GameRow): GameView {
  return {
    id: g.id,
    name: g.name,
    status: g.status,
    version: g.version,
    eventSeq: g.event_seq,
    currentRound: g.current_round,
    roundName: g.round_name ?? null,
    settings: parseSettings(g.settings),
    timer: g.timer,
    result: g.result,
    startedAt: ms(g.started_at),
    endedAt: g.ended_at ? ms(g.ended_at) : null,
    displayView: g.display_view,
    introSeq: g.intro_seq,
    revealed: g.revealed,
  };
}

function toEventView(e: EventRow): EventView {
  return {
    seq: e.seq,
    teamId: e.team_id,
    kind: e.kind,
    delta: e.delta,
    note: e.note,
    round: e.round_number,
    at: ms(e.created_at),
    ...(e.state ? { state: e.state } : {}),
  };
}

function toTeamViews(rows: TeamRow[], winRule: GameSettings["winRule"]): TeamView[] {
  const ranks = rankTeams(rows, winRule);
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
    logoV: t.logo_v,
    position: t.position,
    score: t.score,
    rank: ranks.get(t.id) ?? 1,
    entrance: t.entrance,
  }));
}

const GAME_SELECT = `select g.*, r.name as round_name from games g
  left join rounds r on r.game_id = g.id and r.number = g.current_round`;

async function loadSnapshot(q: Queryable, gameId: string): Promise<Snapshot> {
  const g = (await q.query<GameRow>(`${GAME_SELECT} where g.id = $1`, [gameId])).rows[0];
  if (!g) throw new AppError(404, "Game not found", "not_found");
  const game = toGameView(g);
  const teams = (
    await q.query<TeamRow>(
      `select ${TEAM_COLS} from game_teams where game_id = $1 and removed_at is null order by position, id`,
      [gameId],
    )
  ).rows;
  const events = (
    await q.query<EventRow>(
      `select ${EVENT_COLS} from score_events where game_id = $1 order by seq desc limit ${RECENT_EVENTS}`,
      [gameId],
    )
  ).rows.reverse();
  return {
    game,
    teams: toTeamViews(teams, game.settings.winRule),
    recent: events.map(toEventView),
    serverNow: Date.now(),
  };
}

export async function getSnapshot(db: Db, gameId: string): Promise<Snapshot> {
  return loadSnapshot(db, gameId);
}

async function operatorExtras(q: Queryable, gameId: string) {
  const { rows } = await q.query<{ can_undo: boolean; can_redo: boolean; displays: number }>(
    `select
       exists (select 1 from score_events where game_id = $1 and kind = 'adjust' and state = 'active') as can_undo,
       exists (select 1 from score_events where game_id = $1 and kind = 'adjust' and state = 'undone') as can_redo,
       (select count(*)::int from display_clients where last_seen > now() - interval '40 seconds') as displays`,
    [gameId],
  );
  return { canUndo: rows[0].can_undo, canRedo: rows[0].can_redo, displays: rows[0].displays };
}

export async function getOperatorSnapshot(db: Db, gameId: string): Promise<OperatorSnapshot> {
  const snap = await loadSnapshot(db, gameId);
  return { ...snap, ...(await operatorExtras(db, gameId)) };
}

/** The most recently finished scoreboard, for the "last result" views. */
export async function getLastFinishedId(db: Db): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>(
    "select id from games where status = 'finished' order by ended_at desc nulls last limit 1",
  );
  return rows[0]?.id ?? null;
}

export async function getLiveGameId(db: Db): Promise<string | null> {
  const { rows } = await db.query<{ id: string }>("select id from games where status = 'live' limit 1");
  return rows[0]?.id ?? null;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

export async function createGame(db: Db, input: CreateGameInput): Promise<string> {
  const id = randomUUID();
  try {
    await db.tx(async (q) => {
      await q.query("insert into games (id, name, status, settings) values ($1, $2, 'live', $3::jsonb)", [
        id,
        input.name,
        JSON.stringify(input.settings),
      ]);
      for (let i = 0; i < input.teams.length; i++) {
        const t = input.teams[i];
        await q.query(
          "insert into game_teams (id, game_id, name, color, logo, position, entrance) values ($1, $2, $3, $4, $5, $6, $7)",
          [randomUUID(), id, t.name, t.color, t.logo ?? null, i, t.entrance ?? "random"],
        );
      }
      await q.query("insert into rounds (game_id, number) values ($1, 1)", [id]);
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError(409, "Another scoreboard is already live. Finish it before starting a new one.", "live_exists");
    }
    throw err;
  }
  return id;
}

/* ------------------------------------------------------------------ */
/* Commands                                                            */
/* ------------------------------------------------------------------ */

type Ctx = {
  q: Queryable;
  game: GameRow;
  settings: GameSettings;
  commandId: string;
  /** Next event sequence number; written back to the game row at the end. */
  seq: number;
};

async function activeTeams(q: Queryable, gameId: string) {
  return (
    await q.query<{ id: string; score: number; position: number }>(
      "select id, score, position from game_teams where game_id = $1 and removed_at is null order by position, id",
      [gameId],
    )
  ).rows;
}

async function insertEvent(
  ctx: Ctx,
  e: { teamId: string; kind: "adjust" | "undo" | "redo"; delta: number; note?: string | null; round: number; target?: string; batch: string },
) {
  ctx.seq += 1;
  await ctx.q.query(
    `insert into score_events (id, game_id, seq, team_id, round_number, kind, delta, note, target_event_id, batch_id, state)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      randomUUID(),
      ctx.game.id,
      ctx.seq,
      e.teamId,
      e.round,
      e.kind,
      e.delta,
      e.note ?? null,
      e.target ?? null,
      e.batch,
      e.kind === "adjust" ? "active" : null,
    ],
  );
  await ctx.q.query("update game_teams set score = score + $1 where id = $2 and game_id = $3", [
    e.delta,
    e.teamId,
    ctx.game.id,
  ]);
}

/** A new adjustment makes anything previously undone unreachable by redo. */
async function discardRedoChain(ctx: Ctx) {
  await ctx.q.query(
    "update score_events set state = 'discarded' where game_id = $1 and kind = 'adjust' and state = 'undone'",
    [ctx.game.id],
  );
}

function clampDelta(score: number, delta: number, allowNegative: boolean): number {
  if (allowNegative || score + delta >= 0) return delta;
  // Never push a score below zero; never make an already negative score worse.
  return score > 0 ? -score : 0;
}

async function apply(ctx: Ctx, cmd: Command): Promise<void> {
  const { q, game, settings } = ctx;
  switch (cmd.type) {
    case "adjust": {
      const team = (
        await q.query<{ score: number }>(
          "select score from game_teams where id = $1 and game_id = $2 and removed_at is null",
          [cmd.teamId, game.id],
        )
      ).rows[0];
      if (!team) throw new AppError(404, "Team not found in this game", "team_not_found");
      const delta = clampDelta(team.score, cmd.delta, settings.allowNegative);
      if (delta === 0) return;
      await discardRedoChain(ctx);
      await insertEvent(ctx, {
        teamId: cmd.teamId,
        kind: "adjust",
        delta,
        note: cmd.note || null,
        round: game.current_round,
        batch: ctx.commandId,
      });
      return;
    }
    case "resetScores": {
      const teams = (await activeTeams(q, game.id)).filter((t) => t.score !== 0);
      if (teams.length === 0) return;
      await discardRedoChain(ctx);
      for (const t of teams) {
        await insertEvent(ctx, {
          teamId: t.id,
          kind: "adjust",
          delta: -t.score,
          note: "Scores reset",
          round: game.current_round,
          batch: ctx.commandId,
        });
      }
      return;
    }
    case "undo":
    case "redo": {
      const undo = cmd.type === "undo";
      // Undo takes the newest active adjustment; redo the oldest undone one.
      const head = (
        await q.query<{ batch_id: string }>(
          `select batch_id from score_events
           where game_id = $1 and kind = 'adjust' and state = $2
           order by seq ${undo ? "desc" : "asc"} limit 1`,
          [game.id, undo ? "active" : "undone"],
        )
      ).rows[0];
      if (!head) return;
      const targets = (
        await q.query<EventRow>(
          `select ${EVENT_COLS} from score_events
           where game_id = $1 and kind = 'adjust' and state = $2 and batch_id = $3 order by seq`,
          [game.id, undo ? "active" : "undone", head.batch_id],
        )
      ).rows;
      for (const t of targets) {
        await q.query("update score_events set state = $1 where id = $2", [undo ? "undone" : "active", t.id]);
        await insertEvent(ctx, {
          teamId: t.team_id,
          kind: undo ? "undo" : "redo",
          delta: undo ? -t.delta : t.delta,
          note: t.note,
          round: t.round_number,
          target: t.id,
          batch: ctx.commandId,
        });
      }
      return;
    }
    case "addTeam": {
      const teams = await activeTeams(q, game.id);
      if (teams.length >= LIMITS.maxTeams) throw new AppError(400, `A scoreboard can have at most ${LIMITS.maxTeams} teams`);
      const position = teams.reduce((m, t) => Math.max(m, t.position), -1) + 1;
      await q.query(
        "insert into game_teams (id, game_id, name, color, logo, position, entrance) values ($1, $2, $3, $4, $5, $6, $7)",
        [cmd.id ?? randomUUID(), game.id, cmd.team.name, cmd.team.color, cmd.team.logo ?? null, position, cmd.team.entrance ?? "random"],
      );
      return;
    }
    case "updateTeam": {
      const res = await q.query<{ id: string }>(
        `update game_teams set
           name = coalesce($3, name),
           color = coalesce($4, color),
           logo = case when $5::boolean then $6 else logo end,
           entrance = coalesce($7, entrance)
         where id = $1 and game_id = $2 and removed_at is null returning id`,
        [cmd.teamId, game.id, cmd.name ?? null, cmd.color ?? null, cmd.logo !== undefined, cmd.logo ?? null, cmd.entrance ?? null],
      );
      if (res.rows.length === 0) throw new AppError(404, "Team not found in this game", "team_not_found");
      return;
    }
    case "removeTeam": {
      const teams = await activeTeams(q, game.id);
      if (!teams.some((t) => t.id === cmd.teamId)) throw new AppError(404, "Team not found in this game", "team_not_found");
      if (teams.length <= LIMITS.minTeams) throw new AppError(400, `A scoreboard needs at least ${LIMITS.minTeams} teams`);
      await q.query("update game_teams set removed_at = now() where id = $1", [cmd.teamId]);
      return;
    }
    case "reorderTeams": {
      const teams = await activeTeams(q, game.id);
      const ids = new Set(teams.map((t) => t.id));
      const unique = new Set(cmd.teamIds);
      if (unique.size !== ids.size || cmd.teamIds.some((id) => !ids.has(id))) {
        throw new AppError(409, "The team list changed. Reload and try again.", "stale_order");
      }
      for (let i = 0; i < cmd.teamIds.length; i++) {
        await q.query("update game_teams set position = $1 where id = $2", [i, cmd.teamIds[i]]);
      }
      return;
    }
    case "renameGame": {
      game.name = cmd.name;
      return;
    }
    case "updateSettings": {
      // Only keys that were actually sent change; everything else stays as it was.
      const patch = Object.fromEntries(Object.entries(cmd.settings).filter(([, v]) => v !== undefined));
      ctx.settings = gameSettingsSchema.parse({ ...settings, ...patch });
      return;
    }
    case "setDisplayView": {
      game.display_view = cmd.view;
      return;
    }
    case "playIntro": {
      game.intro_seq += 1;
      return;
    }
    case "timerSet": {
      game.timer = { mode: cmd.mode, durationMs: cmd.durationMs, running: false, startedAt: null, elapsedMs: 0 };
      return;
    }
    case "timerStart": {
      const t = game.timer;
      if (!t || t.running) return;
      const finished = t.mode === "countdown" && t.elapsedMs >= t.durationMs;
      game.timer = { ...t, running: true, startedAt: Date.now(), elapsedMs: finished ? 0 : t.elapsedMs };
      return;
    }
    case "timerPause": {
      const t = game.timer;
      if (!t || !t.running) return;
      game.timer = { ...t, running: false, startedAt: null, elapsedMs: timerElapsed(t, Date.now()) };
      return;
    }
    case "timerReset": {
      const t = game.timer;
      if (!t) return;
      game.timer = { ...t, running: false, startedAt: null, elapsedMs: 0 };
      return;
    }
    case "reveal": {
      const total = (await activeTeams(q, game.id)).length;
      // Forward only, so a repeated or late click never hides a team again.
      game.revealed = Math.max(game.revealed ?? total, Math.min(cmd.count, total));
      return;
    }
    case "endGame": {
      const teams = await activeTeams(q, game.id);
      const ranks = rankTeams(teams, settings.winRule);
      for (const t of teams) {
        await q.query("update game_teams set final_rank = $1 where id = $2", [ranks.get(t.id), t.id]);
      }
      game.result = computeResult(teams, settings.winRule);
      if (game.timer?.running) {
        game.timer = { ...game.timer, running: false, startedAt: null, elapsedMs: timerElapsed(game.timer, Date.now()) };
      }
      game.status = "finished";
      // Nothing is on show yet: the host reveals the places one by one.
      game.revealed = 0;
      await q.query("update rounds set ended_at = now() where game_id = $1 and number = $2", [
        game.id,
        game.current_round,
      ]);
      return;
    }
  }
}

/**
 * Applies one operator command. All serialisation lives in Postgres: the game
 * row is locked for the transaction, so concurrent function instances apply
 * commands strictly one after another, and a repeated commandId is a no-op.
 */
export async function executeCommand(
  db: Db,
  gameId: string,
  commandId: string,
  command: Command,
): Promise<OperatorSnapshot> {
  return db.tx(async (q) => {
    const game = (await q.query<GameRow>("select * from games where id = $1 for update", [gameId])).rows[0];
    if (!game) throw new AppError(404, "Game not found", "not_found");

    const fresh = await q.query(
      "insert into commands (game_id, command_id) values ($1, $2) on conflict do nothing returning command_id",
      [gameId, commandId],
    );
    if (fresh.rows.length > 0) {
      // Finished games are immutable. (A retried command that already ended the
      // game falls through the idempotency check above instead.)
      // The exceptions change no scores: revealing the result step by step, and
      // replaying the winner reveal on the big screen.
      const replay = game.status === "finished" && (command.type === "playIntro" || command.type === "reveal");
      if (game.status !== "live" && !replay) {
        throw new AppError(409, "This scoreboard has finished and can no longer be changed.", "finished");
      }
      if (command.type === "reveal" && !replay) {
        throw new AppError(409, "Finish the scoreboard before revealing the results.", "not_finished");
      }
      if (replay) {
        // Put this result back on the big screen, even if it finished a while ago.
        await q.query(
          `insert into app_settings (key, value) values ('shownResult', $1::jsonb)
           on conflict (key) do update set value = excluded.value`,
          [JSON.stringify({ id: game.id, at: new Date().toISOString() })],
        );
      }

      const ctx: Ctx = { q, game, settings: parseSettings(game.settings), commandId, seq: game.event_seq };
      await apply(ctx, command);
      await q.query(
        `update games set name = $2, status = $3, settings = $4::jsonb, version = version + 1, event_seq = $5,
           current_round = $6, timer = $7::jsonb, result = $8::jsonb,
           display_view = $9, intro_seq = $10, revealed = $11,
           -- Revealing or replaying a result later must not move its finish time.
           ended_at = case when $3 = 'finished' then coalesce(ended_at, now()) else null end
         where id = $1`,
        [
          gameId,
          game.name,
          game.status,
          JSON.stringify(ctx.settings),
          ctx.seq,
          game.current_round,
          game.timer ? JSON.stringify(game.timer) : null,
          game.result ? JSON.stringify(game.result) : null,
          game.display_view,
          game.intro_seq,
          game.revealed,
        ],
      );
    }
    const snap = await loadSnapshot(q, gameId);
    return { ...snap, ...(await operatorExtras(q, gameId)) };
  });
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

export async function listGames(db: Db, opts: { search?: string } = {}): Promise<GameSummary[]> {
  const search = opts.search?.trim();
  const games = (
    await db.query<GameRow & { rounds: number }>(
      `select g.*, (select count(*)::int from rounds r where r.game_id = g.id) as rounds
       from games g
       where ($1::text is null
              or g.name ilike '%' || $1 || '%'
              or exists (select 1 from game_teams t where t.game_id = g.id and t.name ilike '%' || $1 || '%'))
       order by (g.status = 'live') desc, coalesce(g.ended_at, g.started_at) desc
       limit 500`,
      [search ? search.replace(/[\\%_]/g, "\\$&") : null],
    )
  ).rows;
  if (games.length === 0) return [];
  const teams = (
    await db.query<TeamRow & { game_id: string }>(
      `select game_id, ${TEAM_COLS} from game_teams
       where game_id = any($1::uuid[]) and removed_at is null order by position, id`,
      [games.map((g) => g.id)],
    )
  ).rows;
  return games.map((g) => {
    const mine = teams.filter((t) => t.game_id === g.id);
    const live = rankTeams(mine, parseSettings(g.settings).winRule);
    return {
      id: g.id,
      name: g.name,
      status: g.status,
      startedAt: ms(g.started_at),
      endedAt: g.ended_at ? ms(g.ended_at) : null,
      rounds: g.rounds,
      result: g.result,
      teams: mine.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        score: t.score,
        rank: t.final_rank ?? live.get(t.id) ?? null,
      })),
    };
  });
}

export async function getGameDetail(db: Db, gameId: string): Promise<GameDetail> {
  const g = (await db.query<GameRow>(`${GAME_SELECT} where g.id = $1`, [gameId])).rows[0];
  if (!g) throw new AppError(404, "Game not found", "not_found");
  const game = toGameView(g);
  const teamRows = (
    await db.query<TeamRow>(`select ${TEAM_COLS} from game_teams where game_id = $1 order by position, id`, [gameId])
  ).rows;
  const ranks = rankTeams(
    teamRows.filter((t) => !t.removed_at),
    game.settings.winRule,
  );
  const rounds = (
    await db.query<{ number: number; name: string | null; started_at: Date; ended_at: Date | null }>(
      "select number, name, started_at, ended_at from rounds where game_id = $1 order by number",
      [gameId],
    )
  ).rows;
  const perRound = (
    await db.query<{ round_number: number; team_id: string; total: number }>(
      `select round_number, team_id, sum(delta)::int as total from score_events
       where game_id = $1 group by round_number, team_id`,
      [gameId],
    )
  ).rows;
  const events = (
    await db.query<EventRow>(`select ${EVENT_COLS} from score_events where game_id = $1 order by seq`, [gameId])
  ).rows;
  return {
    game,
    teams: teamRows.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      logoV: t.logo_v,
      position: t.position,
      score: t.score,
      rank: ranks.get(t.id) ?? 0,
      entrance: t.entrance,
      removed: t.removed_at !== null,
      finalRank: t.final_rank,
    })),
    rounds: rounds.map((r) => ({
      number: r.number,
      name: r.name,
      startedAt: ms(r.started_at),
      endedAt: r.ended_at ? ms(r.ended_at) : null,
      scores: Object.fromEntries(perRound.filter((p) => p.round_number === r.number).map((p) => [p.team_id, p.total])),
    })),
    events: events.map(toEventView),
  };
}

export async function getTeamLogo(db: Db, teamId: string): Promise<string | null> {
  const { rows } = await db.query<{ logo: string | null }>("select logo from game_teams where id = $1", [teamId]);
  return rows[0]?.logo ?? null;
}

/* ------------------------------------------------------------------ */
/* App settings and the audience display                               */
/* ------------------------------------------------------------------ */

async function getSetting<T>(q: Queryable, key: string): Promise<T | null> {
  const { rows } = await q.query<{ value: T }>("select value from app_settings where key = $1", [key]);
  return rows[0]?.value ?? null;
}

async function setSetting(q: Queryable, key: string, value: unknown): Promise<void> {
  await q.query(
    "insert into app_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value",
    [key, JSON.stringify(value)],
  );
}

export async function getDefaults(db: Db): Promise<Defaults> {
  const parsed = defaultsSchema.safeParse(await getSetting(db, "defaults"));
  return parsed.success ? parsed.data : DEFAULT_DEFAULTS;
}

export async function saveDefaults(db: Db, defaults: Defaults): Promise<void> {
  await setSetting(db, "defaults", defaults);
}

const newToken = () => randomBytes(12).toString("base64url");

/** The unguessable token in the audience display link; created on first use. */
export async function getDisplayToken(db: Db): Promise<string> {
  const existing = await getSetting<string>(db, "displayToken");
  if (existing) return existing;
  await db.query(
    "insert into app_settings (key, value) values ('displayToken', $1::jsonb) on conflict (key) do nothing",
    [JSON.stringify(newToken())],
  );
  return (await getSetting<string>(db, "displayToken"))!;
}

export async function regenerateDisplayToken(db: Db): Promise<string> {
  const token = newToken();
  await setSetting(db, "displayToken", token);
  return token;
}

/**
 * The token in the remote-control link. Anyone holding it can add and deduct
 * points (and undo), but cannot reach setup, settings, history or backups.
 */
export async function getRemoteToken(db: Db): Promise<string> {
  const existing = await getSetting<string>(db, "remoteToken");
  if (existing) return existing;
  await db.query("insert into app_settings (key, value) values ('remoteToken', $1::jsonb) on conflict (key) do nothing", [
    JSON.stringify(newToken()),
  ]);
  return (await getSetting<string>(db, "remoteToken"))!;
}

export async function regenerateRemoteToken(db: Db): Promise<string> {
  const token = newToken();
  await setSetting(db, "remoteToken", token);
  return token;
}

/** What a phone remote gets: scores and undo state, without the operator's activity log. */
export function toRemoteSnapshot(snap: OperatorSnapshot): OperatorSnapshot {
  return { ...snap, recent: [], displays: 0 };
}

export async function requireRemoteToken(db: Db, token: string): Promise<void> {
  const real = await getSetting<string>(db, "remoteToken");
  const a = Buffer.from(token);
  const b = Buffer.from(real ?? "");
  if (!real || a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(404, "This remote-control link is not valid.", "bad_token");
  }
}

/** How long a finished game's result stays on the audience display. */
const RESULT_LINGER = "6 hours";

/**
 * Poll endpoint for the audience display. Returns null when the client's tag
 * is still current, so the common case costs a single small query.
 */
export async function getDisplayPayload(
  db: Db,
  token: string,
  knownTag: string | null,
  heartbeatId: string | null,
): Promise<{ tag: string; payload: DisplayPayload | null }> {
  const head = (
    await db.query<{ token: string | null; id: string | null; version: number | null }>(
      `with shown as (
         select (value ->> 'id')::uuid as id, (value ->> 'at')::timestamptz as at
         from app_settings where key = 'shownResult'
       )
       select (select value #>> '{}' from app_settings where key = 'displayToken') as token, g.id, g.version
       from (select 1) one
       left join lateral (
         -- The live scoreboard; otherwise the latest result (finished, or replayed by the operator).
         select gm.id, gm.version from games gm left join shown s on s.id = gm.id
         where gm.status = 'live' or greatest(gm.ended_at, s.at) > now() - interval '${RESULT_LINGER}'
         order by (gm.status = 'live') desc, greatest(gm.ended_at, s.at) desc nulls last limit 1
       ) g on true`,
    )
  ).rows[0];
  if (!head.token || head.token !== token) throw new AppError(404, "This display link is not valid.", "bad_token");

  if (heartbeatId) {
    await db.query(
      `insert into display_clients (id, last_seen) values ($1, now())
       on conflict (id) do update set last_seen = now()`,
      [heartbeatId.slice(0, 64)],
    );
    await db.query("delete from display_clients where last_seen < now() - interval '1 day'");
  }

  const tag = head.id ? `${head.id}:${head.version}` : "idle";
  if (knownTag === tag) return { tag, payload: null };
  if (!head.id) return { tag, payload: { state: "idle", serverNow: Date.now() } };
  const snap = await loadSnapshot(db, head.id);
  // The snapshot may be newer than the head query; tag it with what it holds.
  // The public display gets scores only: no adjustment log or operator notes.
  return { tag: `${snap.game.id}:${snap.game.version}`, payload: { state: "game", ...snap, recent: [] } };
}
