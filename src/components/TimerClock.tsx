"use client";

import { useEffect, useState } from "react";
import { formatClock, timerDisplayMs } from "@/lib/shared/ranking";
import type { TimerState } from "@/lib/shared/types";

/**
 * Renders the shared timer. Devices rarely agree on the time, so the caller
 * passes the measured difference between the server clock and this device.
 */
export function TimerClock({ timer, clockOffset, className = "" }: { timer: TimerState; clockOffset: number; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now() + clockOffset);
    tick();
    if (!timer.running) return;
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [timer, clockOffset]);

  const ms = timerDisplayMs(timer, now ?? timer.startedAt ?? 0);
  const done = timer.mode === "countdown" && ms <= 0;
  return (
    <span className={`tabular-nums ${done ? "text-bad" : ""} ${className}`}>
      {formatClock(ms, timer.mode === "countdown" ? "ceil" : "floor")}
    </span>
  );
}
