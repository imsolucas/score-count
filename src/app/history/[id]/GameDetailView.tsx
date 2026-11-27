"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Trophy } from "lucide-react";
import { api, formatDateTime, ordinal, signed } from "@/lib/client/api";
import type { GameDetail } from "@/lib/shared/types";
import { Panel, TeamDot } from "@/components/ui";

export function GameDetailView() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<GameDetail>(`/api/games/${id}`)
      .then((d) => active && setDetail(d))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [id]);

  if (!detail) return <p className="text-sm text-muted">{error ?? "Loading…"}</p>;

  const { game, teams, events } = detail;
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const active = teams.filter((t) => !t.removed);
  const removed = teams.filter((t) => t.removed);
  const ranked = [...active].sort((a, b) => (a.finalRank ?? a.rank) - (b.finalRank ?? b.rank) || a.position - b.position);
  const winners = new Set(game.result?.teamIds ?? []);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/history" className="flex items-center gap-1.5 self-start text-sm text-muted hover:text-text">
        <ArrowLeft size={16} /> All scoreboards
      </Link>

      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{game.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {formatDateTime(game.startedAt)}
          {game.endedAt ? ` – ${formatDateTime(game.endedAt)}` : " · still live"} ·{" "}
          {game.settings.winRule === "highest" ? "highest score wins" : "lowest score wins"}
        </p>
      </div>

      <Panel>
        <h2 className="flex items-center gap-2 font-semibold">
          <Trophy size={18} className="text-hero-red" />
          {game.status === "live"
            ? "Current standings"
            : game.result?.kind === "draw"
              ? `Draw between ${ranked.filter((t) => winners.has(t.id)).map((t) => t.name).join(" and ")}`
              : `Winner: ${ranked.find((t) => winners.has(t.id))?.name ?? "—"}`}
        </h2>
        <ol className="mt-4 flex flex-col gap-1.5" data-testid="final-ranking">
          {ranked.map((t) => (
            <li
              key={t.id}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 ${winners.has(t.id) ? "border-2 border-ink bg-accent" : "border-2 border-ink bg-bg"}`}
            >
              <span className="w-10 text-sm text-muted">{ordinal(t.finalRank ?? t.rank)}</span>
              <TeamDot color={t.color} />
              <span className="flex-1 truncate font-medium">{t.name}</span>
              <span className="font-score text-3xl leading-none">{t.score}</span>
            </li>
          ))}
        </ol>
        {removed.length > 0 && (
          <p className="mt-3 text-xs text-muted">
            Removed along the way: {removed.map((t) => `${t.name} (${t.score})`).join(", ")}
          </p>
        )}
      </Panel>

      <Panel>
        <h2 className="font-semibold">Score adjustments</h2>
        <p className="mt-1 text-xs text-muted">Every change in order, including undone ones. Nothing is ever deleted from this log.</p>
        {events.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No points were scored.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-max text-sm" data-testid="event-log">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-2 pr-4 font-medium">#</th>
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Team</th>
                  <th className="py-2 pr-4 text-right font-medium">Change</th>
                  <th className="py-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => {
                  const team = teamById.get(e.teamId);
                  const inactive = e.kind === "adjust" && e.state !== "active";
                  return (
                    <tr key={e.seq} className={`border-t border-line ${inactive ? "text-muted" : ""}`}>
                      <td className="py-2 pr-4 tabular-nums text-muted">{e.seq}</td>
                      <td className="py-2 pr-4 tabular-nums text-muted">{new Date(e.at).toLocaleTimeString()}</td>
                      <td className="py-2 pr-4">
                        <span className="inline-flex items-center gap-2">
                          <TeamDot color={team?.color ?? "#555"} className="h-2 w-2" />
                          {team?.name ?? "Unknown"}
                        </span>
                      </td>
                      <td className={`py-2 pr-4 text-right font-semibold tabular-nums ${inactive ? "line-through" : e.delta > 0 ? "text-good" : "text-bad"}`}>
                        {signed(e.delta)}
                      </td>
                      <td className="py-2 text-muted">
                        {[
                          e.kind === "undo" ? "Undo" : e.kind === "redo" ? "Redo" : null,
                          inactive ? "undone later" : null,
                          e.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
