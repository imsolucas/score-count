"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Crown, Maximize, Trophy, WifiOff } from "lucide-react";
import { ordinal, signed } from "@/lib/client/api";
import { useDisplay } from "@/lib/client/useDisplay";
import { leaderId } from "@/lib/shared/ranking";
import type { Snapshot, TeamView } from "@/lib/shared/types";
import { Confetti } from "@/components/Confetti";
import { SlotNumber } from "@/components/SlotNumber";
import { TimerClock } from "@/components/TimerClock";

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
    const quality = font * (1 - (0.12 * empty) / n) * (shape > 4 || shape < 0.3 ? 0.8 : 1);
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

function TeamTile({
  team,
  digits,
  isLeader,
  showRank,
  animate,
  chips,
}: {
  team: TeamView;
  digits: number;
  isLeader: boolean;
  showRank: boolean;
  animate: boolean;
  chips: Chip[];
}) {
  return (
    <div
      data-testid="display-team"
      data-team={team.name}
      data-leader={isLeader ? "true" : undefined}
      className="relative flex h-full w-full flex-col overflow-hidden transition-[box-shadow,border-color] duration-500"
      style={{
        containerType: "size",
        borderRadius: "1.6vmin",
        border: `0.35vmin solid ${isLeader ? team.color : "var(--color-line)"}`,
        background: `linear-gradient(180deg, color-mix(in srgb, ${team.color} ${isLeader ? 30 : 16}%, var(--color-panel)) 0%, var(--color-panel) 75%)`,
        boxShadow: isLeader ? `0 0 5vmin -1vmin ${team.color}` : "none",
      }}
    >
      <div style={{ height: "1.4cqh", minHeight: 4, background: team.color }} />
      <div className="flex min-h-0 flex-1 flex-col items-center" style={{ padding: "4cqh 4cqw" }}>
        <div className="flex w-full items-center justify-center" style={{ gap: "2cqw", minHeight: "16cqh" }}>
          {team.logoV && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/logo/${team.id}?v=${team.logoV}`}
              alt=""
              className="shrink-0 rounded-[18%] bg-white/5 object-contain"
              style={{ height: "min(14cqh, 16cqw)", width: "min(14cqh, 16cqw)" }}
            />
          )}
          <h2
            className="min-w-0 text-balance text-center font-semibold uppercase leading-[1.05] tracking-wide"
            style={{
              fontSize: "min(8.5cqh, 9.5cqw)",
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {team.name}
          </h2>
        </div>

        <div className="relative flex min-h-0 flex-1 items-center justify-center">
          <SlotNumber
            value={team.score}
            animate={animate}
            className="font-score font-bold"
            // Sized from the card itself so it is as large as the layout allows.
            style={{ fontSize: `min(52cqh, ${Math.round(165 / Math.max(digits, 2))}cqw)` }}
          />
        </div>

        <div
          className="flex items-center justify-center font-semibold uppercase tracking-widest"
          style={{ fontSize: "min(5.5cqh, 6cqw)", minHeight: "8cqh", gap: "1.5cqw", color: isLeader ? team.color : "var(--color-muted)" }}
        >
          {isLeader && <Crown style={{ width: "1.1em", height: "1.1em" }} />}
          {showRank ? (isLeader ? "Leading" : ordinal(team.rank)) : isLeader ? "Leading" : " "}
        </div>
      </div>
      {/* Change chip: pops up in the corner so it never covers the name or score. */}
      <AnimatePresence>
        {chips.map((c) => (
          <motion.span
            key={c.key}
            initial={{ opacity: 0, y: "60%", scale: 0.7 }}
            animate={{ opacity: 1, y: "0%", scale: 1 }}
            exit={{ opacity: 0, y: "-60%" }}
            transition={{ duration: 0.4, ease: "easeOut" }}
            className="absolute whitespace-nowrap font-score font-bold leading-none"
            style={{
              right: "3.5cqw",
              bottom: "3.5cqh",
              fontSize: "min(10cqh, 11cqw)",
              padding: "0.18em 0.45em",
              borderRadius: "0.35em",
              background: c.delta > 0 ? "var(--color-good)" : "var(--color-bad)",
              color: "#06110c",
            }}
          >
            {signed(c.delta)}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Board({ snap, animate, chips, clockOffset }: { snap: Snapshot; animate: boolean; chips: Chip[]; clockOffset: number }) {
  const { game, teams } = snap;
  const [ref, size] = useSize<HTMLDivElement>();
  const ordered =
    teams.length >= RANKED_FROM ? [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position) : teams;
  const digits = Math.max(...teams.map((t) => String(Math.abs(t.score)).length + (t.score < 0 ? 1 : 0)), 1);
  const { cols, rows } = size.width > 0 ? chooseGrid(teams.length, size.width, size.height, digits) : { cols: teams.length, rows: 1 };
  const leader = game.settings.showLeader ? leaderId(teams, game.settings.winRule) : null;
  const gap = "1.4vmin";

  return (
    <div className="flex h-full flex-col" style={{ padding: "2vmin", gap: "1.6vmin" }}>
      <header className="flex shrink-0 items-center justify-between" style={{ height: "7vh", gap: "3vw" }}>
        <h1 className="min-w-0 truncate font-semibold uppercase tracking-[0.12em]" style={{ fontSize: "3.6vh" }}>
          {game.name}
        </h1>
        <div className="flex shrink-0 items-center" style={{ gap: "3vw" }}>
          <span className="font-medium uppercase tracking-[0.16em] text-muted" style={{ fontSize: "2.6vh" }} data-testid="display-round">
            Round {game.currentRound}
            {game.roundName ? ` · ${game.roundName}` : ""}
          </span>
          {game.settings.showTimer && game.timer && (
            <span className="rounded-[1vh] border border-line bg-panel font-score font-bold" style={{ fontSize: "5vh", padding: "0 1.6vh", lineHeight: 1.25 }}>
              <TimerClock timer={game.timer} clockOffset={clockOffset} />
            </span>
          )}
        </div>
      </header>

      <div ref={ref} className="flex min-h-0 flex-1 flex-wrap content-center justify-center" style={{ gap }}>
        {ordered.map((t) => (
          <motion.div
            key={t.id}
            layout={animate}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
            style={{
              width: `calc((100% - ${cols - 1} * ${gap}) / ${cols})`,
              height: `calc((100% - ${rows - 1} * ${gap}) / ${rows})`,
            }}
          >
            <TeamTile
              team={t}
              digits={digits}
              isLeader={leader === t.id}
              showRank={game.settings.showRanks}
              animate={animate}
              chips={chips.filter((c) => c.teamId === t.id)}
            />
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Results({ snap, celebrate }: { snap: Snapshot; celebrate: boolean }) {
  const { game, teams } = snap;
  const winners = teams.filter((t) => game.result?.teamIds.includes(t.id));
  const draw = game.result?.kind === "draw";
  const ranked = [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position);
  const rest = ranked.filter((t) => !winners.includes(t)).slice(0, 8);
  const tint = winners[0]?.color ?? "#f6b73c";

  return (
    <div
      data-testid="display-results"
      className="relative flex h-full flex-col items-center justify-center overflow-hidden text-center"
      style={{ padding: "4vmin", background: `radial-gradient(ellipse at 50% 35%, color-mix(in srgb, ${tint} 28%, var(--color-bg)) 0%, var(--color-bg) 65%)` }}
    >
      {celebrate && <Confetti colors={[...winners.map((t) => t.color), "#ffffff", "#f6b73c"]} />}
      <motion.div
        initial={celebrate ? { opacity: 0, scale: 0.85 } : false}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        className="flex flex-col items-center"
      >
        <Trophy style={{ width: "9vh", height: "9vh", color: "var(--color-accent)" }} />
        <p className="font-semibold uppercase tracking-[0.4em] text-accent" style={{ fontSize: "4vh", marginTop: "2vh" }}>
          {draw ? "It’s a draw" : "Winner"}
        </p>
        <h1
          className="text-balance font-score font-bold uppercase leading-[0.95]"
          style={{ fontSize: `min(${draw ? 13 : 19}vh, ${Math.round((draw ? 120 : 150) / Math.max(8, winners.map((t) => t.name).join(" & ").length) * 10) / 10}vw)`, marginTop: "1vh" }}
        >
          {winners.map((t, i) => (
            <span key={t.id}>
              {i > 0 && <span className="text-muted"> &amp; </span>}
              <span style={{ color: t.color }}>{t.name}</span>
            </span>
          ))}
        </h1>
        <p className="font-score font-bold tabular-nums" style={{ fontSize: "11vh", lineHeight: 1.1 }}>
          {winners[0]?.score ?? 0}
          <span className="font-sans font-medium uppercase tracking-[0.2em] text-muted" style={{ fontSize: "2.6vh", marginLeft: "1.5vh" }}>
            points
          </span>
        </p>
      </motion.div>

      {rest.length > 0 && (
        <motion.ol
          initial={celebrate ? { opacity: 0, y: 30 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: celebrate ? 0.9 : 0, duration: 0.6 }}
          className="flex flex-wrap justify-center"
          style={{ marginTop: "5vh", gap: "1.4vh", maxWidth: "92vw" }}
        >
          {rest.map((t) => (
            <li key={t.id} className="flex items-center rounded-[1.2vh] border border-line bg-panel" style={{ padding: "1.2vh 2vh", gap: "1.4vh", fontSize: "3vh" }}>
              <span className="text-muted">{ordinal(t.rank)}</span>
              <span className="rounded-full" style={{ width: "1.6vh", height: "1.6vh", background: t.color }} />
              <span className="max-w-[24vw] truncate font-medium">{t.name}</span>
              <span className="font-score font-bold tabular-nums" style={{ fontSize: "3.8vh" }}>
                {t.score}
              </span>
            </li>
          ))}
        </motion.ol>
      )}
      <p className="absolute uppercase tracking-[0.2em] text-muted" style={{ bottom: "3vh", fontSize: "2vh" }}>
        {game.name} · Final result
      </p>
    </div>
  );
}

function Centered({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center text-center" style={{ gap: "2vh", padding: "4vmin" }}>
      <span className="flex items-center justify-center rounded-[2.4vh] bg-accent text-accent-ink" style={{ width: "12vh", height: "12vh" }}>
        <Trophy style={{ width: "6.5vh", height: "6.5vh" }} strokeWidth={2.2} />
      </span>
      <h1 className="font-semibold tracking-tight" style={{ fontSize: "6vh" }}>
        {title}
      </h1>
      <p className="text-muted" style={{ fontSize: "3vh" }}>
        {text}
      </p>
    </div>
  );
}

export function DisplayClient() {
  const { token } = useParams<{ token: string }>();
  const { payload, live, rev, changes, connection, clockOffset } = useDisplay(token);
  const reducedMotion = useReducedMotion();
  const [expiredRev, setExpiredRev] = useState(0);
  const [hint, setHint] = useState(true);
  const [idle, setIdle] = useState(false);

  const game = payload?.state === "game" ? payload : null;
  const animations = !!game && game.game.settings.animations && !reducedMotion;
  const animate = animations && live;

  // Float a "+10" chip beside each score that just changed live, briefly.
  const chips: Chip[] =
    animate && rev > expiredRev ? changes.map((c, i) => ({ key: rev * 1000 + i, teamId: c.teamId, delta: c.delta })) : [];
  useEffect(() => {
    const timer = setTimeout(() => setExpiredRev(rev), 1700);
    return () => clearTimeout(timer);
  }, [rev]);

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
  } else if (game.game.status === "finished") {
    body = <Results snap={game} celebrate={animations} />;
  } else {
    body = <Board snap={game} animate={animate} chips={chips} clockOffset={clockOffset} />;
  }

  return (
    <main
      className={`fixed inset-0 select-none overflow-hidden bg-bg ${idle ? "cursor-none" : ""}`}
      data-testid="display"
      data-connection={connection}
      onDoubleClick={() => void toggleFullscreen()}
    >
      {body}

      {connection === "lost" && payload && (
        <div
          role="status"
          className="absolute flex items-center rounded-full border border-bad/40 bg-bg/90 font-medium text-bad"
          style={{ top: "2vh", left: "50%", transform: "translateX(-50%)", padding: "0.8vh 2vh", gap: "1vh", fontSize: "2.2vh" }}
        >
          <WifiOff style={{ width: "2.4vh", height: "2.4vh" }} /> Connection lost · showing last scores · reconnecting
        </div>
      )}

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        className={`absolute bottom-4 right-4 flex items-center gap-2 rounded-full border border-line bg-panel/90 px-4 py-2 text-sm text-muted transition-opacity duration-500 hover:text-text ${hint || !idle ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <Maximize size={16} /> Fullscreen <kbd className="rounded bg-panel-3 px-1.5 text-xs">F</kbd>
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
