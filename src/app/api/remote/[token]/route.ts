import { getDb } from "@/lib/server/db";
import { getLiveGameId, getOperatorSnapshot, requireRemoteToken, toRemoteSnapshot } from "@/lib/server/games";
import { handle, json } from "@/lib/server/http";

/** Polled by the phone remote. Authorised by the remote-control link, not by a session. */
export function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    const db = await getDb();
    await requireRemoteToken(db, (await params).token);
    const id = await getLiveGameId(db);
    return json({ live: id ? toRemoteSnapshot(await getOperatorSnapshot(db, id)) : null });
  });
}
