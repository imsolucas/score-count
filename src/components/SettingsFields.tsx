"use client";

import { useState } from "react";
import type { GameSettings } from "@/lib/shared/types";
import { Field, Input, Toggle } from "./ui";

function parseQuickValues(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 8) return null;
  const nums = parts.map((p) => Number(p.replace("−", "-")));
  return nums.every((n) => Number.isInteger(n) && n !== 0 && Math.abs(n) <= 1_000_000) ? nums : null;
}

/** Scoring and display options shared by game setup, live settings and defaults. */
export function SettingsFields({ value, onChange }: { value: GameSettings; onChange: (s: GameSettings) => void }) {
  const [quickText, setQuickText] = useState(value.quickValues.join(", "));
  const quickValid = parseQuickValues(quickText) !== null;
  const set = <K extends keyof GameSettings>(key: K, v: GameSettings[K]) => onChange({ ...value, [key]: v });

  return (
    <div className="grid gap-x-10 gap-y-5 md:grid-cols-2">
      <div className="flex flex-col gap-5">
        <Field
          label="Quick score buttons"
          hint={quickValid ? "Up to 8 whole numbers, separated by commas. Use negatives for deductions." : "Enter 1–8 non-zero whole numbers, e.g. 1, 5, 10, -1, -5"}
        >
          <Input
            value={quickText}
            aria-invalid={!quickValid}
            className={quickValid ? "" : "border-bad"}
            onChange={(e) => {
              setQuickText(e.target.value);
              const parsed = parseQuickValues(e.target.value);
              if (parsed) set("quickValues", parsed);
            }}
          />
        </Field>
        <Field label="Who wins?">
          <div className="grid grid-cols-2 gap-2">
            {(["highest", "lowest"] as const).map((rule) => (
              <button
                key={rule}
                type="button"
                aria-pressed={value.winRule === rule}
                className={`h-11 rounded-lg border-2 border-ink text-sm font-extrabold transition ${value.winRule === rule ? "bg-accent text-accent-ink" : "bg-panel text-muted hover:text-text"}`}
                onClick={() => set("winRule", rule)}
              >
                {rule === "highest" ? "Highest score" : "Lowest score"}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Confirm deductions of at least" hint="Asks before taking away this many points in one go. 0 turns it off.">
          <Input
            type="number"
            min={0}
            value={value.confirmDeductionAt}
            onChange={(e) => set("confirmDeductionAt", Math.max(0, Math.floor(Number(e.target.value) || 0)))}
          />
        </Field>
      </div>
      <div className="flex flex-col divide-y divide-line">
        <Toggle label="Allow negative scores" hint="When off, a score never drops below zero." checked={value.allowNegative} onChange={(v) => set("allowNegative", v)} />
        <Toggle label="Highlight the leader" hint="Turn off to keep the audience in suspense." checked={value.showLeader} onChange={(v) => set("showLeader", v)} />
        <Toggle label="Show rankings" hint="1st, 2nd, 3rd badges on the audience display." checked={value.showRanks} onChange={(v) => set("showRanks", v)} />
        <Toggle label="Animations" hint="Slot-machine score roll and winner celebration." checked={value.animations} onChange={(v) => set("animations", v)} />
        <Toggle
          label="Sound on the big screen"
          hint="Reel ticks and a chime when points go up, a bonk when they go down, a fanfare for a new leader and the winner."
          checked={value.sound}
          onChange={(v) => set("sound", v)}
        />
        <Toggle label="Show timer on display" hint="Countdown or stopwatch, controlled from the operator panel." checked={value.showTimer} onChange={(v) => set("showTimer", v)} />
      </div>
    </div>
  );
}
