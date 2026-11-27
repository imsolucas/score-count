"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, History, Play, Plus, Settings, TriangleAlert } from "lucide-react";
import { api } from "@/lib/client/api";
import type { OperatorSnapshot } from "@/lib/shared/types";
import { DisplayLinkCard } from "@/components/DisplayLinkCard";
import { OperatorShell } from "@/components/OperatorShell";
import { Panel, TeamDot } from "@/components/ui";

type HomeData = { live: OperatorSnapshot | null; displayToken: string; authMode: "locked" | "open" | "unconfigured" };

function Dashboard() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      api<HomeData>("/api/home")
        .then((d) => active && (setData(d), setError(null)))
        .catch((e: Error) => active && setError(e.message));
    void load();
    const id = setInterval(() => document.visibilityState === "visible" && void load(), 5000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  if (!data) return <p className="text-sm text-muted">{error ?? "Loading…"}</p>;
  const live = data.live;

  return (
    <div className="flex flex-col gap-6">
      {data.authMode === "open" && (
        <div className="flex items-start gap-3 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-accent">
          <TriangleAlert size={18} className="mt-0.5 shrink-0" />
          <span>
            No passcode is set, so anyone who can reach this address can change scores. That is fine on your own computer; set{" "}
            <code>OPERATOR_PASSCODE</code> before putting it online.
          </span>
        </div>
      )}

      {live ? (
        <Panel className="border-accent/40">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 rounded-full bg-bad/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-bad">
              <span className="h-2 w-2 animate-pulse rounded-full bg-bad" /> Live
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">{live.game.name}</h1>
            <span className="text-sm text-muted">
              Round {live.game.currentRound}
              {live.game.roundName ? ` · ${live.game.roundName}` : ""}
            </span>
          </div>
          <ul className="mt-5 flex flex-wrap gap-2">
            {live.teams.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                <TeamDot color={t.color} />
                <span className="max-w-40 truncate">{t.name}</span>
                <span className="font-score text-lg font-bold tabular-nums">{t.score}</span>
              </li>
            ))}
          </ul>
          <Link
            href="/control"
            className="mt-6 inline-flex h-13 items-center gap-2 rounded-lg bg-accent px-6 font-semibold text-accent-ink hover:brightness-110"
          >
            <Play size={18} /> Continue game
          </Link>
        </Panel>
      ) : (
        <Panel>
          <h1 className="text-2xl font-semibold tracking-tight">Ready when you are</h1>
          <p className="mt-1 text-sm text-muted">Set up the teams, start the game, then open the display link on the big screen.</p>
          <Link
            href="/setup"
            className="mt-6 inline-flex h-13 items-center gap-2 rounded-lg bg-accent px-6 font-semibold text-accent-ink hover:brightness-110"
          >
            <Plus size={18} /> New game
          </Link>
        </Panel>
      )}

      <DisplayLinkCard token={data.displayToken} displays={live?.displays} />

      <div className="grid gap-4 sm:grid-cols-2">
        {[
          { href: "/history", icon: History, title: "Game history", text: "Final results, round-by-round scores and every adjustment." },
          { href: "/settings", icon: Settings, title: "Settings", text: "Default teams and scoring, display link, backup and restore." },
        ].map(({ href, icon: Icon, title, text }) => (
          <Link key={href} href={href} className="group rounded-2xl border border-line bg-panel p-5 transition hover:border-muted/40">
            <div className="flex items-center gap-2 font-medium">
              <Icon size={18} className="text-muted" /> {title}
              <ArrowRight size={16} className="ml-auto text-muted transition group-hover:translate-x-0.5 group-hover:text-text" />
            </div>
            <p className="mt-1.5 text-sm text-muted">{text}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <OperatorShell>
      <Dashboard />
    </OperatorShell>
  );
}
