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

export const gameSettingsSchema = z.object({
  winRule: z.enum(["highest", "lowest"]).default("highest"),
  allowNegative: z.boolean().default(true),
  quickValues: z
    .array(deltaSchema)
    .min(1)
    .max(8)
    .default([1, 5, 10, -1, -5]),
  /** Ask for confirmation when a single deduction is at least this large. 0 disables. */
  confirmDeductionAt: z.number().int().min(0).max(LIMITS.maxDelta).default(50),
  showLeader: z.boolean().default(true),
  showRanks: z.boolean().default(true),
  animations: z.boolean().default(true),
  showTimer: z.boolean().default(false),
});
export type GameSettings = z.infer<typeof gameSettingsSchema>;
export const DEFAULT_SETTINGS: GameSettings = gameSettingsSchema.parse({});

export const teamInputSchema = z.object({
  name: nameSchema,
  color: colorSchema,
  logo: logoSchema.nullable().optional(),
});
export type TeamInput = z.infer<typeof teamInputSchema>;

export const createGameSchema = z.object({
  name: nameSchema,
  teams: z.array(teamInputSchema).min(LIMITS.minTeams).max(LIMITS.maxTeams),
  settings: gameSettingsSchema,
});
export type CreateGameInput = z.infer<typeof createGameSchema>;

export const defaultsSchema = z.object({
  teams: z.array(teamInputSchema.omit({ logo: true })).min(LIMITS.minTeams).max(LIMITS.maxTeams),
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
  z.object({ type: z.literal("nextRound"), name: z.string().trim().max(LIMITS.nameMax).optional() }),
  z.object({ type: z.literal("renameRound"), name: z.string().trim().max(LIMITS.nameMax) }),
  z.object({ type: z.literal("addTeam"), id: id.optional(), team: teamInputSchema }),
  z.object({
    type: z.literal("updateTeam"),
    teamId: id,
    name: nameSchema.optional(),
    color: colorSchema.optional(),
    logo: logoSchema.nullable().optional(),
  }),
  z.object({ type: z.literal("removeTeam"), teamId: id }),
  z.object({ type: z.literal("reorderTeams"), teamIds: z.array(id).min(1).max(LIMITS.maxTeams) }),
  z.object({ type: z.literal("renameGame"), name: nameSchema }),
  z.object({ type: z.literal("updateSettings"), settings: gameSettingsSchema.partial() }),
  z.object({ type: z.literal("timerSet"), mode: z.enum(["countdown", "stopwatch"]), durationMs: z.number().int().min(0).max(24 * 3600_000) }),
  z.object({ type: z.literal("timerStart") }),
  z.object({ type: z.literal("timerPause") }),
  z.object({ type: z.literal("timerReset") }),
  z.object({ type: z.literal("endGame") }),
]);
export type Command = z.infer<typeof commandSchema>;

export const commandEnvelopeSchema = z.object({
  commandId: id,
  command: commandSchema,
});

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
