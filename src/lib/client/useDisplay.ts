"use client";

import { useEffect, useRef, useState } from "react";
import { revealedCount } from "../shared/ranking";
import { resolveEntrance, type DisplayPayload, type EntranceId } from "../shared/types";

export type DisplayConnection = "connecting" | "ok" | "lost" | "invalid";

export type DisplayState = {
  payload: DisplayPayload | null;
  /**
   * True when this payload is a live change the audience should see roll.
   * False for the first load and for catch-up after a gap, which snap.
   */
  live: boolean;
  /** Increments with every accepted payload. */
  rev: number;
  /** Net score change per team in this payload; empty unless it is a live change. */
  changes: { teamId: string; delta: number }[];
  /**
   * Teams making an entrance: a new scoreboard, a team added live, or a replay
   * asked for by the operator. Never set on first load or after a gap.
   */
  entrances: Entrance[];
  /** The `rev` at which `entrances` was last set. */
  entranceRev: number;
  /**
   * The `rev` at which the winner reveal should play: the moment the host
   * reveals the last team, or replays the result. Zero on a plain load, so a
   * reload shows the result without replaying the celebration.
   */
  revealRev: number;
};

export type Entrance = { teamId: string; effect: Exclude<EntranceId, "random">; delayMs: number };
const ENTRANCE_STAGGER_MS = 380;

const FAST_MS = 800; // game in progress
const CALM_MS = 2000; // game in progress but nothing has changed for a while
const SLOW_MS = 4000; // no game, or the game has finished
const CALM_AFTER_MS = 15 * 60_000;
/** A game left running with nothing happening (e.g. overnight) is checked rarely. */
const DORMANT_AFTER_MS = 2 * 3600_000;
const DORMANT_MS = 15_000;
const HEARTBEAT_MS = 15_000;
/** A poll arriving this much later than planned means we missed changes: catch up without animating. */
const LATE_MS = 4000;

function clientId(): string {
  try {
    const existing = sessionStorage.getItem("sc-display-id");
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem("sc-display-id", id);
    return id;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

/**
 * Keeps the audience display in sync by polling a tiny endpoint. The server
 * answers "nothing changed" (204) almost every time, so this stays cheap; when
 * the connection drops the last scores stay on screen and polling continues
 * until it recovers.
 */
export function useDisplay(token: string) {
  const [state, setState] = useState<DisplayState>({ payload: null, live: false, rev: 0, changes: [], entrances: [], entranceRev: 0, revealRev: 0 });
  const [connection, setConnection] = useState<DisplayConnection>("connecting");
  const [clockOffset, setClockOffset] = useState(0);
  const current = useRef<DisplayPayload | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tag: string | null = null;
    let lastOk = 0;
    let lastChange = Date.now();
    let lastBeat = 0;
    let failures = 0;
    let planned = 0;
    let inFlight = false;
    const id = clientId();

    const schedule = (ms: number) => {
      planned = ms;
      if (!stopped) timer = setTimeout(poll, ms);
    };

    async function poll() {
      if (inFlight) return; // never run two polling loops
      inFlight = true;
      try {
        await pollOnce();
      } finally {
        inFlight = false;
      }
    }

    async function pollOnce() {
      const started = Date.now();
      const params = new URLSearchParams();
      if (tag) params.set("tag", tag);
      if (started - lastBeat > HEARTBEAT_MS) params.set("hb", id);
      try {
        const res = await fetch(`/api/display/${encodeURIComponent(token)}?${params}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (stopped) return;
        if (res.status === 404) {
          setConnection("invalid");
          schedule(15_000);
          return;
        }
        if (!res.ok && res.status !== 204) throw new Error(String(res.status));
        const finished = Date.now();
        if (params.has("hb")) lastBeat = started;

        if (res.status === 200) {
          const body = (await res.json()) as { tag: string; payload: DisplayPayload };
          const prev = current.current;
          // Never step back to an older version of the same game.
          const older =
            prev?.state === "game" &&
            body.payload.state === "game" &&
            prev.game.id === body.payload.game.id &&
            body.payload.game.version < prev.game.version;
          if (older) {
            schedule(FAST_MS);
            return;
          }
          const sameGame =
            prev?.state === "game" && body.payload.state === "game" && prev.game.id === body.payload.game.id;
          const fresh = failures === 0 && lastOk > 0 && finished - lastOk < planned + LATE_MS;
          const live = sameGame && fresh;
          let entrances: Entrance[] = [];
          if (prev && fresh && body.payload.state === "game" && body.payload.game.status === "live") {
            const next = body.payload;
            const everyone =
              prev.state !== "game" || prev.game.id !== next.game.id || next.game.introSeq > prev.game.introSeq;
            const known = new Set(prev.state === "game" ? prev.teams.map((t) => t.id) : []);
            entrances = next.teams
              .filter((t) => everyone || !known.has(t.id))
              .map((t, i) => ({ teamId: t.id, effect: resolveEntrance(t.entrance, t.id), delayMs: i * ENTRANCE_STAGGER_MS }));
          }
          // The winner reveal: the host just revealed the last team, or replayed the result.
          // While places are still being counted up there is no winner on screen yet.
          let reveal = false;
          const allOut = (p: Extract<DisplayPayload, { state: "game" }>) => revealedCount(p.game, p.teams.length) >= p.teams.length;
          if (
            prev?.state === "game" &&
            fresh &&
            body.payload.state === "game" &&
            body.payload.game.status === "finished" &&
            allOut(body.payload)
          ) {
            const next = body.payload;
            const sameGame = prev.game.id === next.game.id;
            reveal = !sameGame || prev.game.status === "live" || !allOut(prev) || next.game.introSeq > prev.game.introSeq;
            // A different, older result put back on screen counts too; a different game
            // appearing because the display just connected does not (prev would be null).
          }
          const changes: DisplayState["changes"] = [];
          if (live && prev?.state === "game" && body.payload.state === "game" && body.payload.game.status === "live") {
            const before = new Map(prev.teams.map((t) => [t.id, t.score]));
            for (const t of body.payload.teams) {
              const old = before.get(t.id);
              if (old !== undefined && old !== t.score) changes.push({ teamId: t.id, delta: t.score - old });
            }
          }
          tag = body.tag;
          current.current = body.payload;
          lastChange = finished;
          setClockOffset(body.payload.serverNow - (started + finished) / 2);
          setState((s) => ({
            payload: body.payload,
            live,
            rev: s.rev + 1,
            changes,
            entrances: entrances.length ? entrances : s.entrances,
            entranceRev: entrances.length ? s.rev + 1 : s.entranceRev,
            revealRev: reveal ? s.rev + 1 : s.revealRev,
          }));
        } else {
          const serverNow = Number(res.headers.get("X-Server-Now"));
          if (serverNow) setClockOffset(serverNow - (started + finished) / 2);
        }
        failures = 0;
        lastOk = finished;
        setConnection("ok");
      } catch {
        if (stopped) return;
        failures += 1;
        if (failures >= 2) setConnection("lost");
        schedule(Math.min(1000 * failures, 3000));
        return;
      }
      const p = current.current;
      const inPlay = p?.state === "game" && p.game.status === "live";
      const quietFor = Date.now() - lastChange;
      schedule(!inPlay ? SLOW_MS : quietFor > DORMANT_AFTER_MS ? DORMANT_MS : quietFor > CALM_AFTER_MS ? CALM_MS : FAST_MS);
    }

    void poll();
    // Come back promptly when the screen wakes or the network returns.
    const kick = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (inFlight) return;
      clearTimeout(timer);
      void poll();
    };
    document.addEventListener("visibilitychange", kick);
    window.addEventListener("online", kick);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", kick);
      window.removeEventListener("online", kick);
    };
  }, [token]);

  return { ...state, connection, clockOffset };
}
