"use client";

import { useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { LIMITS, type Command, type GameSettings, type OperatorSnapshot, type TimerState } from "@/lib/shared/types";
import { SettingsFields } from "@/components/SettingsFields";
import { TeamListEditor, type EditableTeam } from "@/components/TeamListEditor";
import { TimerClock } from "@/components/TimerClock";
import { Button, Dialog, Field, Input } from "@/components/ui";

type Send = (c: Command) => void;

export function ManageTeamsDialog({ live, send, onClose }: { live: OperatorSnapshot; send: Send; onClose: () => void }) {
  const [teams, setTeams] = useState<EditableTeam[]>(() =>
    live.teams.map((t) => ({
      key: t.id,
      name: t.name,
      color: t.color,
      logoUrl: t.logoV ? `/api/logo/${t.id}?v=${t.logoV}` : null,
    })),
  );
  const original = new Map(live.teams.map((t) => [t.id, t]));
  const removed = live.teams.filter((t) => !teams.some((e) => e.key === t.id));
  const blank = teams.some((t) => t.name.trim() === "");

  const save = () => {
    // Adds go first so replacing a team never dips below the two-team minimum.
    for (const t of teams) {
      const before = original.get(t.key);
      const name = t.name.trim();
      if (!before) {
        send({ type: "addTeam", id: t.key, team: { name, color: t.color, logo: t.logo ?? null } });
        continue;
      }
      const patch: Extract<Command, { type: "updateTeam" }> = { type: "updateTeam", teamId: t.key };
      if (name !== before.name) patch.name = name;
      if (t.color !== before.color) patch.color = t.color;
      if (t.logo) patch.logo = t.logo;
      else if (before.logoV && !t.logoUrl) patch.logo = null;
      if (Object.keys(patch).length > 2) send(patch);
    }
    for (const t of removed) send({ type: "removeTeam", teamId: t.id });
    const order = teams.map((t) => t.key);
    const beforeOrder = live.teams.filter((t) => order.includes(t.id)).map((t) => t.id);
    if (order.join() !== beforeOrder.join()) send({ type: "reorderTeams", teamIds: order });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Manage teams" wide>
      <TeamListEditor teams={teams} onChange={setTeams} />
      {removed.length > 0 && (
        <p className="mt-4 rounded-lg border border-bad/30 bg-bad/10 px-3 py-2 text-sm text-bad">
          Saving removes {removed.map((t) => `${t.name} (${t.score} pts)`).join(", ")} from the scoreboard. Their score history
          stays in the game record.
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant={removed.length > 0 ? "danger" : "primary"} disabled={blank || teams.length < LIMITS.minTeams} onClick={save}>
          {removed.length > 0 ? `Save and remove ${removed.length}` : "Save teams"}
        </Button>
      </div>
    </Dialog>
  );
}

export function GameSettingsDialog({ live, send, onClose }: { live: OperatorSnapshot; send: Send; onClose: () => void }) {
  const [name, setName] = useState(live.game.name);
  const [settings, setSettings] = useState<GameSettings>(live.game.settings);
  return (
    <Dialog open onClose={onClose} title="Game settings" wide>
      <div className="flex flex-col gap-6">
        <Field label="Game name">
          <Input value={name} maxLength={LIMITS.nameMax} onChange={(e) => setName(e.target.value)} />
        </Field>
        <SettingsFields value={settings} onChange={setSettings} />
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          disabled={name.trim() === ""}
          onClick={() => {
            if (name.trim() !== live.game.name) send({ type: "renameGame", name: name.trim() });
            if (JSON.stringify(settings) !== JSON.stringify(live.game.settings)) send({ type: "updateSettings", settings });
            onClose();
          }}
        >
          Save settings
        </Button>
      </div>
    </Dialog>
  );
}

export function RoundDialog({ live, send, onClose }: { live: OperatorSnapshot; send: Send; onClose: () => void }) {
  const [current, setCurrent] = useState(live.game.roundName ?? "");
  const [next, setNext] = useState("");
  return (
    <Dialog open onClose={onClose} title={`Round ${live.game.currentRound}`}>
      <div className="flex flex-col gap-5">
        <Field label="Name of this round" hint="Optional. Shown on the audience display.">
          <div className="flex gap-2">
            <Input value={current} maxLength={LIMITS.nameMax} placeholder={`Round ${live.game.currentRound}`} onChange={(e) => setCurrent(e.target.value)} />
            <Button
              disabled={current.trim() === (live.game.roundName ?? "")}
              onClick={() => {
                send({ type: "renameRound", name: current.trim() });
                onClose();
              }}
            >
              Rename
            </Button>
          </div>
        </Field>
        <div className="border-t border-line pt-5">
          <Field label={`Start round ${live.game.currentRound + 1}`} hint="Scores carry over. Each round's points are kept separately in the history.">
            <Input value={next} maxLength={LIMITS.nameMax} placeholder="Name of the next round (optional)" onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Button
            variant="primary"
            className="mt-3 w-full"
            onClick={() => {
              send({ type: "nextRound", name: next.trim() || undefined });
              onClose();
            }}
          >
            Start round {live.game.currentRound + 1}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function TimerDialog({
  timer,
  clockOffset,
  send,
  onClose,
}: {
  timer: TimerState | null;
  clockOffset: number;
  send: Send;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<TimerState["mode"]>(timer?.mode ?? "countdown");
  const initial = timer?.durationMs ?? 60_000;
  const [minutes, setMinutes] = useState(String(Math.floor(initial / 60_000)));
  const [seconds, setSeconds] = useState(String(Math.floor((initial % 60_000) / 1000)));
  const durationMs = (Math.max(0, Math.floor(Number(minutes) || 0)) * 60 + Math.max(0, Math.floor(Number(seconds) || 0))) * 1000;
  const validSet = mode === "stopwatch" || (durationMs > 0 && durationMs <= 24 * 3600_000);

  return (
    <Dialog open onClose={onClose} title="Timer">
      {timer && (
        <div className="mb-6 flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3">
          <TimerClock timer={timer} clockOffset={clockOffset} className="font-score text-5xl font-bold" />
          <div className="flex gap-2">
            {timer.running ? (
              <Button onClick={() => send({ type: "timerPause" })}>
                <Pause size={16} /> Pause
              </Button>
            ) : (
              <Button variant="primary" onClick={() => send({ type: "timerStart" })}>
                <Play size={16} /> Start
              </Button>
            )}
            <Button aria-label="Reset timer" onClick={() => send({ type: "timerReset" })}>
              <RotateCcw size={16} />
            </Button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {(["countdown", "stopwatch"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            className={`h-11 rounded-lg border text-sm font-medium capitalize ${mode === m ? "border-accent bg-accent/10 text-accent" : "border-line bg-bg text-muted"}`}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      {mode === "countdown" && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Field label="Minutes">
            <Input type="number" min={0} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </Field>
          <Field label="Seconds">
            <Input type="number" min={0} max={59} value={seconds} onChange={(e) => setSeconds(e.target.value)} />
          </Field>
        </div>
      )}
      <p className="mt-4 text-xs text-muted">
        The timer appears on the audience display when &ldquo;Show timer on display&rdquo; is on in game settings.
      </p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button
          variant={timer ? "secondary" : "primary"}
          disabled={!validSet}
          onClick={() => send({ type: "timerSet", mode, durationMs: mode === "countdown" ? durationMs : 0 })}
        >
          {timer ? "Replace timer" : "Set timer"}
        </Button>
      </div>
    </Dialog>
  );
}
