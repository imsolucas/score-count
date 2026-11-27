"use client";

import { useState } from "react";
import { Crown, Minus, Plus } from "lucide-react";
import { ordinal } from "@/lib/client/api";
import { LIMITS, type GameSettings, type TeamView } from "@/lib/shared/types";
import { Input } from "@/components/ui";

export function TeamCard({
  team,
  settings,
  isLeader,
  placeLabel,
  onAdjust,
}: {
  team: TeamView;
  settings: GameSettings;
  isLeader: boolean;
  /** Shown instead of the place while places mean nothing yet (everyone level). */
  placeLabel?: string;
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
      className="flex flex-col overflow-hidden rounded-2xl border-[3px] border-ink bg-panel shadow-[4px_4px_0_var(--color-ink)]"
    >
      {/* The only place the team colour appears: scores stay ink on paper. */}
      <div className="h-3 border-b-[3px] border-ink" style={{ background: team.color }} />
      <div className="flex flex-1 flex-col gap-4 p-4">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="line-clamp-2 text-lg font-black leading-tight [overflow-wrap:anywhere]">{team.name}</h3>
            <p
              className={`mt-1 inline-flex items-center gap-1 text-xs font-extrabold ${isLeader ? "rounded-full border-2 border-ink bg-accent px-2 py-px text-ink" : "text-muted"}`}
            >
              {isLeader && <Crown size={12} fill="currentColor" />}
              {placeLabel ?? ordinal(team.rank)}
              {isLeader ? " · leading" : ""}
            </p>
          </div>
          <output data-testid="team-score" className="shrink-0 pt-1 font-score text-6xl leading-none">
            {team.score}
          </output>
        </header>

        {[plus, minus].map(
          (row, i) =>
            row.length > 0 && (
              <div key={i} className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${Math.min(row.length, 4)}, minmax(0, 1fr))` }}>
                {row.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-label={`${v > 0 ? "Add" : "Deduct"} ${Math.abs(v)} ${v > 0 ? "to" : "from"} ${team.name}`}
                    // Add is filled, subtract is hollow: told apart by fill, sign and row, not by hue alone.
                    className={`h-15 select-none rounded-xl border-[3px] pt-1 font-display text-3xl leading-none transition-[transform,box-shadow] duration-75 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none ${
                      v > 0
                        ? "border-ink bg-add text-paper shadow-pop-sm hover:brightness-110"
                        : "border-subtract bg-paper text-subtract shadow-[3px_3px_0_var(--color-subtract)] hover:bg-panel-2"
                    }`}
                    onClick={() => onAdjust(v)}
                  >
                    <span className="mr-0.5 font-sans text-[0.72em] font-black">{v > 0 ? "+" : "−"}</span>
                    {Math.abs(v)}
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
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-lg border-[3px] border-subtract bg-paper text-subtract shadow-[3px_3px_0_var(--color-subtract)] active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:border-dashed disabled:border-ink-soft disabled:bg-cloud disabled:text-muted disabled:shadow-none"
              onClick={() => applyCustom(-1)}
            >
              <Minus size={18} strokeWidth={3.2} />
            </button>
            <button
              type="submit"
              aria-label={`Add custom amount to ${team.name}`}
              disabled={!customValid}
              className="flex h-11 w-12 shrink-0 items-center justify-center rounded-lg border-[3px] border-ink bg-add text-paper shadow-pop-sm active:translate-x-[3px] active:translate-y-[3px] active:shadow-none disabled:border-dashed disabled:border-ink-soft disabled:bg-cloud disabled:text-muted disabled:shadow-none"
            >
              <Plus size={18} strokeWidth={3.2} />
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
