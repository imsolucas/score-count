import { authMode } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { getDisplayToken, getLiveGameId, getOperatorSnapshot } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/** Everything the home dashboard needs in one request. */
export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const db = await getDb();
    const liveId = await getLiveGameId(db);
    return json({
      live: liveId ? await getOperatorSnapshot(db, liveId) : null,
      displayToken: await getDisplayToken(db),
      authMode: authMode(),
    });
  });
}
