"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Upload } from "lucide-react";
import { api } from "@/lib/client/api";
import type { Defaults, GameSettings } from "@/lib/shared/types";
import { ConnectPanel } from "@/components/ConnectPanel";
import { OperatorShell } from "@/components/OperatorShell";
import { SettingsFields } from "@/components/SettingsFields";
import { TeamListEditor, type EditableTeam } from "@/components/TeamListEditor";
import { Button, ConfirmDialog, Panel } from "@/components/ui";

type SettingsData = { defaults: Defaults; displayToken: string; remoteToken: string };
type RestoreResult = { imported: number; skipped: number; notes: string[] };

function SettingsView() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [teams, setTeams] = useState<EditableTeam[]>([]);
  const [settings, setSettings] = useState<GameSettings | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [restore, setRestore] = useState<{ kind: "ok" | "error"; text: string; notes?: string[] } | null>(null);
  const [confirmToken, setConfirmToken] = useState<null | "display" | "remote">(null);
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
      setStatus({ kind: "ok", text: "Defaults saved. They apply to the next new scoreboard." });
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
        text: `Restored ${res.imported} scoreboard${res.imported === 1 ? "" : "s"}. ${res.skipped} already here or skipped.`,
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
        <p className="mt-1 text-sm text-muted">Defaults for new scoreboards, links, and backups.</p>
      </div>



      <Panel>
        <h2 className="font-semibold">Default teams</h2>
        <p className="mb-4 mt-1 text-sm text-muted">New scoreboards start with these teams. Past ones are not affected.</p>
        <TeamListEditor teams={teams} onChange={setTeams} allowLogo={false} allowEntrance={false} />
        <h2 className="mb-4 mt-8 font-semibold">Default scoring and display</h2>
        <SettingsFields value={settings} onChange={setSettings} />
        <div className="mt-6 flex items-center gap-3">
          <Button variant="primary" disabled={busy || blank} onClick={saveDefaults}>
            Save defaults
          </Button>
          {status && <span className={`text-sm ${status.kind === "ok" ? "text-good" : "text-bad"}`}>{status.text}</span>}
        </div>
      </Panel>

      <Panel>
        <h2 className="mb-5 font-semibold">Screens and remotes</h2>
        <ConnectPanel displayToken={data.displayToken} remoteToken={data.remoteToken} />
        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5">
          <Button onClick={() => setConfirmToken("display")}>
            <RefreshCw size={16} /> New big-screen link
          </Button>
          <Button onClick={() => setConfirmToken("remote")}>
            <RefreshCw size={16} /> New remote link
          </Button>
          <span className="text-sm text-muted">Use these if a link reached someone it should not have. The old link stops working.</span>
        </div>
      </Panel>

      <Panel>
        <h2 className="font-semibold">Backup and restore</h2>
        <p className="mt-1 text-sm text-muted">
          A backup is one file containing every scoreboard, its teams and full score history. Restoring only adds what is missing; it
          never overwrites or deletes anything.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href="/api/backup"
            download
            className="inline-flex h-11 items-center gap-2 rounded-xl border-[3px] border-ink bg-panel px-4 text-sm font-extrabold shadow-pop-sm hover:bg-panel-2"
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

      <ConfirmDialog
        open={confirmToken !== null}
        title={confirmToken === "remote" ? "Create a new remote link?" : "Create a new big-screen link?"}
        message={
          confirmToken === "remote"
            ? "Phones using the current link lose control straight away. Share the new QR code with your helpers."
            : "The current link stops working straight away. You will need to open the new link on every screen."
        }
        confirmLabel="Create new link"
        onConfirm={async () => {
          const which = confirmToken;
          try {
            if (which === "remote") {
              const res = await api<{ remoteToken: string }>("/api/settings/remote-token", { method: "POST" });
              setData((d) => (d ? { ...d, remoteToken: res.remoteToken } : d));
            } else {
              const res = await api<{ displayToken: string }>("/api/settings/display-token", { method: "POST" });
              setData((d) => (d ? { ...d, displayToken: res.displayToken } : d));
            }
          } catch (e) {
            setStatus({ kind: "error", text: e instanceof Error ? e.message : "Could not create a new link" });
          }
        }}
        onClose={() => setConfirmToken(null)}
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
