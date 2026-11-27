import { getDb } from "@/lib/server/db";
import { getDisplayToken, getLastFinishedId, getLiveGameId, getOperatorSnapshot, getRemoteToken } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/** Everything the home dashboard needs in one request. */
export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const db = await getDb();
    const liveId = await getLiveGameId(db);
    const lastId = liveId ? null : await getLastFinishedId(db);
    return json({
      live: liveId ? await getOperatorSnapshot(db, liveId) : null,
      lastFinished: lastId ? await getOperatorSnapshot(db, lastId) : null,
      displayToken: await getDisplayToken(db),
      remoteToken: await getRemoteToken(db),
    });
  });
}
