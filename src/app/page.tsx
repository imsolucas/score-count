"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, History, Play, Plus, Settings } from "lucide-react";
import { api } from "@/lib/client/api";
import type { OperatorSnapshot } from "@/lib/shared/types";
import { ConnectPanel } from "@/components/ConnectPanel";
import { LastResult } from "@/components/LastResult";
import { OperatorShell } from "@/components/OperatorShell";
import { Panel, TeamDot } from "@/components/ui";

type HomeData = { live: OperatorSnapshot | null; lastFinished: OperatorSnapshot | null; displayToken: string; remoteToken: string };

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
      {live ? (
        <Panel>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 rounded-full border-2 border-ink bg-hero-red px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-paper">
              <span className="h-2 w-2 rounded-full bg-paper motion-safe:animate-pulse" /> Live
            </span>
            <h1 className="pt-1 font-display text-4xl uppercase leading-none">{live.game.name}</h1>
          </div>
          <ul className="mt-5 flex flex-wrap gap-2">
            {live.teams.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                <TeamDot color={t.color} />
                <span className="max-w-40 truncate">{t.name}</span>
                <span className="font-score text-xl leading-none">{t.score}</span>
              </li>
            ))}
          </ul>
          <Link
            href="/control"
            className="mt-6 inline-flex h-13 items-center gap-2 rounded-xl border-[3px] border-ink bg-accent px-6 font-extrabold text-accent-ink shadow-pop-sm hover:bg-sun-300"
          >
            <Play size={18} /> Open scoreboard
          </Link>
        </Panel>
      ) : (
        <Panel>
          <h1 className="text-2xl font-semibold tracking-tight">Ready when you are</h1>
          <p className="mt-1 text-sm text-muted">Set up the teams, start the scoreboard, then connect the big screen below.</p>
          <Link
            href="/setup"
            className="mt-6 inline-flex h-13 items-center gap-2 rounded-xl border-[3px] border-ink bg-accent px-6 font-extrabold text-accent-ink shadow-pop-sm hover:bg-sun-300"
          >
            <Plus size={18} /> New scoreboard
          </Link>
        </Panel>
      )}

      {!live && data.lastFinished && <LastResult result={data.lastFinished} />}

      <Panel>
        <ConnectPanel displayToken={data.displayToken} remoteToken={data.remoteToken} displays={live?.displays} />
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2">
        {[
          { href: "/history", icon: History, title: "History", text: "Final results and every score change from past scoreboards." },
          { href: "/settings", icon: Settings, title: "Settings", text: "Default teams and scoring, links, backup and restore." },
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
