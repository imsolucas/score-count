"use client";

import { useRef, useState } from "react";
import { Reorder, useDragControls } from "motion/react";
import { GripVertical, ImagePlus, Plus, Trash2, Volume2, X } from "lucide-react";
import { ENTRANCES, LIMITS, TEAM_COLORS, resolveEntrance, type EntranceId } from "@/lib/shared/types";
import { playEntrance, unlockSound } from "@/lib/client/sound";
import { Button, Input } from "./ui";

export type EditableTeam = {
  key: string;
  name: string;
  color: string;
  logo?: string | null;
  logoUrl?: string | null;
  entrance?: EntranceId;
};

/** Shrinks an image file to a small square-ish PNG/WebP data URL in the browser. */
export async function fileToLogo(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 256;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = canvas.toDataURL("image/webp", 0.85);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Team colour"
        className="h-11 w-11 shrink-0 rounded-lg border border-line"
        style={{ background: value }}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <>
          <button type="button" aria-label="Close colour picker" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-12 z-20 w-56 rounded-xl border-[3px] border-ink bg-panel p-3 shadow-pop-md">
            <div className="grid grid-cols-6 gap-2">
              {TEAM_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Colour ${c}`}
                  className={`h-7 w-7 rounded-md ${c === value ? "ring-2 ring-white ring-offset-2 ring-offset-panel-2" : ""}`}
                  style={{ background: c }}
                  onClick={() => {
                    onChange(c);
                    setOpen(false);
                  }}
                />
              ))}
            </div>
            <label className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
              Custom
              <input
                type="color"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                className="h-7 w-16 cursor-pointer rounded border border-line bg-transparent"
              />
            </label>
          </div>
        </>
      )}
    </div>
  );
}

function Row({
  team,
  canRemove,
  allowLogo,
  allowEntrance,
  onChange,
  onRemove,
}: {
  team: EditableTeam;
  canRemove: boolean;
  allowLogo: boolean;
  allowEntrance: boolean;
  onChange: (patch: Partial<EditableTeam>) => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  const fileRef = useRef<HTMLInputElement>(null);
  const logoSrc = team.logo ?? team.logoUrl ?? null;
  return (
    <Reorder.Item
      value={team}
      dragListener={false}
      dragControls={controls}
      className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2 p-2 sm:flex-nowrap"
    >
      <button
        type="button"
        aria-label="Drag to reorder"
        className="flex h-11 w-8 shrink-0 cursor-grab touch-none items-center justify-center text-muted active:cursor-grabbing"
        onPointerDown={(e) => controls.start(e)}
      >
        <GripVertical size={18} />
      </button>
      <ColorPicker value={team.color} onChange={(color) => onChange({ color })} />
      <Input
        className="min-w-32 flex-1"
        value={team.name}
        maxLength={LIMITS.nameMax}
        placeholder="Team name"
        aria-label="Team name"
        onChange={(e) => onChange({ name: e.target.value })}
      />
      {allowEntrance && (
        <select
          aria-label={`Entrance effect for ${team.name || "team"}`}
          title="How this team arrives on the big screen"
          value={team.entrance ?? "random"}
          onChange={(e) => onChange({ entrance: e.target.value as EntranceId })}
          className="h-11 w-36 shrink-0 rounded-lg border-2 border-ink bg-panel px-2 text-sm font-bold text-text"
        >
          {ENTRANCES.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
      )}
      {allowEntrance && (
        <Button
          variant="ghost"
          className="w-11 px-0"
          aria-label={`Hear the entrance sound for ${team.name || "team"}`}
          title="Hear this entrance sound"
          onClick={async () => {
            if (await unlockSound()) playEntrance(resolveEntrance(team.entrance ?? "random", team.key));
          }}
        >
          <Volume2 size={18} />
        </Button>
      )}
      {allowLogo && (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onChange({ logo: await fileToLogo(file), logoUrl: null });
            }}
          />
          {logoSrc ? (
            <span className="relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={logoSrc} alt="" className="h-11 w-11 rounded-lg border border-line bg-bg object-contain" />
              <button
                type="button"
                aria-label="Remove logo"
                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-panel-3 text-muted hover:text-text"
                onClick={() => onChange({ logo: null, logoUrl: null })}
              >
                <X size={12} />
              </button>
            </span>
          ) : (
            <Button variant="ghost" size="icon" aria-label="Add logo" title="Add logo" onClick={() => fileRef.current?.click()}>
              <ImagePlus size={18} />
            </Button>
          )}
        </>
      )}
      <Button variant="ghost" size="icon" aria-label={`Remove ${team.name || "team"}`} disabled={!canRemove} onClick={onRemove}>
        <Trash2 size={18} />
      </Button>
    </Reorder.Item>
  );
}

/** Add, remove, rename, recolour and drag-reorder a list of teams. */
export function TeamListEditor({
  teams,
  onChange,
  allowLogo = true,
  allowEntrance = true,
}: {
  teams: EditableTeam[];
  onChange: (teams: EditableTeam[]) => void;
  allowLogo?: boolean;
  allowEntrance?: boolean;
}) {
  const add = () => {
    const used = new Set(teams.map((t) => t.color));
    const color = TEAM_COLORS.find((c) => !used.has(c)) ?? TEAM_COLORS[teams.length % TEAM_COLORS.length];
    onChange([...teams, { key: crypto.randomUUID(), name: `Team ${teams.length + 1}`, color }]);
  };
  return (
    <div className="flex flex-col gap-2">
      <Reorder.Group axis="y" values={teams} onReorder={onChange} className="flex flex-col gap-2">
        {teams.map((t) => (
          <Row
            key={t.key}
            team={t}
            allowLogo={allowLogo}
            allowEntrance={allowEntrance}
            canRemove={teams.length > LIMITS.minTeams}
            onChange={(patch) => onChange(teams.map((x) => (x.key === t.key ? { ...x, ...patch } : x)))}
            onRemove={() => onChange(teams.filter((x) => x.key !== t.key))}
          />
        ))}
      </Reorder.Group>
      <Button variant="secondary" className="self-start" disabled={teams.length >= LIMITS.maxTeams} onClick={add}>
        <Plus size={16} /> Add team
      </Button>
    </div>
  );
}
