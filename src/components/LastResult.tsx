"use client";

import Link from "next/link";
import { useState } from "react";
import { Crown, MonitorPlay, Plus, ScrollText } from "lucide-react";
import { api, formatDateTime, ordinal } from "@/lib/client/api";
import type { OperatorSnapshot } from "@/lib/shared/types";
import { Button, TeamDot } from "./ui";

/**
 * The winner and final places of a finished scoreboard, with a button that
 * replays the winner reveal (drum roll, fanfare, confetti) on the big screen.
 */
export function LastResult({
  result,
  heading = "Last result",
  onReplay,
}: {
  result: OperatorSnapshot;
  heading?: string;
  /** Replays the reveal. Defaults to sending the command straight to the server. */
  onReplay?: () => void | Promise<void>;
}) {
  const [replayed, setReplayed] = useState<"idle" | "sent" | "failed">("idle");
  const { game, teams } = result;
  const winners = teams.filter((t) => game.result?.teamIds.includes(t.id));
  const draw = game.result?.kind === "draw";
  const ranked = [...teams].sort((a, b) => a.rank - b.rank || a.position - b.position);

  const replay = async () => {
    try {
      if (onReplay) await onReplay();
      else
        await api(`/api/games/${game.id}/commands`, {
          method: "POST",
          body: { commandId: crypto.randomUUID(), command: { type: "playIntro" } },
        });
      setReplayed("sent");
      setTimeout(() => setReplayed("idle"), 4000);
    } catch {
      setReplayed("failed");
    }
  };

  return (
    <section data-testid="last-result" className="overflow-hidden rounded-2xl border-[3px] border-ink bg-panel shadow-pop-md">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b-[3px] border-ink bg-accent px-5 py-3">
        <h2 className="font-display text-2xl uppercase leading-none">{heading}</h2>
        <span className="text-sm font-bold text-ink/70">
          {game.name}
          {game.endedAt ? ` · ${formatDateTime(game.endedAt)}` : ""}
        </span>
      </div>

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
