import type { GameResult, TimerState } from "./types";

export type Rankable = { id: string; score: number };

/**
 * Standard competition ranking ("1, 2, 2, 4"): teams with equal scores share a
 * rank and the next rank skips accordingly.
 */
export function rankTeams<T extends Rankable>(teams: T[], winRule: "highest" | "lowest"): Map<string, number> {
  const sorted = [...teams].sort((a, b) => (winRule === "highest" ? b.score - a.score : a.score - b.score));
  const ranks = new Map<string, number>();
  let rank = 0;
  let prev: number | null = null;
  sorted.forEach((t, i) => {
    if (prev === null || t.score !== prev) rank = i + 1;
    prev = t.score;
    ranks.set(t.id, rank);
  });
  return ranks;
}

/**
 * Places only mean something once scores differ. Before anyone scores (or while
 * everyone is level) every team would be "1st", so screens show no places.
 */
export function placesMeaningful(teams: { score: number }[]): boolean {
  return teams.some((t) => t.score !== teams[0]?.score);
}

export function computeResult<T extends Rankable>(teams: T[], winRule: "highest" | "lowest"): GameResult {
  const ranks = rankTeams(teams, winRule);
  const top = teams.filter((t) => ranks.get(t.id) === 1).map((t) => t.id);
  return { kind: top.length === 1 ? "winner" : "draw", teamIds: top };
}

/** Final standings, first place first. Teams level on points keep their board order. */
export function standings<T extends { rank: number; position: number }>(teams: T[]): T[] {
  return [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position);
}

/**
 * How many teams of a result are on show. The host reveals a finished
 * scoreboard one team at a time, from last place up to the winner; anything
 * that is not being stepped through counts as fully revealed.
 */
export function revealedCount(game: { status: "live" | "finished"; revealed: number | null }, teamCount: number): number {
  if (game.status !== "finished" || game.revealed === null) return teamCount;
  return Math.max(0, Math.min(game.revealed, teamCount));
}

/**
 * A leader exists only when exactly one team holds rank 1 and at least one
 * score differs (so a fresh 0–0 game highlights nobody).
 */
export function leaderId<T extends Rankable>(teams: T[], winRule: "highest" | "lowest"): string | null {
  if (teams.length < 2) return null;
  const ranks = rankTeams(teams, winRule);
  const top = teams.filter((t) => ranks.get(t.id) === 1);
  return top.length === 1 ? top[0].id : null;
}

/** Elapsed milliseconds of a timer at the given server time. */
export function timerElapsed(t: TimerState, serverNow: number): number {
  const live = t.running && t.startedAt !== null ? Math.max(0, serverNow - t.startedAt) : 0;
  const total = t.elapsedMs + live;
  return t.mode === "countdown" ? Math.min(total, t.durationMs) : total;
}

/** What the timer should show: remaining time for a countdown, elapsed for a stopwatch. */
export function timerDisplayMs(t: TimerState, serverNow: number): number {
  const elapsed = timerElapsed(t, serverNow);
  return t.mode === "countdown" ? Math.max(0, t.durationMs - elapsed) : elapsed;
}

export function formatClock(ms: number, round: "ceil" | "floor" = "floor"): string {
  const totalSeconds = round === "ceil" ? Math.ceil(ms / 1000 - 1e-9) : Math.floor(ms / 1000 + 1e-9);
  const s = Math.max(0, totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}
