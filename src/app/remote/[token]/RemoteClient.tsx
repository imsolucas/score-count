"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { Redo2, Smartphone, Undo2, Wifi, WifiOff } from "lucide-react";
import { useLiveGame } from "@/lib/client/useLiveGame";
import { leaderId, placesMeaningful } from "@/lib/shared/ranking";
import { TeamCard } from "@/app/control/TeamCard";
import { Button, ConfirmDialog } from "@/components/ui";

function Message({ title, text }: { title: string; text: string }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl border-[3px] border-ink bg-hero-red text-paper shadow-pop-sm">
        <Smartphone size={22} />
      </span>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="max-w-xs text-sm text-muted">{text}</p>
    </main>
  );
}

/**
 * Phone-sized remote control, opened from the QR code. It can add and deduct
 * points and undo; everything else stays with the signed-in organiser.
 */
export function RemoteClient() {
  const { token } = useParams<{ token: string }>();
  const { live, loaded, pendingCount, offline, invalidLink, error, clearError, send } = useLiveGame(token);
  const [confirmDeduct, setConfirmDeduct] = useState<{ teamId: string; name: string; delta: number; note?: string } | null>(null);

  if (invalidLink) {
    return <Message title="This remote link no longer works" text="Ask the organiser for the current QR code from the Connect button." />;
  }
  if (!loaded && !live) return <Message title="Score Count remote" text={offline ? "No connection. Retrying…" : "Connecting…"} />;
  if (!live) return <Message title="Nothing to score yet" text="This page will switch on by itself when the organiser starts a scoreboard." />;
  if (live.game.status === "finished") {
    return <Message title="This scoreboard has finished" text="This page will switch on again when the organiser starts a new one." />;
  }

  const { game, teams } = live;
  const leader = game.settings.showLeader ? leaderId(teams, game.settings.winRule) : null;
  const adjust = (teamId: string, name: string, delta: number, note?: string) => {
    const threshold = game.settings.confirmDeductionAt;
    if (delta < 0 && threshold > 0 && Math.abs(delta) >= threshold) setConfirmDeduct({ teamId, name, delta, note });
    else send({ type: "adjust", teamId, delta, note });
  };

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b-[3px] border-ink bg-accent px-4 py-3">
        <h1 className="truncate pt-0.5 font-display text-2xl uppercase leading-none">{game.name}</h1>
        <p className={`flex w-fit items-center gap-1.5 text-xs font-extrabold ${offline ? "rounded-full border-2 border-ink bg-paper px-2 text-bad" : "text-ink"}`} role="status" data-testid="connection-status">
          {offline ? <WifiOff size={12} /> : <Wifi size={12} />}
          {offline ? `Connection lost · retrying${pendingCount ? ` · ${pendingCount} waiting` : ""}` : "Remote control · connected"}
        </p>
        {error && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-3 rounded-lg border-2 border-ink bg-paper px-3 py-2 text-sm font-bold text-bad">
            {error}
            <button type="button" className="underline" onClick={clearError}>
              Dismiss
            </button>
          </div>
        )}
      </header>

      <main className="grid flex-1 content-start gap-3 p-3 pb-24" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 17rem), 1fr))" }}>
        {teams.map((t) => (
          <TeamCard
              placeLabel={levelLabel(teams)} key={t.id} team={t} settings={game.settings} isLeader={leader === t.id} onAdjust={(d, note) => adjust(t.id, t.name, d, note)} />
        ))}
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-2 gap-2 border-t-[3px] border-ink bg-bg p-3">
        <Button size="lg" disabled={!live.canUndo && pendingCount === 0} onClick={() => send({ type: "undo" })}>
          <Undo2 size={18} /> Undo
        </Button>
        <Button size="lg" disabled={!live.canRedo} onClick={() => send({ type: "redo" })}>
          <Redo2 size={18} /> Redo
        </Button>
      </footer>

      <ConfirmDialog
        open={confirmDeduct !== null}
        title="Confirm deduction"
        message={confirmDeduct ? `Take ${Math.abs(confirmDeduct.delta)} points from ${confirmDeduct.name}?` : ""}
        confirmLabel={confirmDeduct ? `Deduct ${Math.abs(confirmDeduct.delta)}` : "Deduct"}
        onConfirm={() => confirmDeduct && send({ type: "adjust", teamId: confirmDeduct.teamId, delta: confirmDeduct.delta, note: confirmDeduct.note })}
        onClose={() => setConfirmDeduct(null)}
      />
    </div>
  );
}

/** While every team is level there are no places, so say why instead of "1st" for everyone. */
function levelLabel(teams: { score: number }[]): string | undefined {
  if (placesMeaningful(teams)) return undefined;
  return teams.every((t) => t.score === 0) ? "No points yet" : "All level";
}
