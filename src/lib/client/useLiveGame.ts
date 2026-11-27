"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiFailure, api } from "./api";
import { rankTeams } from "../shared/ranking";
import type { Command, OperatorSnapshot } from "../shared/types";

type Pending = { id: string; command: Command };

const POLL_MS = 2500;
const MAX_SERVER_RETRIES = 5;

/**
 * Operator-side state for the live game.
 *
 * Commands go through a strictly ordered queue. Each carries an id, so a
 * command that is retried after a dropped connection is applied only once.
 * Score changes show immediately (optimistically) while they are in flight.
 */
export function useLiveGame(remoteToken?: string) {
  // With a remote-control link the same queue talks to the remote endpoints.
  const stateUrl = remoteToken ? `/api/remote/${encodeURIComponent(remoteToken)}` : "/api/games/live";
  const [live, setLive] = useState<OperatorSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [offline, setOffline] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  /** The remote-control link was replaced or mistyped. */
  const [invalidLink, setInvalidLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Server clock minus this device's clock, for the shared timer. */
  const [clockOffset, setClockOffset] = useState(0);

  const queue = useRef<Pending[]>([]);
  const working = useRef(false);
  const liveRef = useRef<OperatorSnapshot | null>(null);

  const accept = useCallback((snap: OperatorSnapshot | null) => {
    const cur = liveRef.current;
    // Never let a slower, older response overwrite newer state.
    if (snap && cur && snap.game.id === cur.game.id && snap.game.version < cur.game.version) return;
    liveRef.current = snap;
    setLive(snap);
    if (snap) setClockOffset(snap.serverNow - Date.now());
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await api<{ live: OperatorSnapshot | null; lastFinished?: OperatorSnapshot | null }>(stateUrl);
      if (queue.current.length > 0) return;
      // With nothing running, the operator panel shows the most recent result
      // (the remote-control endpoint never sends one).
      const next = res.live ?? res.lastFinished ?? null;
      if (next || liveRef.current?.game.status !== "finished") accept(next);
      setOffline(false);
      setLoaded(true);
    } catch (err) {
      if (err instanceof ApiFailure && err.status === 401) setUnauthorized(true);
      else if (err instanceof ApiFailure && err.code === "bad_token") setInvalidLink(true);
      else if (err instanceof ApiFailure && err.transient) setOffline(true);
      else setLoaded(true);
    }
  }, [accept, stateUrl]);

  // The queue keeps draining even while this page is in the background, so a
  // change made just before navigating away is still delivered.
  const drain = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    let delay = 500;
    let serverErrors = 0;
    while (queue.current.length > 0) {
      const head = queue.current[0];
      const gameId = liveRef.current?.game.id;
      if (!gameId) {
        queue.current = [];
        break;
      }
      try {
        const snap = await api<OperatorSnapshot>(remoteToken ? `${stateUrl}/commands` : `/api/games/${gameId}/commands`, {
          method: "POST",
          body: remoteToken ? { gameId, commandId: head.id, command: head.command } : { commandId: head.id, command: head.command },
        });
        queue.current = queue.current.slice(1);
        accept(snap);
        setOffline(false);
        delay = 500;
        serverErrors = 0;
      } catch (err) {
        const failure = err instanceof ApiFailure ? err : null;
        if (failure && !failure.network) serverErrors += 1;
        // No answer at all: retry for as long as it takes. A server error:
        // retry a few times, then give up instead of blocking the queue forever.
        if (failure?.network || (failure?.transient && serverErrors <= MAX_SERVER_RETRIES)) {
          setOffline(true);
          await new Promise((r) => setTimeout(r, delay));
          delay = Math.min(delay * 2, 4000);
          continue;
        }
        // Rejected by the server: drop everything queued behind it and resync.
        queue.current = [];
        setOffline(false);
        if (failure?.status === 401) setUnauthorized(true);
        else if (failure?.code === "bad_token") setInvalidLink(true);
        else setError(err instanceof Error ? err.message : "Command failed");
      }
      setPending([...queue.current]);
    }
    working.current = false;
    setPending([]);
    void refresh();
  }, [accept, refresh, remoteToken, stateUrl]);

  const send = useCallback(
    (command: Command) => {
      queue.current = [...queue.current, { id: crypto.randomUUID(), command }];
      setPending([...queue.current]);
      void drain();
    },
    [drain],
  );

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && queue.current.length === 0) void refresh();
    }, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);

  /** Server state with queued score changes applied on top. */
  const view = useMemo<OperatorSnapshot | null>(() => {
    if (!live) return null;
    const deltas = new Map<string, number>();
    for (const p of pending) {
      if (p.command.type === "adjust") {
        deltas.set(p.command.teamId, (deltas.get(p.command.teamId) ?? 0) + p.command.delta);
      }
    }
    if (deltas.size === 0) return live;
    const teams = live.teams.map((t) => {
      const next = t.score + (deltas.get(t.id) ?? 0);
      return { ...t, score: live.game.settings.allowNegative ? next : Math.max(Math.min(t.score, 0), next) };
    });
    const ranks = rankTeams(teams, live.game.settings.winRule);
    return { ...live, teams: teams.map((t) => ({ ...t, rank: ranks.get(t.id) ?? t.rank })) };
  }, [live, pending]);

  return {
    live: view,
    loaded,
    pendingCount: pending.length,
    offline,
    unauthorized,
    invalidLink,
    error,
    clockOffset,
    clearError: () => setError(null),
    send,
    /** Replace state directly, e.g. right after creating a game. */
    setLive: accept,
    clear: () => {
      liveRef.current = null;
      setLive(null);
    },
  };
}
