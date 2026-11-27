"use client";

import { useEffect, useState } from "react";
import { formatClock, timerDisplayMs } from "@/lib/shared/ranking";
import type { TimerState } from "@/lib/shared/types";

/**
 * What the shared timer shows right now, in milliseconds. Devices rarely agree
 * on the time, so the caller passes the measured difference between the server
 * clock and this device.
 */
export function useTimerMs(timer: TimerState, clockOffset: number): number {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now() + clockOffset);
    tick();
    if (!timer.running) return;
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [timer, clockOffset]);
  return timerDisplayMs(timer, now ?? timer.startedAt ?? 0);
}

/** Renders the shared timer as plain text. */
export function TimerClock({ timer, clockOffset, className = "" }: { timer: TimerState; clockOffset: number; className?: string }) {
  const ms = useTimerMs(timer, clockOffset);
  const done = timer.mode === "countdown" && ms <= 0;
  return (
    <span className={`tabular-nums ${done ? "text-bad" : ""} ${className}`}>
      {formatClock(ms, timer.mode === "countdown" ? "ceil" : "floor")}
    </span>
  );
}
