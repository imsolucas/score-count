import { getDb } from "@/lib/server/db";
import { getLastFinishedId, getLiveGameId, getOperatorSnapshot } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/**
 * Polled by the operator panel. `live` is null when no scoreboard is running;
 * `lastFinished` then holds the most recent result, so the winner stays easy to find.
 */
export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const db = await getDb();
    const id = await getLiveGameId(db);
    if (id) return json({ live: await getOperatorSnapshot(db, id), lastFinished: null });
    const last = await getLastFinishedId(db);
    return json({ live: null, lastFinished: last ? await getOperatorSnapshot(db, last) : null });
  });
}
