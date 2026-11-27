"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Upload } from "lucide-react";
import { api } from "@/lib/client/api";
import type { Defaults, GameSettings } from "@/lib/shared/types";
import { DisplayLinkCard } from "@/components/DisplayLinkCard";
import { OperatorShell } from "@/components/OperatorShell";
import { SettingsFields } from "@/components/SettingsFields";
import { TeamListEditor, type EditableTeam } from "@/components/TeamListEditor";
import { Button, ConfirmDialog, Panel } from "@/components/ui";

type SettingsData = { defaults: Defaults; displayToken: string; authMode: "locked" | "open" | "unconfigured" };
type RestoreResult = { imported: number; skipped: number; notes: string[] };

function SettingsView() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [teams, setTeams] = useState<EditableTeam[]>([]);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [restore, setRestore] = useState<{ kind: "ok" | "error"; text: string; notes?: string[] } | null>(null);
  const [confirmToken, setConfirmToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    api<SettingsData>("/api/settings")
      .then((d) => {
        if (!active) return;
        setData(d);
        setTeams(d.defaults.teams.map((t) => ({ ...t, key: crypto.randomUUID() })));
        setSettings(d.defaults.settings);
      })
      .catch((e: Error) => active && setStatus({ kind: "error", text: e.message }));
    return () => {
      active = false;
    };
  }, []);

  if (!data || !settings) return <p className="text-sm text-muted">{status?.text ?? "Loading…"}</p>;

  const blank = teams.some((t) => t.name.trim() === "");

  const saveDefaults = async () => {
    setBusy(true);
    try {
      await api("/api/settings", {
        method: "PUT",
        body: { teams: teams.map((t) => ({ name: t.name.trim(), color: t.color })), settings },
      });
      setStatus({ kind: "ok", text: "Defaults saved. They apply to the next new game." });
    } catch (e) {
      setStatus({ kind: "error", text: e instanceof Error ? e.message : "Could not save" });
    }
    setBusy(false);
  };

  const onRestoreFile = async (file: File) => {
    setRestore(null);
    try {
      const parsed = JSON.parse(await file.text());
      const res = await api<RestoreResult>("/api/backup/restore", { method: "POST", body: parsed });
      setRestore({
        kind: "ok",
        text: `Restored ${res.imported} game${res.imported === 1 ? "" : "s"}. ${res.skipped} already here or skipped.`,
        notes: res.notes,
      });
    } catch (e) {
      setRestore({
        kind: "error",
        text: e instanceof SyntaxError ? "That file is not a Score Count backup." : e instanceof Error ? e.message : "Restore failed",
      });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted">Defaults for new games, the display link, and backups.</p>
      </div>

      <Panel>
        <h2 className="font-semibold">Default teams</h2>
        <p className="mb-4 mt-1 text-sm text-muted">New games start with these teams. Past games are not affected.</p>
        <TeamListEditor teams={teams} onChange={setTeams} allowLogo={false} />
        <h2 className="mb-4 mt-8 font-semibold">Default scoring and display</h2>
        <SettingsFields value={settings} onChange={setSettings} />
        <div className="mt-6 flex items-center gap-3">
          <Button variant="primary" disabled={busy || blank} onClick={saveDefaults}>
            Save defaults
          </Button>
          {status && <span className={`text-sm ${status.kind === "ok" ? "text-good" : "text-bad"}`}>{status.text}</span>}
        </div>
      </Panel>

      <DisplayLinkCard token={data.displayToken} />
      <Panel>
        <h2 className="font-semibold">Replace the display link</h2>
        <p className="mt-1 text-sm text-muted">
          Use this if the link was shared with someone who should no longer see the scoreboard. Screens using the old link stop updating.
        </p>
        <Button className="mt-4" onClick={() => setConfirmToken(true)}>
          <RefreshCw size={16} /> Create a new link
        </Button>
      </Panel>

      <Panel>
        <h2 className="font-semibold">Backup and restore</h2>
        <p className="mt-1 text-sm text-muted">
          A backup is one file containing every game, its teams, rounds and full score history. Restoring only adds games that are
          missing; it never overwrites or deletes anything.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="/api/backup"
            download
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-line bg-panel-3 px-4 text-sm font-medium hover:bg-line"
          >
            <Download size={16} /> Download backup
          </a>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            data-testid="restore-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void onRestoreFile(file);
            }}
          />
          <Button onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> Restore from backup
          </Button>
        </div>
        {restore && (
          <div role="status" className={`mt-4 text-sm ${restore.kind === "ok" ? "text-good" : "text-bad"}`}>
            {restore.text}
            {restore.notes?.map((n) => (
              <p key={n} className="mt-1 text-muted">
                {n}
              </p>
            ))}
          </div>
        )}
      </Panel>

      <Panel>
        <h2 className="font-semibold">Operator passcode</h2>
        <p className="mt-1 text-sm text-muted">
          {data.authMode === "locked"
            ? "A passcode protects the operator pages. To change it, update OPERATOR_PASSCODE in the hosting settings and redeploy; everyone is signed out when it changes."
            : "No passcode is set. On your own computer that is fine. Online, set OPERATOR_PASSCODE in the hosting settings before sharing the address."}
        </p>
      </Panel>

      <ConfirmDialog
        open={confirmToken}
        title="Create a new display link?"
        message="The current link stops working straight away. You will need to open the new link on every screen."
        confirmLabel="Create new link"
        onConfirm={async () => {
          try {
            const res = await api<{ displayToken: string }>("/api/settings/display-token", { method: "POST" });
            setData((d) => (d ? { ...d, displayToken: res.displayToken } : d));
          } catch (e) {
            setStatus({ kind: "error", text: e instanceof Error ? e.message : "Could not create a new link" });
          }
        }}
        onClose={() => setConfirmToken(false)}
      />
    </div>
  );
}

export default function SettingsPage() {
  return (
    <OperatorShell>
      <SettingsView />
    </OperatorShell>
  );
}
