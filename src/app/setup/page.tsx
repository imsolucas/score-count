"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { ApiFailure, api } from "@/lib/client/api";
import { DEFAULT_SETTINGS, LIMITS, type Defaults, type GameSettings } from "@/lib/shared/types";
import { OperatorShell } from "@/components/OperatorShell";
import { SettingsFields } from "@/components/SettingsFields";
import { TeamListEditor, type EditableTeam } from "@/components/TeamListEditor";
import { Button, Field, Input, Panel } from "@/components/ui";

function SetupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [teams, setTeams] = useState<EditableTeam[] | null>(null);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [error, setError] = useState<{ message: string; liveExists?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ defaults: Defaults }>("/api/settings")
      .then(({ defaults }) => {
        if (!active) return;
        setTeams(defaults.teams.map((t) => ({ ...t, key: crypto.randomUUID() })));
        setSettings(defaults.settings);
        setName(`Scoreboard · ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`);
      })
      .catch((e: Error) => active && setError({ message: e.message }));
    return () => {
      active = false;
    };
  }, []);

  if (!teams) return <p className="text-sm text-muted">{error?.message ?? "Loading…"}</p>;

  const blank = teams.some((t) => t.name.trim() === "");
  const valid = name.trim() !== "" && !blank && teams.length >= LIMITS.minTeams;

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/games", {
        method: "POST",
        body: {
          name: name.trim(),
          teams: teams.map((t) => ({ name: t.name.trim(), color: t.color, logo: t.logo ?? null, entrance: t.entrance ?? "random" })),
          settings,
        },
      });
      router.push("/control");
      // This page stays mounted in the background, so leave it ready for next time.
      setBusy(false);
    } catch (err) {
      setBusy(false);
      setError({
        message: err instanceof Error ? err.message : "Could not start the scoreboard",
        liveExists: err instanceof ApiFailure && err.code === "live_exists",
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New scoreboard</h1>
        <p className="mt-1 text-sm text-muted">Everything here can still be changed while the scoreboard is running.</p>
      </div>

      <Panel>
        <Field label="Scoreboard name">
          <Input value={name} maxLength={LIMITS.nameMax} onChange={(e) => setName(e.target.value)} />
        </Field>
      </Panel>

      <Panel>
        <h2 className="font-semibold">Teams</h2>
        <p className="mb-4 mt-1 text-sm text-muted">
          {teams.length} teams. Drag the handle to change the order. The drop-down picks how each team makes its entrance on the big
          screen.
        </p>
        <TeamListEditor teams={teams} onChange={setTeams} />
      </Panel>

      <Panel>
        <h2 className="mb-4 font-semibold">Scoring and display</h2>
        <SettingsFields value={settings} onChange={setSettings} />
      </Panel>

      {error && (
        <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-4 py-3 text-sm text-bad">
          {error.message}{" "}
          {error.liveExists && (
            <Link href="/control" className="underline">
              Open the live scoreboard
            </Link>
          )}
        </p>
      )}

      <div className="flex items-center gap-3">
        <Button variant="primary" size="lg" disabled={!valid || busy} onClick={start}>
          <Play size={18} /> {busy ? "Starting…" : "Start scoreboard"}
        </Button>
        {blank && <span className="text-sm text-muted">Every team needs a name.</span>}
      </div>
    </div>
  );
}

export default function SetupPage() {
  return (
    <OperatorShell>
      <SetupForm />
    </OperatorShell>
  );
}
