"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { api, formatDateTime } from "@/lib/client/api";
import type { GameSummary } from "@/lib/shared/types";
import { OperatorShell } from "@/components/OperatorShell";
import { Input, TeamDot } from "@/components/ui";

type Filter = "all" | "winner" | "draw";

function HistoryList() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [games, setGames] = useState<GameSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(
      () =>
        api<{ games: GameSummary[] }>(`/api/games${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`)
          .then((r) => active && (setGames(r.games), setError(null)))
          .catch((e: Error) => active && setError(e.message)),
      query ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  const shown = (games ?? []).filter((g) => filter === "all" || (g.status === "finished" && g.result?.kind === filter));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Game history</h1>
        <p className="mt-1 text-sm text-muted">Every game is kept here. Starting a new game never removes an old one.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <Input className="pl-9" placeholder="Search by game or team name" aria-label="Search games" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="flex rounded-lg border border-line bg-panel p-1" role="group" aria-label="Filter by result">
          {(["all", "winner", "draw"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={`h-9 rounded-md px-3 text-sm capitalize ${filter === f ? "bg-panel-3 text-text" : "text-muted hover:text-text"}`}
              onClick={() => setFilter(f)}
            >
              {f === "all" ? "All" : f === "winner" ? "Won" : "Drawn"}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}
      {games === null && !error && <p className="text-sm text-muted">Loading…</p>}
      {games !== null && shown.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line px-6 py-12 text-center text-sm text-muted">
          {games.length === 0 && !query ? "No games yet. Finished games will appear here." : "No games match."}
        </p>
      )}

      <ul className="flex flex-col gap-3" data-testid="history-list">
        {shown.map((g) => {
          const winners = new Set(g.result?.teamIds ?? []);
          const ranked = [...g.teams].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
          return (
            <li key={g.id}>
              <Link
                href={g.status === "live" ? "/control" : `/history/${g.id}`}
                className="group flex items-center gap-4 rounded-2xl border border-line bg-panel p-5 transition hover:border-muted/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h2 className="truncate font-semibold">{g.name}</h2>
                    {g.status === "live" ? (
                      <span className="rounded-full bg-bad/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider text-bad">Live</span>
                    ) : (
                      <span className="rounded-full bg-panel-3 px-2 py-0.5 text-xs text-muted">{g.result?.kind === "draw" ? "Draw" : "Winner"}</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDateTime(g.endedAt ?? g.startedAt)} · {g.teams.length} teams · {g.rounds} round{g.rounds === 1 ? "" : "s"}
                  </p>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {ranked.map((t) => (
                      <li
                        key={t.id}
                        className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${winners.has(t.id) ? "border-accent/50 bg-accent/10 text-text" : "border-line bg-bg text-muted"}`}
                      >
                        <TeamDot color={t.color} className="h-2 w-2" />
                        <span className="max-w-32 truncate">{t.name}</span>
                        <span className="font-semibold tabular-nums text-text">{t.score}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <ChevronRight size={18} className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-text" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function HistoryPage() {
  return (
    <OperatorShell>
      <HistoryList />
    </OperatorShell>
  );
}
