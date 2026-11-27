import { getDb } from "@/lib/server/db";
import { regenerateDisplayToken } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

/** Replaces the display link; screens using the old link stop updating. */
export function POST(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    return json({ displayToken: await regenerateDisplayToken(await getDb()) });
  });
}
