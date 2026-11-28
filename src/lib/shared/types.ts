import { z } from "zod";

/** Limits shared by client forms and server validation. */
export const LIMITS = {
  maxTeams: 40,
  minTeams: 2,
  nameMax: 40,
  noteMax: 120,
  maxDelta: 1_000_000,
  logoMaxChars: 200_000, // ~150 KB data URL
} as const;

export const TEAM_COLORS = [
  "#ef4444", // red
  "#3b82f6", // blue
  "#22c55e", // green
  "#eab308", // yellow
  "#a855f7", // purple
  "#f97316", // orange
  "#06b6d4", // cyan
  "#ec4899", // pink
  "#84cc16", // lime
  "#14b8a6", // teal
  "#6366f1", // indigo
  "#f43f5e", // rose
] as const;

const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Colour must be a hex value like #3b82f6");
const nameSchema = z.string().trim().min(1, "Name is required").max(LIMITS.nameMax);
const logoSchema = z
  .string()
  .max(LIMITS.logoMaxChars, "Logo image is too large")
  .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Logo must be a PNG, JPEG or WebP image");
const deltaSchema = z
  .number()
  .int()
  .refine((n) => n !== 0 && Math.abs(n) <= LIMITS.maxDelta, "Amount must be a non-zero whole number");

const settingFields = {
  winRule: z.enum(["highest", "lowest"]),
  allowNegative: z.boolean(),
  quickValues: z.array(deltaSchema).min(1).max(8),
  /** Ask for confirmation when a single deduction is at least this large. 0 disables. */
  confirmDeductionAt: z.number().int().min(0).max(LIMITS.maxDelta),
  showLeader: z.boolean(),
  showRanks: z.boolean(),
  animations: z.boolean(),
  showTimer: z.boolean(),
  /** Sound effects on the big screen. */
  sound: z.boolean(),
};

export const gameSettingsSchema = z.object({
  winRule: settingFields.winRule.default("highest"),
  allowNegative: settingFields.allowNegative.default(true),
  quickValues: settingFields.quickValues.default([1, 5, 10, -1, -5]),
  confirmDeductionAt: settingFields.confirmDeductionAt.default(50),
  showLeader: settingFields.showLeader.default(true),
  showRanks: settingFields.showRanks.default(true),
  animations: settingFields.animations.default(true),
  showTimer: settingFields.showTimer.default(false),
  sound: settingFields.sound.default(true),
});
/** A change to some settings. Built without defaults so absent keys stay untouched. */
export const settingsPatchSchema = z.object(settingFields).partial();

/** How a team arrives on the audience display. "random" picks one per team. */
export const ENTRANCES = [
  { id: "random", label: "Surprise me" },
  { id: "hero-landing", label: "Hero landing" },
  { id: "fly-in", label: "Fly down" },
  { id: "smash", label: "Giant smash" },
  { id: "rocket", label: "Rocket launch" },
  { id: "teleport", label: "Teleport" },
  { id: "tornado", label: "Tornado" },
  { id: "dash", label: "Speed dash" },
  { id: "punch", label: "Power punch" },
] as const;
export type EntranceId = (typeof ENTRANCES)[number]["id"];
const entranceSchema = z.enum(ENTRANCES.map((e) => e.id) as [EntranceId, ...EntranceId[]]);

/** Picks a concrete effect for a team, the same one on every screen. */
export function resolveEntrance(entrance: EntranceId, teamId: string): Exclude<EntranceId, "random"> {
  if (entrance !== "random") return entrance;
  let h = 0;
  for (let i = 0; i < teamId.length; i++) h = (h * 31 + teamId.charCodeAt(i)) >>> 0;
  return ENTRANCES[1 + (h % (ENTRANCES.length - 1))].id as Exclude<EntranceId, "random">;
}

export const DISPLAY_VIEWS = ["board", "leaderboard"] as const;
export type DisplayView = (typeof DISPLAY_VIEWS)[number];
export type GameSettings = z.infer<typeof gameSettingsSchema>;
export const DEFAULT_SETTINGS: GameSettings = gameSettingsSchema.parse({});

export const teamInputSchema = z.object({
  name: nameSchema,
  color: colorSchema,
  logo: logoSchema.nullable().optional(),
  entrance: entranceSchema.optional(),
});
export type TeamInput = z.infer<typeof teamInputSchema>;

export const createGameSchema = z.object({
  name: nameSchema,
  teams: z.array(teamInputSchema).min(LIMITS.minTeams).max(LIMITS.maxTeams),
  settings: gameSettingsSchema,
});
export type CreateGameInput = z.infer<typeof createGameSchema>;

export const defaultsSchema = z.object({
  teams: z.array(teamInputSchema.omit({ logo: true, entrance: true })).min(LIMITS.minTeams).max(LIMITS.maxTeams),
  settings: gameSettingsSchema,
});
export type Defaults = z.infer<typeof defaultsSchema>;
export const DEFAULT_DEFAULTS: Defaults = {
  teams: [
    { name: "Team 1", color: TEAM_COLORS[0] },
    { name: "Team 2", color: TEAM_COLORS[1] },
    { name: "Team 3", color: TEAM_COLORS[2] },
    { name: "Team 4", color: TEAM_COLORS[3] },
  ],
  settings: DEFAULT_SETTINGS,
};

const id = z.uuid();

export const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("adjust"), teamId: id, delta: deltaSchema, note: z.string().trim().max(LIMITS.noteMax).optional() }),
  z.object({ type: z.literal("undo") }),
  z.object({ type: z.literal("redo") }),
  z.object({ type: z.literal("resetScores") }),
  z.object({ type: z.literal("addTeam"), id: id.optional(), team: teamInputSchema }),
  z.object({
    type: z.literal("updateTeam"),
    teamId: id,
    name: nameSchema.optional(),
    color: colorSchema.optional(),
    logo: logoSchema.nullable().optional(),
    entrance: entranceSchema.optional(),
  }),
  z.object({ type: z.literal("removeTeam"), teamId: id }),
  z.object({ type: z.literal("reorderTeams"), teamIds: z.array(id).min(1).max(LIMITS.maxTeams) }),
  z.object({ type: z.literal("renameGame"), name: nameSchema }),
  z.object({ type: z.literal("updateSettings"), settings: settingsPatchSchema }),
  /** Switches the audience display between the team board and the ranked leaderboard. */
  z.object({ type: z.literal("setDisplayView"), view: z.enum(DISPLAY_VIEWS) }),
  /** Replays every team's entrance on the audience display. */
  z.object({ type: z.literal("playIntro") }),
  z.object({ type: z.literal("timerSet"), mode: z.enum(["countdown", "stopwatch"]), durationMs: z.number().int().min(0).max(24 * 3600_000) }),
  z.object({ type: z.literal("timerStart") }),
  z.object({ type: z.literal("timerPause") }),
  z.object({ type: z.literal("timerReset") }),
  z.object({ type: z.literal("endGame") }),
  /**
   * On a finished scoreboard: show the results up to this many teams, counted
   * from last place. It only ever moves forward, so a repeated click is harmless.
   */
  z.object({ type: z.literal("reveal"), count: z.number().int().min(1).max(LIMITS.maxTeams) }),
]);
export type Command = z.infer<typeof commandSchema>;

export const commandEnvelopeSchema = z.object({
  commandId: id,
  command: commandSchema,
});

/** What someone holding only the remote-control link may do: score, and fix a slip. */
export const REMOTE_COMMANDS: ReadonlySet<Command["type"]> = new Set(["adjust", "undo", "redo"]);
export const remoteEnvelopeSchema = commandEnvelopeSchema.extend({ gameId: id });

export type TimerState = {
  mode: "countdown" | "stopwatch";
  durationMs: number;
  running: boolean;
  /** Server epoch ms when the timer was last started (only meaningful while running). */
  startedAt: number | null;
  /** Time accumulated before the last start. */
  elapsedMs: number;
};

export type GameResult = { kind: "winner" | "draw"; teamIds: string[] };

export type TeamView = {
  id: string;
  name: string;
  color: string;
  /** Short version tag of the logo, or null. The image itself is served separately. */
  logoV: string | null;
  position: number;
  score: number;
  /** 1-based competition rank among active teams (ties share a rank). */
  rank: number;
  entrance: EntranceId;
};

export type EventView = {
  seq: number;
  teamId: string;
  kind: "adjust" | "undo" | "redo";
  delta: number;
  note: string | null;
  round: number;
  at: number;
  /** For adjust rows only: active, undone (can be redone) or discarded. */
  state?: "active" | "undone" | "discarded";
};

export type GameView = {
  id: string;
  name: string;
  status: "live" | "finished";
  version: number;
  eventSeq: number;
  currentRound: number;
  roundName: string | null;
  settings: GameSettings;
  timer: TimerState | null;
  result: GameResult | null;
  startedAt: number;
  endedAt: number | null;
  displayView: DisplayView;
  /** Goes up each time the operator replays the team entrances. */
  introSeq: number;
  /**
   * Finished scoreboards only: how many teams the host has revealed so far,
   * from last place up. Null when there is nothing to step through, so
   * everything shows. Read it through `revealedCount`.
   */
  revealed: number | null;
};

/** State sent to both the operator panel and the audience display. */
export type Snapshot = {
  game: GameView;
  teams: TeamView[];
  /** Most recent score events, oldest first. */
  recent: EventView[];
  serverNow: number;
};

export type OperatorSnapshot = Snapshot & {
  canUndo: boolean;
  canRedo: boolean;
  displays: number;
};

export type DisplayPayload =
  | { state: "idle"; serverNow: number }
  | ({ state: "game" } & Snapshot);

export type GameSummary = {
  id: string;
  name: string;
  status: "live" | "finished";
  startedAt: number;
  endedAt: number | null;
  rounds: number;
  result: GameResult | null;
  teams: { id: string; name: string; color: string; score: number; rank: number | null }[];
};

export type GameDetail = {
  game: GameView;
  teams: (TeamView & { removed: boolean; finalRank: number | null })[];
  rounds: { number: number; name: string | null; startedAt: number; endedAt: number | null; scores: Record<string, number> }[];
  events: EventView[];
};

export type ApiError = { error: string; code?: string };
