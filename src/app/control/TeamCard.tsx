"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { ordinal, signed } from "@/lib/client/api";
import { LIMITS, type GameSettings, type TeamView } from "@/lib/shared/types";
import { Input } from "@/components/ui";

export function TeamCard({
  team,
  settings,
  isLeader,
  onAdjust,
}: {
  team: TeamView;
  settings: GameSettings;
  isLeader: boolean;
  onAdjust: (delta: number, note?: string) => void;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const parsed = Math.floor(Math.abs(Number(amount)));
  const customValid = amount.trim() !== "" && Number.isFinite(parsed) && parsed > 0 && parsed <= LIMITS.maxDelta;

  const applyCustom = (sign: 1 | -1) => {
    if (!customValid) return;
    onAdjust(sign * parsed, note.trim() || undefined);
    setAmount("");
    setNote("");
  };

  const plus = settings.quickValues.filter((v) => v > 0);
  const minus = settings.quickValues.filter((v) => v < 0);

  return (
    <article
      data-testid="team-card"
      data-team={team.name}
      className="flex flex-col overflow-hidden rounded-2xl border border-line bg-panel"
      style={isLeader ? { borderColor: team.color } : undefined}
    >
      <div className="h-1.5" style={{ background: team.color }} />
      <div className="flex flex-1 flex-col gap-4 p-4">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-lg font-semibold leading-tight">{team.name}</h3>
            <p className="text-xs text-muted">
              {ordinal(team.rank)}
              {isLeader ? " · leading" : ""}
            </p>
          </div>
          <output data-testid="team-score" className="font-score text-6xl font-bold leading-none tabular-nums">
            {team.score}
          </output>
        </header>

        {[plus, minus].map(
          (row, i) =>
            row.length > 0 && (
              <div key={i} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(row.length, 4)}, minmax(0, 1fr))` }}>
                {row.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-label={`${v > 0 ? "Add" : "Deduct"} ${Math.abs(v)} ${v > 0 ? "to" : "from"} ${team.name}`}
                    className={`h-14 select-none rounded-xl text-xl font-bold tabular-nums transition active:scale-95 ${
                      v > 0 ? "bg-good/15 text-good hover:bg-good/25" : "bg-bad/15 text-bad hover:bg-bad/25"
                    }`}
                    onClick={() => onAdjust(v)}
                  >
                    {signed(v)}
                  </button>
                ))}
              </div>
            ),
        )}

        <form
          className="mt-auto flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            applyCustom(1);
          }}
        >
          <div className="flex gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder="Custom"
              aria-label={`Custom amount for ${team.name}`}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <button
              type="button"
              aria-label={`Deduct custom amount from ${team.name}`}
              disabled={!customValid}
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-lg bg-bad/15 text-bad hover:bg-bad/25 disabled:opacity-30"
              onClick={() => applyCustom(-1)}
            >
              <Minus size={18} />
            </button>
            <button
              type="submit"
              aria-label={`Add custom amount to ${team.name}`}
              disabled={!customValid}
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-lg bg-good/15 text-good hover:bg-good/25 disabled:opacity-30"
            >
              <Plus size={18} />
            </button>
          </div>
          {amount.trim() !== "" && (
            <Input
              placeholder="Note (optional), e.g. bonus round"
              aria-label="Note for this adjustment"
              maxLength={LIMITS.noteMax}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </form>
      </div>
    </article>
  );
}
