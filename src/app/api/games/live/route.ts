import { getDb } from "@/lib/server/db";
import { getLiveGameId, getOperatorSnapshot } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/** Polled by the operator panel. `live` is null when no game is running. */
export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const db = await getDb();
    const id = await getLiveGameId(db);
    return json({ live: id ? await getOperatorSnapshot(db, id) : null });
  });
}
