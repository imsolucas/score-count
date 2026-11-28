"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Crown, Maximize, Timer, Volume2, WifiOff } from "lucide-react";
import { ordinal } from "@/lib/client/api";
import { useDisplay, type Entrance } from "@/lib/client/useDisplay";
import { formatClock, leaderId, placesMeaningful, revealedCount, standings } from "@/lib/shared/ranking";
import type { Snapshot, TeamView, TimerState } from "@/lib/shared/types";
import { actionFor, Burst, ComicCrown, ComicGround, onTeam } from "@/components/comic";
import { Confetti } from "@/components/Confetti";
import { SlotNumber } from "@/components/SlotNumber";
import { useTimerMs } from "@/components/TimerClock";
import { onSoundState, playBackToBoard, playEntrance, playLeaderboardReveal, playNewLeader, playOvertake, playPlaceReveal, playScoreDown, playScoreUp, playWinner, rollMs, soundReady, unlockSound } from "@/lib/client/sound";

type Chip = { key: number; teamId: string; delta: number };

/** Teams at or above this count are shown in ranked order instead of fixed positions. */
const RANKED_FROM = 13;

/**
 * Picks the column count that gives the largest readable score for this many
 * teams on this screen shape, instead of forcing one grid on every game.
 */
export function chooseGrid(n: number, width: number, height: number, digits: number): { cols: number; rows: number } {
  let best = { cols: 1, rows: n, quality: -1 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cellW = width / cols;
    const cellH = height / rows;
    const font = Math.min(cellH * 0.5, (cellW * 1.6) / Math.max(digits, 2));
    const empty = cols * rows - n;
    // Slightly prefer complete rows and cards that are not extreme slivers.
    const shape = cellW / cellH;
    // Tall, narrow cards squeeze the team name, so prefer wider cards unless they cost a lot of score size.
    const quality = font * (1 - (0.12 * empty) / n) * (shape > 4 || shape < 0.3 ? 0.8 : shape < 0.75 ? 0.85 : 1);
    if (quality > best.quality) best = { cols, rows, quality };
  }
  return { cols: best.cols, rows: best.rows };
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

type Tier = "hero" | "standard" | "compact" | "dense";
/** How much decoration a board can afford: fewer teams, bigger cards, more of the comic dressing. */
const tierFor = (n: number): Tier => (n <= 4 ? "hero" : n <= 10 ? "standard" : n <= 20 ? "compact" : "dense");
const GAP: Record<Tier, string> = { hero: "2.8vmin", standard: "2.2vmin", compact: "1.4vmin", dense: "1vmin" };

/** Name size from its length, so long names shrink before they wrap or truncate. */
function nameSize(len: number, tier: Tier, hasLogo: boolean): string {
  const n = Math.max(len, 4);
  // Small boards shrink a long name only so far, then truncate it: a name too small to read helps nobody.
  if (tier === "dense") return `max(6.5cqw, min(15cqh, ${Math.min(9, 150 / n).toFixed(2)}cqw))`;
  if (tier === "compact") return `max(4.5cqw, min(11.5cqh, ${Math.min(9, 290 / n).toFixed(2)}cqw))`;
  // One line while it still fits at a readable size; past that, two smaller lines.
  const room = hasLogo ? 0.78 : 1;
  // The comic face is wide once outlined, so allow roughly 0.65em per character.
  return n <= 24 ? `min(15cqh, ${((150 * room) / n).toFixed(2)}cqw)` : `min(9.5cqh, ${((290 * room) / n).toFixed(2)}cqw)`;
}

function Signed({ value }: { value: number }) {
  return (
    <>
      <span className="sc-sign">{value > 0 ? "+" : "−"}</span>
      {Math.abs(value)}
    </>
  );
}

function TeamTile({
  team,
  digits,
  tier,
  tilt,
  isLeader,
  showRank,
  animate,
  chips,
  quickValues,
  winRule,
  tookLeadAt,
  justTookLead,
  rankChanged,
}: {
  team: TeamView;
  digits: number;
  tier: Tier;
  tilt: number;
  isLeader: boolean;
  showRank: boolean;
  animate: boolean;
  chips: Chip[];
  quickValues: number[];
  winRule: "highest" | "lowest";
  /** The update in which this team became the leader, so that one burst says so. */
  tookLeadAt: number;
  /** True only in the update where the lead changed hands, so the crown drops once, not on every redraw. */
  justTookLead: boolean;
  /** True only in the update where this team's rank moved, so its chip pops once. */
  rankChanged: boolean;
}) {
  const on = onTeam(team.color);
  const inline = tier === "compact" || tier === "dense";
  const rank =
    showRank || isLeader ? (
      <span key={isLeader ? "lead" : team.rank} className={`sc-rank ${isLeader ? "is-leading" : ""} ${animate && rankChanged ? "sc-pop" : ""}`}>
        {isLeader && <Crown fill="currentColor" style={{ width: "1em", height: "1em", marginTop: "-0.12em" }} />}
        {isLeader ? (inline ? "1st" : "Leading!") : ordinal(team.rank)}
      </span>
    ) : null;

  return (
    <div
      data-testid="display-team"
      data-team={team.name}
      data-leader={isLeader ? "true" : undefined}
      data-tier={tier}
      data-dark={on.dark ? "" : undefined}
      className="sc-tile"
      style={{ "--team": team.color, "--on-team": on.color, "--tilt": `${tilt}deg` } as CSSProperties}
    >
      {/* Leader: a spinning sunburst panel behind the card. Shape and motion, never colour alone. */}
      {isLeader && <span aria-hidden className={`sc-halo ${justTookLead ? "is-new" : ""}`} />}
      <div className="sc-card">
        <div className="sc-name-row">
          {inline && rank}
          {team.logoV && !inline && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/logo/${team.id}?v=${team.logoV}`} alt="" className="sc-logo" />
          )}
          <h2
            className="sc-name"
            style={{
              fontSize: nameSize(team.name.length, tier, !!team.logoV),
              // Names sized for one line stay on one line and end in "…" rather than lose half a second line.
              WebkitLineClamp: inline || team.name.length > 24 ? undefined : 1,
            }}
          >
            {team.name}
          </h2>
        </div>

        {/* The score is always ink on a paper plate, whatever colour the team picked. */}
        <div className="sc-plate">
          <span aria-hidden className="sc-plate-burst" />
          <SlotNumber
            value={team.score}
            animate={animate}
            className="relative font-score"
            // One size for every card on the board, as large as the widest score allows.
            style={{ fontSize: `min(${inline ? 78 : 62}cqh, ${Math.round(141 / Math.max(digits, 2))}cqw)` }}
          />
        </div>

        {!inline && <div className="sc-foot">{rank}</div>}
      </div>
      {isLeader && <ComicCrown className={`sc-crown ${justTookLead ? "is-new" : ""}`} />}

      {/* The moment: an action word and the change, hung on a corner so it never covers a digit. */}
      <AnimatePresence>
        {chips.map((c) => {
          const rev = Math.floor(c.key / 1000);
          const act = isLeader && tookLeadAt === rev && c.delta !== 0 ? { kind: "boom" as const, word: "New leader!" } : actionFor(c.delta, quickValues, winRule, rev);
          const soft = act.kind === "oops";
          return (
            <motion.span
              key={c.key}
              className={`sc-moment ${soft ? "is-oops" : ""}`}
              // Without motion the burst still appears, as a plain fade in place.
              initial={!animate ? { opacity: 0 } : soft ? { opacity: 0, y: "-14%", scale: 0.9 } : { opacity: 0, scale: 0.2, rotate: -24 }}
              animate={{ opacity: 1, y: "0%", scale: 1, rotate: 0 }}
              exit={{ opacity: 0 }}
              transition={!animate ? { duration: 0.15 } : soft ? { duration: 0.32, ease: "easeOut" } : { type: "spring", stiffness: 520, damping: 17 }}
            >
              <Burst kind={act.kind}>
                <span className="sc-burst-word" style={act.word.length > 8 ? { fontSize: "0.7em" } : undefined}>
                  {act.word}
                </span>
                {/* Green when the change helps the team, red when it costs them: in lowest-wins games that flips with the sign. */}
                <span className={`sc-burst-delta ${(winRule === "lowest" ? c.delta > 0 : c.delta < 0) ? "is-neg" : ""}`}>
                  <Signed value={c.delta} />
                </span>
              </Burst>
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/** Milliseconds into each effect at which the team hits the ground, for those that do. */
const IMPACT_MS: Partial<Record<Entrance["effect"], number>> = { "hero-landing": 495, smash: 884, punch: 495 };
const ENTRANCE_MS: Record<Entrance["effect"], number> = {
  "hero-landing": 900,
  "fly-in": 1150,
  smash: 1300,
  rocket: 1000,
  teleport: 850,
  tornado: 1150,
  dash: 750,
  punch: 900,
};

/** The one ink block on the display. It turns red for the last ten seconds of a countdown. */
function DisplayTimer({ timer, clockOffset }: { timer: TimerState; clockOffset: number }) {
  const ms = useTimerMs(timer, clockOffset);
  // Red for the last ten seconds of a countdown; it only throbs while the clock is actually running.
  const urgent = timer.mode === "countdown" && ms <= 10_000;
  const throb = urgent && timer.running && ms > 0;
  return (
    <span className={`sc-timer ${urgent ? "is-urgent" : ""} ${throb ? "is-throbbing" : ""}`} role="timer">
      <Timer strokeWidth={2.6} style={{ width: "0.62em", height: "0.62em" }} />
      <span>{formatClock(ms, timer.mode === "countdown" ? "ceil" : "floor")}</span>
    </span>
  );
}

function Header({ snap, clockOffset, label }: { snap: Snapshot; clockOffset: number; label?: string }) {
  const { game } = snap;
  return (
    <header className="relative z-10 flex shrink-0 items-center justify-between" style={{ height: "9vh", gap: "3vw", padding: "0 0.6vw" }}>
      <h1 className="sc-title">{game.name}</h1>
      <div className="flex shrink-0 items-center" style={{ gap: "2.4vw" }}>
        {label && <span className="sc-bubble">{label}</span>}
        {game.settings.showTimer && game.timer && <DisplayTimer timer={game.timer} clockOffset={clockOffset} />}
      </div>
    </header>
  );
}

/** Everyone from first to last, as a ranked list. */
/**
 * When each leaderboard row lands during the reveal, by place (index 0 is first):
 * last place first, building up to first place after a short pause.
 */
export function leaderboardRevealMs(n: number): number[] {
  const step = n <= 6 ? 420 : n <= 12 ? 240 : 110;
  return Array.from({ length: n }, (_, i) => (n - 1 - i) * step + (i === 0 ? 450 : 0) + 250);
}

function Leaderboard({ snap, animate, rev, clockOffset }: { snap: Snapshot; animate: boolean; rev: number; clockOffset: number }) {
  const { game, teams } = snap;
  const ranked = [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position);
  // The reveal plays only when the view is switched to live, not on a reload.
  const [revealing] = useState(animate);
  const landAt = leaderboardRevealMs(ranked.length);
  // Teams that moved up a place in this update get a brief pulse.
  const order = ranked.map((t) => t.id).join(",");
  const [climb, setClimb] = useState({ order, rev, ids: new Set<string>() });
  if (climb.order !== order) {
    const before = climb.order.split(",");
    const ids = new Set(ranked.filter((t, i) => before.indexOf(t.id) > i).map((t) => t.id));
    setClimb({ order, rev, ids });
  }
  const cols = ranked.length > 8 ? 2 : 1;
  const rows = Math.ceil(ranked.length / cols);
  const scores = ranked.map((t) => t.score);
  const lo = Math.min(...scores, 0);
  const span = Math.max(...scores, 0) - lo || 1;
  const leader = game.settings.showLeader ? leaderId(teams, game.settings.winRule) : null;
  const tight = rows > 10;

  return (
    <div className="flex h-full flex-col" style={{ padding: "2.4vmin", gap: "2vmin" }} data-testid="display-leaderboard">
      <Header snap={snap} clockOffset={clockOffset} label="Leaderboard" />
      <ol
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          gridAutoFlow: "column",
          gap: tight ? "0.9vmin 2.4vmin" : "1.5vmin 2.8vmin",
          paddingRight: "1vmin",
          paddingBottom: "1vmin",
        }}
      >
        {ranked.map((t, i) => {
          const on = onTeam(t.color);
          const lead = leader === t.id;
          return (
            <motion.li
              key={t.id}
              layout={animate}
              // Rows slam in from the side, last place first, first place last and biggest.
              initial={revealing ? { opacity: 0, x: i === 0 ? 0 : "40vw", scale: i === 0 ? 1.6 : 1, rotate: i === 0 ? -4 : 2 } : false}
              animate={{ opacity: 1, x: 0, scale: 1, rotate: 0 }}
              transition={{
                layout: { type: "spring", stiffness: 260, damping: 30 },
                default: { delay: revealing ? landAt[i] / 1000 : 0, type: "spring", stiffness: i === 0 ? 300 : 420, damping: i === 0 ? 12 : 22 },
              }}
              data-testid="leaderboard-row"
              data-climbed={animate && climb.ids.has(t.id) ? "" : undefined}
              data-team={t.name}
              data-leader={lead ? "true" : undefined}
              data-dark={on.dark ? "" : undefined}
              className={`sc-row ${tight ? "is-tight" : ""} ${animate && climb.ids.has(t.id) && climb.rev === rev ? "sc-climb" : ""}`}
              style={{ "--team": t.color, "--on-team": on.color } as CSSProperties}
            >
              {/* How far each team has come, as a strip along the bottom edge. */}
              <span aria-hidden className="sc-row-bar" style={{ "--p": Math.max(0.015, (t.score - lo) / span) } as CSSProperties} />
              <span className="sc-row-rank">{placesMeaningful(teams) ? t.rank : "–"}</span>
              {t.logoV && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/logo/${t.id}?v=${t.logoV}`} alt="" className="sc-row-logo" />
              )}
              <span className="sc-row-name">{t.name}</span>
              {lead && <ComicCrown className="sc-row-crown" />}
              <SlotNumber value={t.score} animate={animate} className="relative shrink-0 font-score" style={{ fontSize: "min(74cqh, 9cqw)", padding: "0 3cqw 0 2cqw" }} />
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

function Board({
  snap,
  animate,
  chips,
  rev,
  clockOffset,
  entrances,
  entranceKey,
}: {
  snap: Snapshot;
  animate: boolean;
  chips: Chip[];
  rev: number;
  clockOffset: number;
  entrances: Entrance[];
  entranceKey: number;
}) {
  const { game, teams } = snap;
  const [ref, size] = useSize<HTMLDivElement>();
  const tier = tierFor(teams.length);
  const ordered =
    teams.length >= RANKED_FROM ? [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position) : teams;
  const digits = Math.max(...teams.map((t) => String(Math.abs(t.score)).length + (t.score < 0 ? 1 : 0)), 1);
  // Plan the grid for at least three digits, so it does not reshuffle while early scores grow from 0 to 100.
  const { cols, rows } =
    size.width > 0 ? chooseGrid(teams.length, size.width, size.height, Math.max(digits, 3)) : { cols: teams.length, rows: 1 };
  const leader = game.settings.showLeader ? leaderId(teams, game.settings.winRule) : null;
  // Remember the update in which the lead changed hands (adjusting state during render).
  const [lead, setLead] = useState({ id: leader, rev: -1 });
  if (lead.id !== leader) setLead({ id: leader, rev });
  // Same for ranks: which teams moved, and in which update.
  const rankKey = teams.map((t) => `${t.id}:${t.rank}`).join(",");
  const [moved, setMoved] = useState({ key: rankKey, ranks: new Map(teams.map((t) => [t.id, t.rank])), ids: new Set<string>(), rev: -1 });
  if (moved.key !== rankKey) {
    setMoved({
      key: rankKey,
      ranks: new Map(teams.map((t) => [t.id, t.rank])),
      ids: new Set(teams.filter((t) => moved.ranks.has(t.id) && moved.ranks.get(t.id) !== t.rank).map((t) => t.id)),
      rev,
    });
  }
  const gap = GAP[tier];
  const entering = new Map(entrances.map((e) => [e.teamId, e]));
  // One jolt of the whole board for each heavy landing.
  const quakes = entrances
    .filter((e) => e.effect === "smash" || e.effect === "hero-landing")
    .map((e) => `fx-quake ${e.effect === "smash" ? 420 : 300}ms ease-out ${e.delayMs + IMPACT_MS[e.effect]!}ms`)
    .join(", ");

  return (
    <div className="flex h-full flex-col" style={{ padding: "2.4vmin", gap: "2.4vmin" }}>
      <Header snap={snap} clockOffset={clockOffset} />

      {/* The measured element stays put; only the inner wrapper is restarted for a quake. */}
      <div ref={ref} className="min-h-0 flex-1" style={{ padding: "0 1.2vmin 1.4vmin 0.4vmin" }}>
        <div
          key={quakes ? `q${entranceKey}` : "still"}
          className="flex h-full flex-wrap content-center justify-center"
          style={{ gap, animation: quakes || undefined }}
        >
          {ordered.map((t, i) => {
            const ent = entering.get(t.id);
            const impact = ent ? IMPACT_MS[ent.effect] : undefined;
            return (
              // Three transforms, three owners: Motion moves the seat, the entrance moves .enter, the card owns its tilt.
              <motion.div
                key={t.id}
                layout={animate}
                transition={{ type: "spring", stiffness: 260, damping: 30 }}
                className="relative"
                style={{
                  // One pixel of slack: Firefox can round the cards and gaps to a hair wider
                  // than the row, which wraps every card onto its own line and off the screen.
                  width: `calc((100% - ${cols - 1} * ${gap}) / ${cols} - 1px)`,
                  height: `calc((100% - ${rows - 1} * ${gap}) / ${rows} - 1px)`,
                  zIndex: ent ? 2 : leader === t.id ? 1 : undefined,
                }}
              >
                <div
                  // A new key restarts the effect when the operator replays the entrances.
                  key={ent ? `enter-${entranceKey}` : "still"}
                  className={ent ? `enter enter-${ent.effect}` : "h-full"}
                  style={ent ? { animationDelay: `${ent.delayMs}ms` } : undefined}
                  data-entering={ent?.effect}
                >
                  <TeamTile
                    team={t}
                    digits={digits}
                    tier={tier}
                    tilt={tier === "hero" || tier === "standard" ? (i % 2 ? 0.75 : -0.75) : 0}
                    isLeader={leader === t.id}
                    showRank={game.settings.showRanks && placesMeaningful(teams)}
                    animate={animate}
                    chips={chips.filter((c) => c.teamId === t.id)}
                    quickValues={game.settings.quickValues}
                    winRule={game.settings.winRule}
                    tookLeadAt={lead.id === t.id ? lead.rev : -1}
                    justTookLead={lead.id === t.id && lead.rev === rev}
                    rankChanged={moved.rev === rev && moved.ids.has(t.id)}
                  />
                </div>
                {ent && impact !== undefined && (
                  <span key={`ring-${entranceKey}`} aria-hidden className="fx-ring" style={{ color: "var(--color-ink)", animationDelay: `${ent.delayMs + impact}ms` }} />
                )}
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * The final result while the host is still stepping through it: every place has
 * a slot, and the slots fill from last place upward, one per press of Next.
 * First place never lands here; revealing it is the winner screen.
 */
function Countdown({ snap, animate, revealed, clockOffset }: { snap: Snapshot; animate: boolean; revealed: number; clockOffset: number }) {
  const { teams } = snap;
  const ranked = standings(teams);
  const hidden = ranked.length - revealed;
  const cols = ranked.length > 8 ? 2 : 1;
  const rows = Math.ceil(ranked.length / cols);
  const scores = ranked.map((t) => t.score);
  const lo = Math.min(...scores, 0);
  const span = Math.max(...scores, 0) - lo || 1;
  const tight = rows > 10;
  const places = placesMeaningful(teams);

  return (
    <div className="flex h-full flex-col" style={{ padding: "2.4vmin", gap: "2vmin" }} data-testid="display-countdown" data-revealed={revealed}>
      <Header snap={snap} clockOffset={clockOffset} label={revealed === 0 ? "The results are in…" : "Final result"} />
      <ol
        className="grid min-h-0 flex-1"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
          gridAutoFlow: "column",
          gap: tight ? "0.9vmin 2.4vmin" : "1.5vmin 2.8vmin",
          paddingRight: "1vmin",
          paddingBottom: "1vmin",
        }}
      >
        {ranked.map((t, i) => {
          if (i < hidden) {
            return (
              <li key={`slot-${i}`} aria-label="Not revealed yet" data-testid="countdown-hidden" className={`sc-row is-hidden ${tight ? "is-tight" : ""}`}>
                <span className="sc-row-rank">?</span>
                <span className="sc-row-name">? ? ?</span>
              </li>
            );
          }
          const on = onTeam(t.color);
          return (
            <motion.li
              key={t.id}
              // The newly revealed team slams into its slot; a reload shows it already there.
              initial={animate ? { opacity: 0, x: "40vw", scale: 1.15, rotate: 2 } : false}
              animate={{ opacity: 1, x: 0, scale: 1, rotate: 0 }}
              transition={{ delay: animate ? 0.25 : 0, type: "spring", stiffness: 420, damping: 22 }}
              data-testid="countdown-row"
              data-team={t.name}
              data-dark={on.dark ? "" : undefined}
              className={`sc-row ${tight ? "is-tight" : ""}`}
              style={{ "--team": t.color, "--on-team": on.color } as CSSProperties}
            >
              <span aria-hidden className="sc-row-bar" style={{ "--p": Math.max(0.015, (t.score - lo) / span) } as CSSProperties} />
              <span className="sc-row-rank">{places ? t.rank : "–"}</span>
              {t.logoV && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/logo/${t.id}?v=${t.logoV}`} alt="" className="sc-row-logo" />
              )}
              <span className="sc-row-name">{t.name}</span>
              <span className="relative shrink-0 font-score" style={{ fontSize: "min(74cqh, 9cqw)", padding: "0 3cqw 0 2cqw" }}>
                {String(t.score).replace("-", "−")}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

/** When the winner appears, in step with the drum roll and cymbal of the winner sound. */
const REVEAL_HIT_MS = 1250;

function Results({ snap, celebrate }: { snap: Snapshot; celebrate: boolean }) {
  const { game, teams } = snap;
  // While the drum roll plays the winner stays hidden behind a teaser.
  const [rolling, setRolling] = useState(celebrate);
  useEffect(() => {
    if (!celebrate) return;
    const t = setTimeout(() => setRolling(false), REVEAL_HIT_MS);
    return () => clearTimeout(t);
  }, [celebrate]);
  const winners = teams.filter((t) => game.result?.teamIds.includes(t.id));
  const draw = game.result?.kind === "draw";
  const ranked = [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position);
  const restAll = ranked.filter((t) => !winners.includes(t));
  const rest = restAll.slice(0, 8);
  const k = winners.length;
  // Above eight winners (a game ended at 0–0, say) banners give way to a wrap of name pills that holds all 40.
  const many = k > 8;
  const bannerRows = k > 4 ? 2 : 1;
  const cols = Math.ceil(k / bannerRows);
  const longList = rest.length > 4;
  const cap = (k === 1 ? 19 : k === 2 ? 12 : bannerRows === 1 ? 9 : 6) * (longList ? 0.8 : 1);
  const widthVw = k === 1 ? 78 : 84 / cols - 7;

  return (
    <div data-testid="display-results" className={`sc-win ${longList ? "has-long-list" : ""}`}>
      <ComicGround win />
      {celebrate && !rolling && <Confetti colors={[...winners.map((t) => t.color), "#ffffff", "#e3262b", "#2fb4ff"]} />}
      <AnimatePresence>
        {rolling && (
          <motion.p
            key="tease"
            className="sc-win-tease"
            data-testid="winner-tease"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 2.2, transition: { duration: 0.18 } }}
            transition={{ duration: 0.35, ease: [0.3, 1.4, 0.5, 1] }}
          >
            {draw ? "And it’s…" : "And the winner is…"}
          </motion.p>
        )}
      </AnimatePresence>
      <motion.div
        initial={celebrate ? { opacity: 0, scale: 0.3, rotate: -10 } : false}
        animate={rolling ? { opacity: 0, scale: 0.3, rotate: -10 } : { opacity: 1, scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 320, damping: 14, mass: 0.9 }}
        className="sc-win-body"
      >
        <Burst kind="boom" className={`sc-win-burst ${draw ? "is-draw" : ""} ${many || bannerRows > 1 ? "is-small" : ""}`}>
          <span className="sc-burst-word">{draw ? "It’s a draw!" : "Winner!"}</span>
        </Burst>

        {many ? (
          <>
            <p className="sc-tie-count">{k} teams share first place</p>
            <ul className={`sc-tie ${k > 20 ? "is-small" : ""}`}>
              {winners.map((t) => (
                <li key={t.id}>
                  <span className="sc-dot" style={{ background: t.color }} />
                  <span className="truncate">{t.name}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div className={`sc-banners ${bannerRows > 1 ? "is-two-rows" : ""}`}>
            {winners.map((t, i) => {
              const on = onTeam(t.color);
              return (
                <div
                  key={t.id}
                  className="sc-banner"
                  data-dark={on.dark ? "" : undefined}
                  style={
                    {
                      "--team": t.color,
                      "--on-team": on.color,
                      "--tilt": `${k === 1 ? -1.5 : i % 2 ? 1.2 : -1.2}deg`,
                      width: k === 1 ? undefined : `${84 / cols - 2}vw`,
                      fontSize: `min(${cap}vh, ${((widthVw * 2.1) / Math.max(6, t.name.length)).toFixed(2)}vw)`,
                    } as CSSProperties
                  }
                >
                  {t.logoV && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/logo/${t.id}?v=${t.logoV}`} alt="" className="sc-banner-logo" />
                  )}
                  <ComicCrown className="sc-banner-crown" />
                  <h1 className="sc-banner-name">{t.name}</h1>
                </div>
              );
            })}
          </div>
        )}

        <p className={`sc-win-score ${many || bannerRows > 1 ? "is-small" : ""}`}>
          <span className="font-score">{String(winners[0]?.score ?? 0).replace("-", "−")}</span>
          <small>points{draw ? " each" : ""}</small>
        </p>
      </motion.div>

      {rest.length > 0 && !many && (
        <motion.ol
          initial={celebrate ? { opacity: 0, y: 30 } : false}
          animate={rolling ? { opacity: 0, y: 30 } : { opacity: 1, y: 0 }}
          transition={{ delay: celebrate && !rolling ? 0.7 : 0, duration: 0.4 }}
          className="sc-podium"
        >
          {rest.map((t, i) => (
            <motion.li
              key={t.id}
              initial={celebrate ? { opacity: 0, y: "4vh", scale: 0.8 } : false}
              animate={rolling ? { opacity: 0, y: "4vh", scale: 0.8 } : { opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: celebrate && !rolling ? 0.8 + i * 0.12 : 0, type: "spring", stiffness: 380, damping: 18 }}
            >
              <span className="sc-podium-rank">{ordinal(t.rank)}</span>
              <span className="sc-dot" style={{ background: t.color }} />
              <span className="max-w-[22vw] truncate">{t.name}</span>
              <span className="sc-podium-score">{String(t.score).replace("-", "−")}</span>
            </motion.li>
          ))}
          {restAll.length > rest.length && <li style={{ paddingLeft: "2vh" }}>+{restAll.length - rest.length} more</li>}
        </motion.ol>
      )}
      <p className="sc-win-foot">{game.name} · Final result</p>
    </div>
  );
}

function Centered({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center text-center" style={{ gap: "3.5vh", padding: "4vmin" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" style={{ width: "22vh", height: "22vh" }} />
      <h1 className="sc-title" style={{ fontSize: "9vh", maxWidth: "90vw", whiteSpace: "normal" }}>
        {title}
      </h1>
      <p className="sc-bubble" style={{ fontFamily: "var(--font-sans)", fontWeight: 900, fontSize: "3.2vh", color: "var(--color-ink)", textTransform: "none", maxWidth: "80vw" }}>
        {text}
      </p>
    </div>
  );
}

export function DisplayClient() {
  const { token } = useParams<{ token: string }>();
  const { payload, live, rev, changes, entrances, entranceRev, revealRev, connection, clockOffset } = useDisplay(token);
  const reducedMotion = useReducedMotion();
  const [expiredRev, setExpiredRev] = useState(0);
  const [hint, setHint] = useState(true);
  const [idle, setIdle] = useState(false);

  const game = payload?.state === "game" ? payload : null;
  const animations = !!game && game.game.settings.animations && !reducedMotion;
  const animate = animations && live;

  // Hang a burst beside each score that just changed live, briefly. It shows even
  // without animations (as a plain fade), so a still screen still says who scored.
  const chips: Chip[] =
    live && rev > expiredRev ? changes.map((c, i) => ({ key: rev * 1000 + i, teamId: c.teamId, delta: c.delta })) : [];
  useEffect(() => {
    const timer = setTimeout(() => setExpiredRev(rev), 1700);
    return () => clearTimeout(timer);
  }, [rev]);

  // Team entrances stay active until the last one has landed, then the tiles
  // go back to being ordinary, untransformed elements.
  const [landedRev, setLandedRev] = useState(0);
  const activeEntrances = animations && entranceRev > landedRev ? entrances : [];
  useEffect(() => {
    if (entranceRev === 0) return;
    const longest = Math.max(0, ...entrances.map((e) => e.delayMs + ENTRANCE_MS[e.effect]));
    const timer = setTimeout(() => setLandedRev(entranceRev), longest + 900);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- entrances only change together with entranceRev
  }, [entranceRev]);

  // Sound. Browsers only allow it after someone clicks or presses a key on the
  // page, so the screen offers a button until then.
  const soundOn = !!game && game.game.settings.sound;
  const [soundAllowed, setSoundAllowed] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const sync = (ready: boolean) => setSoundAllowed(ready);
    const off = onSoundState(sync);
    const unlock = () => void unlockSound().then(sync);
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const first = setTimeout(() => sync(soundReady()), 0);
    return () => {
      off();
      clearTimeout(first);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Play for live changes only: never on first load, a reload or catching up after a dropout.
  const heard = useRef<{ gameId: string | null; status: string | null; leader: string | null; view: string | null; order: string; revealed: number }>({
    gameId: null,
    status: null,
    leader: null,
    view: null,
    order: "",
    revealed: 0,
  });
  useEffect(() => {
    if (!game) return;
    const before = heard.current;
    const leaderNow = game.game.settings.showLeader ? leaderId(game.teams, game.game.settings.winRule) : null;
    const orderNow = [...game.teams].sort((a, b) => a.rank - b.rank || a.position - b.position).map((t) => t.id).join(",");
    const revealedNow = revealedCount(game.game, game.teams.length);
    heard.current = { gameId: game.game.id, status: game.game.status, leader: leaderNow, view: game.game.displayView, order: orderNow, revealed: revealedNow };
    if (!soundOn || !live || before.gameId !== game.game.id) return;
    const mark = (what: string) => {
      if (mainRef.current) mainRef.current.dataset.sound = `${what}#${rev}`;
    };
    if (game.game.status === "finished") {
      // Each place the host reveals lands with a thump; the last one is the winner reveal, with its own sound.
      if (before.status === "finished" && revealedNow > before.revealed && revealedNow < game.teams.length) {
        playPlaceReveal((revealedNow - 1) / Math.max(1, game.teams.length - 2));
        mark(`place:${revealedNow}`);
      }
      return;
    }
    const view = game.game.displayView;
    if (before.view && before.view !== view) {
      if (view === "leaderboard") {
        playLeaderboardReveal(leaderboardRevealMs(game.teams.length));
        mark("leaderboard");
      } else {
        playBackToBoard();
        mark("board");
      }
      return;
    }
    if (changes.length === 0) return;
    // Several teams can change in one update; one sound for the biggest change keeps it clean.
    const biggest = changes.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a));
    const team = game.teams.find((t) => t.id === biggest.teamId);
    const digits = team ? String(Math.abs(team.score)).length : 1;
    if (biggest.delta > 0) {
      playScoreUp(biggest.delta, rollMs(biggest.delta, digits));
      mark(`up:${biggest.delta}`);
    } else {
      playScoreDown(biggest.delta);
      mark(`down:${biggest.delta}`);
    }
    // On the leaderboard a team moving up a place gets a whoosh as its row climbs.
    const beforeOrder = before.order.split(",");
    const climbed = view === "leaderboard" && orderNow.split(",").some((id, i) => beforeOrder.indexOf(id) > i);
    if (climbed) {
      playOvertake(rollMs(biggest.delta, digits) + 150);
      mark(`overtake:${biggest.delta}`);
    }
    if (leaderNow && leaderNow !== before.leader) {
      playNewLeader(rollMs(biggest.delta, digits) + 550);
      mark(`leader:${biggest.delta}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per accepted update
  }, [rev]);

  // The winner reveal: the host just revealed the last team, or replayed the result.
  useEffect(() => {
    if (revealRev === 0 || !soundOn || !game) return;
    playWinner(game.game.result?.kind === "draw");
    if (mainRef.current) mainRef.current.dataset.sound = `winner#${revealRev}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reveal
  }, [revealRev]);

  // Each team's entrance has its own sound, timed to its animation. Entrances only
  // happen for live changes (a new scoreboard, a team added, or a replay).
  useEffect(() => {
    if (entranceRev === 0 || !soundOn || activeEntrances.length === 0) return;
    // Quieter when many teams arrive together, so the room is not flattened.
    const volume = activeEntrances.length > 6 ? 0.55 : activeEntrances.length > 3 ? 0.75 : 1;
    let played = 0;
    for (const e of activeEntrances) if (playEntrance(e.effect, e.delayMs, volume)) played++;
    if (played > 0 && mainRef.current) mainRef.current.dataset.sound = `entrance:${played}#${entranceRev}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per set of entrances
  }, [entranceRev]);

  // Keep the screen awake and hide the pointer while nobody touches it.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const acquire = async () => {
      try {
        const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
        if (document.visibilityState === "visible") lock = (await nav.wakeLock?.request("screen")) ?? null;
      } catch {
        /* not supported or not allowed: the display still works */
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);

    let idleTimer = setTimeout(() => setIdle(true), 3000);
    const wake = () => {
      setIdle(false);
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => setIdle(true), 3000);
    };
    window.addEventListener("pointermove", wake);
    const hintTimer = setTimeout(() => setHint(false), 10_000);

    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "f") void toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("visibilitychange", acquire);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", onKey);
      clearTimeout(idleTimer);
      clearTimeout(hintTimer);
      void lock?.release().catch(() => {});
    };
  }, []);

  let body;
  if (connection === "invalid") {
    body = <Centered title="This display link is no longer valid" text="Ask the organiser for the current link from the Score Count home page." />;
  } else if (!payload) {
    body = <Centered title="Score Count" text={connection === "lost" ? "Trying to connect…" : "Connecting…"} />;
  } else if (!game) {
    body = <Centered title="Score Count" text="Waiting for the next game to start" />;
  } else if (game.game.status === "finished" && revealedCount(game.game, game.teams.length) < game.teams.length) {
    body = <Countdown snap={game} animate={animate} revealed={revealedCount(game.game, game.teams.length)} clockOffset={clockOffset} />;
  } else if (game.game.status === "finished") {
    body = <Results key={`result-${revealRev}`} snap={game} celebrate={animations && revealRev > 0} />;
  } else {
    body =
      game.game.displayView === "leaderboard" ? (
        <Leaderboard snap={game} animate={animate} rev={rev} clockOffset={clockOffset} />
      ) : (
        <Board snap={game} animate={animate} chips={chips} rev={rev} clockOffset={clockOffset} entrances={activeEntrances} entranceKey={entranceRev} />
      );
  }

  return (
    <main
      ref={mainRef}
      className={`sc-display fixed inset-0 select-none overflow-hidden ${idle ? "cursor-none" : ""}`}
      data-testid="display"
      data-connection={connection}
      // The game's own animations switch stops the looping CSS effects too, not only the travel.
      data-anim={!game || animations ? "on" : "off"}
      onDoubleClick={() => void toggleFullscreen()}
    >
      <ComicGround />
      <div className="relative h-full">{body}</div>

      {connection === "lost" && payload && (
        <div
          role="status"
          className="absolute z-20 flex items-center rounded-full bg-paper font-extrabold text-bad"
          style={{ top: "2vh", left: "50%", transform: "translateX(-50%)", padding: "0.8vh 2vh", gap: "1vh", fontSize: "2.2vh", border: "0.4vmin solid var(--color-ink)", boxShadow: "0.5vmin 0.5vmin 0 var(--color-ink)" }}
        >
          <WifiOff style={{ width: "2.4vh", height: "2.4vh" }} /> Connection lost · showing last scores · reconnecting
        </div>
      )}

      {soundOn && !soundAllowed && (
        <button
          type="button"
          data-testid="enable-sound"
          onClick={() => void unlockSound().then(setSoundAllowed)}
          className="absolute bottom-4 left-4 z-20 flex items-center gap-2 rounded-full border-[3px] border-ink bg-accent px-4 py-2 text-sm font-extrabold text-ink shadow-pop-sm"
        >
          <Volume2 size={16} /> Tap for sound
        </button>
      )}

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        className={`absolute bottom-4 right-4 z-20 flex items-center gap-2 rounded-full border-[3px] border-ink bg-paper px-4 py-2 text-sm font-extrabold text-ink shadow-pop-sm transition-opacity duration-500 ${hint || !idle ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <Maximize size={16} /> Fullscreen <kbd className="rounded border-2 border-ink bg-cloud px-1.5 text-xs">F</kbd>
      </button>
    </main>
  );
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    /* blocked by the browser: the page still works windowed */
  }
}
