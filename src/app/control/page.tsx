"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ListOrdered,
  MonitorPlay,
  QrCode,
  Sparkles,
  Redo2,
  RotateCcw,
  Settings2,
  Timer,
  Trophy,
  Undo2,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { formatDateTime, ordinal, signed } from "@/lib/client/api";
import { useLiveGame } from "@/lib/client/useLiveGame";
import { leaderId, placesMeaningful } from "@/lib/shared/ranking";
import type { OperatorSnapshot } from "@/lib/shared/types";
import { OperatorShell } from "@/components/OperatorShell";
import { TimerClock } from "@/components/TimerClock";
import { Button, ConfirmDialog, TeamDot } from "@/components/ui";
import { ConnectDialog, GameSettingsDialog, ManageTeamsDialog, TimerDialog } from "./dialogs";
import { TeamCard } from "./TeamCard";

type Modal = null | "teams" | "settings" | "connect" | "timer" | "reset" | "end";

function Finished({ live }: { live: OperatorSnapshot }) {
  const result = live.game.result;
  const winners = live.teams.filter((t) => result?.teamIds.includes(t.id));
  const ranked = [...live.teams].sort((a, b) => a.rank - b.rank || a.position - b.position);
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-6 px-4 py-10">
      <div className="rounded-2xl border-[3px] border-ink bg-panel p-8 text-center shadow-pop-md">
        <Trophy className="mx-auto text-hero-red" size={36} />
        <p className="mt-4 text-sm font-medium uppercase tracking-widest text-muted">
          {result?.kind === "draw" ? "Draw" : "Winner"}
        </p>
        <h1 className="mt-1 font-display text-5xl uppercase leading-none">{winners.map((t) => t.name).join(" & ")}</h1>
        <p className="mt-2 text-sm text-muted">
          {live.game.name} · saved to history{live.game.endedAt ? ` · ${formatDateTime(live.game.endedAt)}` : ""}
        </p>
        <ol className="mt-6 flex flex-col gap-1.5 text-left">
          {ranked.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-lg bg-bg px-3 py-2 text-sm">
              <span className="w-8 text-muted">{ordinal(t.rank)}</span>
              <TeamDot color={t.color} />
              <span className="flex-1 truncate">{t.name}</span>
              <span className="font-score text-2xl leading-none">{t.score}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href={`/history/${live.game.id}`} className="inline-flex h-11 items-center rounded-xl border-[3px] border-ink bg-panel px-4 text-sm font-extrabold shadow-pop-sm hover:bg-panel-2">
          View full results
        </Link>
        <Link href="/setup" className="inline-flex h-11 items-center rounded-xl border-[3px] border-ink bg-accent px-4 text-sm font-extrabold text-accent-ink shadow-pop-sm hover:bg-sun-300">
          New scoreboard
        </Link>
      </div>
    </div>
  );
}

function ControlPanel() {
  const { live, loaded, pendingCount, offline, error, clearError, clockOffset, send } = useLiveGame();
  const [modal, setModal] = useState<Modal>(null);
  const [confirmDeduct, setConfirmDeduct] = useState<{ teamId: string; name: string; delta: number; note?: string } | null>(null);


  const canUndo = !!live && (live.canUndo || pendingCount > 0);
  const canRedo = !!live && live.canRedo;
  const isLive = live?.game.status === "live";

  useEffect(() => {
    if (!isLive) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        send({ type: "undo" });
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        send({ type: "redo" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isLive, send]);

  if (!loaded && !live) {
    return <div className="flex flex-1 items-center justify-center text-sm text-muted">{offline ? "No connection. Retrying…" : "Loading…"}</div>;
  }
  if (!live) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">No scoreboard is running</h1>
        <p className="text-sm text-muted">Start a new scoreboard to open the control panel.</p>
        <div className="flex gap-3">
          <Link href="/" className="inline-flex h-11 items-center rounded-xl border-[3px] border-ink bg-panel px-4 text-sm font-extrabold shadow-pop-sm hover:bg-panel-2">
            Home
          </Link>
          <Link href="/setup" className="inline-flex h-11 items-center rounded-xl border-[3px] border-ink bg-accent px-4 text-sm font-extrabold text-accent-ink shadow-pop-sm hover:bg-sun-300">
            New scoreboard
          </Link>
        </div>
      </div>
    );
  }
  if (live.game.status === "finished") return <Finished live={live} />;

  const { game, teams } = live;
  const leader = game.settings.showLeader ? leaderId(teams, game.settings.winRule) : null;
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const leaderboard = game.displayView === "leaderboard";

  const adjust = (teamId: string, name: string, delta: number, note?: string) => {
    const threshold = game.settings.confirmDeductionAt;
    if (delta < 0 && threshold > 0 && Math.abs(delta) >= threshold) setConfirmDeduct({ teamId, name, delta, note });
    else send({ type: "adjust", teamId, delta, note });
  };

  const activity = [...live.recent].reverse().slice(0, 12);

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b-[3px] border-ink bg-accent">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
          <Link href="/" aria-label="Back to home" className="flex h-11 w-11 items-center justify-center rounded-xl border-[3px] border-ink bg-panel shadow-pop-sm hover:bg-panel-2">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-48 flex-1 basis-48">
            <h1 className="truncate pt-0.5 font-display text-3xl uppercase leading-none">{game.name}</h1>
            <p
              className={`flex w-fit items-center gap-1.5 whitespace-nowrap text-xs font-extrabold ${offline ? "rounded-full border-2 border-ink bg-paper px-2 text-bad" : "text-ink"}`}
              role="status"
              data-testid="connection-status"
            >
              {offline ? <WifiOff size={12} /> : <Wifi size={12} />}
              {offline
                ? `Connection lost · retrying${pendingCount ? ` · ${pendingCount} change${pendingCount === 1 ? "" : "s"} waiting` : ""}`
                : "Connected"}
              <span aria-hidden>·</span>
              <MonitorPlay size={12} />
              {live.displays === 0 ? "No display connected" : `${live.displays} display${live.displays === 1 ? "" : "s"}`}
            </p>
          </div>

          <Button variant="sky" onClick={() => setModal("connect")}>
            <QrCode size={16} /> Connect
          </Button>
          <Button
            variant={leaderboard ? "pressed" : "secondary"}
            aria-pressed={leaderboard}
            title="Switch the big screen between team cards and the ranked leaderboard"
            onClick={() => send({ type: "setDisplayView", view: leaderboard ? "board" : "leaderboard" })}
          >
            <ListOrdered size={16} /> {leaderboard ? "Showing leaderboard" : "Leaderboard"}
          </Button>
          <Button onClick={() => setModal("timer")} aria-label="Timer">
            <Timer size={16} />
            {game.timer ? <TimerClock timer={game.timer} clockOffset={clockOffset} /> : <span className="hidden sm:inline">Timer</span>}
          </Button>
          <div className="flex gap-2">
            <Button disabled={!canUndo} onClick={() => send({ type: "undo" })} title="Undo (Ctrl+Z)">
              <Undo2 size={16} /> <span className="hidden sm:inline">Undo</span>
            </Button>
            <Button disabled={!canRedo} onClick={() => send({ type: "redo" })} title="Redo (Ctrl+Shift+Z)">
              <Redo2 size={16} /> <span className="hidden sm:inline">Redo</span>
            </Button>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="icon" aria-label="Manage teams" title="Manage teams" onClick={() => setModal("teams")}>
              <Users size={18} />
            </Button>
            <Button variant="secondary" size="icon" aria-label="Scoreboard settings" title="Scoreboard settings" onClick={() => setModal("settings")}>
              <Settings2 size={18} />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Replay team entrances"
              title="Replay team entrances on the big screen"
              onClick={() => send({ type: "playIntro" })}
            >
              <Sparkles size={18} />
            </Button>
            <Button variant="secondary" size="icon" aria-label="Reset scores" title="Reset scores" onClick={() => setModal("reset")}>
              <RotateCcw size={18} />
            </Button>
          </div>
          <Button variant="danger" onClick={() => setModal("end")}>
            Finish
          </Button>
        </div>
        {error && (
          <div role="alert" className="flex items-center justify-between gap-3 border-t-[3px] border-ink bg-paper px-4 py-2 text-sm font-bold text-bad">
            {error}
            <button type="button" className="underline" onClick={clearError}>
              Dismiss
            </button>
          </div>
        )}
      </header>

      <main className="flex flex-1 flex-col gap-4 p-4 xl:flex-row">
        <div className="grid flex-1 content-start gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 17rem), 1fr))" }}>
          {teams.map((t) => (
            <TeamCard
              placeLabel={levelLabel(teams)}
              key={t.id}
              team={t}
              settings={game.settings}
              isLeader={leader === t.id}
              onAdjust={(delta, note) => adjust(t.id, t.name, delta, note)}
            />
          ))}
        </div>

        <aside className="w-full shrink-0 self-start rounded-2xl border-[3px] border-ink bg-panel p-4 shadow-[4px_4px_0_var(--color-ink)] xl:w-72" aria-label="Recent activity">
          <h2 className="font-display text-2xl uppercase leading-none">Recent activity</h2>
          {activity.length === 0 ? (
            <p className="mt-3 text-sm text-muted">Score changes appear here.</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-1.5" data-testid="activity">
              {activity.map((e) => {
                const team = teamById.get(e.teamId);
                const undone = e.kind === "adjust" && e.state !== "active";
                return (
                  <li key={e.seq} className={`flex items-center gap-2 rounded-lg border-2 border-ink px-3 py-2 text-sm ${undone ? "border-dashed bg-cloud text-muted" : "bg-bg"}`}>
                    <TeamDot color={team?.color ?? "#555"} />
                    <span className="min-w-0 flex-1 truncate">
                      {team?.name ?? "Removed team"}
                      {(e.note || e.kind !== "adjust") && (
                        <span className="text-muted"> · {e.kind === "undo" ? "undo" : e.kind === "redo" ? "redo" : e.note}</span>
                      )}
                    </span>
                    <span className={`pt-0.5 font-display text-2xl leading-none ${undone ? "text-muted line-through" : e.delta > 0 ? "text-good" : "text-bad"}`}>
                      {signed(e.delta)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </main>

      {modal === "teams" && <ManageTeamsDialog live={live} send={send} onClose={() => setModal(null)} />}
      {modal === "settings" && <GameSettingsDialog live={live} send={send} onClose={() => setModal(null)} />}
      {modal === "connect" && <ConnectDialog displays={live.displays} onClose={() => setModal(null)} />}
      {modal === "timer" && <TimerDialog timer={game.timer} clockOffset={clockOffset} send={send} onClose={() => setModal(null)} />}
      <ConfirmDialog
        open={modal === "reset"}
        title="Reset all scores?"
        message="Every team goes back to 0. You can undo this, and the reset is recorded in the history."
        confirmLabel="Reset scores"
        onConfirm={() => send({ type: "resetScores" })}
        onClose={() => setModal(null)}
      />
      <ConfirmDialog
        open={modal === "end"}
        title="Finish this scoreboard?"
        message="The final scores and rankings are saved to history and the big screen shows the winner. A finished scoreboard can no longer be changed."
        confirmLabel="Finish and save"
        onConfirm={() => send({ type: "endGame" })}
        onClose={() => setModal(null)}
      />
      <ConfirmDialog
        open={confirmDeduct !== null}
        title="Confirm deduction"
        message={confirmDeduct ? `Take ${Math.abs(confirmDeduct.delta)} points from ${confirmDeduct.name}?` : ""}
        confirmLabel={confirmDeduct ? `Deduct ${Math.abs(confirmDeduct.delta)}` : "Deduct"}
        onConfirm={() => confirmDeduct && send({ type: "adjust", teamId: confirmDeduct.teamId, delta: confirmDeduct.delta, note: confirmDeduct.note })}
        onClose={() => setConfirmDeduct(null)}
      />
    </div>
  );
}

export default function ControlPage() {
  return (
    <OperatorShell bare>
      <ControlPanel />
    </OperatorShell>
  );
}

/** While every team is level there are no places, so say why instead of "1st" for everyone. */
function levelLabel(teams: { score: number }[]): string | undefined {
  if (placesMeaningful(teams)) return undefined;
  return teams.every((t) => t.score === 0) ? "No points yet" : "All level";
}
