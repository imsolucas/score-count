import { getDb } from "@/lib/server/db";
import { regenerateRemoteToken } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/** Replaces the remote-control link; phones using the old link lose control. */
export function POST(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    return json({ remoteToken: await regenerateRemoteToken(await getDb()) });
  });
}
