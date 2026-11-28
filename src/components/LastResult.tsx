"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, ChevronsRight, Crown, MonitorPlay, Plus, ScrollText } from "lucide-react";
import { api, formatDateTime, ordinal } from "@/lib/client/api";
import { revealedCount, standings } from "@/lib/shared/ranking";
import type { Command, OperatorSnapshot } from "@/lib/shared/types";
import { Button, TeamDot } from "./ui";

/**
 * The result of a finished scoreboard.
 *
 * Until the host has stepped through it, this is the reveal: each press of
 * Next shows one more team here and on the big screen, from last place up to
 * the winner. After that it is the winner and final places, with a button that
 * replays the winner reveal (drum roll, fanfare, confetti) on the big screen.
 */
export function LastResult({
  result,
  heading = "Last result",
  onCommand,
}: {
  result: OperatorSnapshot;
  heading?: string;
  /** Sends a command for this scoreboard. Defaults to posting it straight to the server. */
  onCommand?: (command: Command) => void | Promise<void>;
}) {
  const [replayed, setReplayed] = useState<"idle" | "sent" | "failed">("idle");
  const [failed, setFailed] = useState(false);
  // Without a caller keeping state in step, the server's answer is shown until the next refresh catches up.
  const [answer, setAnswer] = useState<OperatorSnapshot | null>(null);
  const shown = answer && answer.game.id === result.game.id && answer.game.version > result.game.version ? answer : result;
  const { game, teams } = shown;
  const winners = teams.filter((t) => game.result?.teamIds.includes(t.id));
  const draw = game.result?.kind === "draw";
  const ranked = standings(teams);
  const revealed = revealedCount(game, teams.length);
  const left = teams.length - revealed;

  const send = async (command: Command) => {
    if (onCommand) return onCommand(command);
    setAnswer(
      await api<OperatorSnapshot>(`/api/games/${game.id}/commands`, {
        method: "POST",
        body: { commandId: crypto.randomUUID(), command },
      }),
    );
  };

  const replay = async () => {
    try {
      await send({ type: "playIntro" });
      setReplayed("sent");
      setTimeout(() => setReplayed("idle"), 4000);
    } catch {
      setReplayed("failed");
    }
  };

  /** Shows the results up to `count` teams. Asking for the same count twice changes nothing. */
  const reveal = async (count: number) => {
    try {
      setFailed(false);
      await send({ type: "reveal", count });
    } catch {
      setFailed(true);
    }
  };

  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-[3px] border-ink bg-accent px-5 py-3">
      <h2 className="font-display text-2xl uppercase leading-none">{heading}</h2>
      <span className="text-sm font-bold text-ink/70">
        {game.name}
        {game.endedAt ? ` · ${formatDateTime(game.endedAt)}` : ""}
      </span>
    </div>
  );

  if (left > 0) {
    // Best place on top, so each newly revealed team lands above the ones before it.
    const out = ranked.slice(left);
    return (
      <section data-testid="last-result" data-revealing="" className="overflow-hidden rounded-2xl border-[3px] border-ink bg-panel shadow-pop-md">
        {header}
        <div className="flex flex-col gap-3 p-5">
          <p role="status" data-testid="reveal-progress" className="text-xs font-extrabold uppercase tracking-widest text-muted">
            {revealed === 0 ? "Ready to reveal" : `${revealed} of ${teams.length} revealed`} ·{" "}
            {left === 1 ? (teams.length === 1 ? "the result is next" : "first place is next") : `${left} to go`}
          </p>
          <ol className="flex flex-col gap-1.5" data-testid="reveal-list">
            <li
              aria-hidden
              className="flex items-center gap-3 rounded-lg border-2 border-dashed border-ink bg-cloud px-3 py-2.5 text-sm font-extrabold text-muted"
            >
              <span className="w-10 shrink-0 font-display text-2xl leading-none">?</span>
              <span className="min-w-0 flex-1 truncate">{left === 1 ? "Still hidden" : `${left} teams still hidden`}</span>
            </li>
            {out.map((t, i) => (
              <li
                key={t.id}
                data-testid="reveal-row"
                data-team={t.name}
                className={`flex items-center gap-3 rounded-lg border-2 border-ink px-3 py-2.5 text-sm font-extrabold ${i === 0 ? "bg-accent" : "bg-bg"}`}
              >
                <span className="w-10 shrink-0 pt-0.5 font-display text-2xl leading-none">{ordinal(t.rank)}</span>
                <TeamDot color={t.color} />
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                <span className="pt-0.5 font-display text-2xl leading-none tabular-nums">{t.score}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t-[3px] border-ink bg-bg px-5 py-3">
          <Button variant="primary" size="lg" className="flex-1 sm:flex-none" onClick={() => reveal(revealed + 1)}>
            Next <ChevronRight size={18} />
          </Button>
          <Button onClick={() => reveal(teams.length)} title="Skip the countdown and show the full result">
            <ChevronsRight size={16} /> Reveal all
          </Button>
          {failed && (
            <span role="alert" className="text-sm font-bold text-bad">
              Could not reveal the next team. Try again.
            </span>
          )}
        </div>
      </section>
    );
  }

  return (
    <section data-testid="last-result" className="overflow-hidden rounded-2xl border-[3px] border-ink bg-panel shadow-pop-md">
      {header}

      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 -rotate-6 items-center justify-center rounded-xl border-[3px] border-ink bg-hero-red text-paper shadow-pop-sm">
            <Crown size={30} fill="currentColor" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-widest text-muted">{draw ? "It’s a draw" : "Winner"}</p>
            <p data-testid="last-result-winner" className="truncate font-display text-4xl uppercase leading-none">
              {winners.map((t) => t.name).join(" & ")}
            </p>
            <p className="mt-1 text-sm font-bold text-muted">
              {winners[0]?.score ?? 0} points{draw ? " each" : ""}
            </p>
          </div>
        </div>

        <ol className="flex min-w-0 flex-wrap gap-1.5 sm:max-w-[50%] sm:justify-end">
          {ranked.slice(0, 8).map((t) => (
            <li key={t.id} className="flex items-center gap-1.5 rounded-full border-2 border-ink bg-bg px-2.5 py-1 text-xs font-extrabold">
              <span className="text-muted">{ordinal(t.rank)}</span>
              <TeamDot color={t.color} className="h-2.5 w-2.5" />
              <span className="max-w-28 truncate">{t.name}</span>
              <span className="tabular-nums">{t.score}</span>
            </li>
          ))}
          {ranked.length > 8 && <li className="px-2 py-1 text-xs font-bold text-muted">+{ranked.length - 8} more</li>}
        </ol>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t-[3px] border-ink bg-bg px-5 py-3">
        <Button variant="primary" onClick={replay}>
          <MonitorPlay size={16} /> Show winner on big screen
        </Button>
        <Link
          href={`/history/${game.id}`}
          className="inline-flex h-11 items-center gap-2 rounded-xl border-[3px] border-ink bg-panel px-4 text-sm font-extrabold shadow-pop-sm hover:bg-panel-2"
        >
          <ScrollText size={16} /> Full results
        </Link>
        <Link
          href="/setup"
          className="inline-flex h-11 items-center gap-2 rounded-xl border-[3px] border-ink bg-panel px-4 text-sm font-extrabold shadow-pop-sm hover:bg-panel-2"
        >
          <Plus size={16} /> New scoreboard
        </Link>
        {replayed !== "idle" && (
          <span role="status" className={`text-sm font-bold ${replayed === "sent" ? "text-good" : "text-bad"}`}>
            {replayed === "sent" ? "Playing the winner reveal on the big screen." : "Could not reach the big screen. Try again."}
          </span>
        )}
      </div>
    </section>
  );
}
