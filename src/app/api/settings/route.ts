import { getDb } from "@/lib/server/db";
import { getDefaults, getDisplayToken, getRemoteToken, saveDefaults } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";
import { defaultsSchema } from "@/lib/shared/types";

export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const db = await getDb();
    return json({
      defaults: await getDefaults(db),
      displayToken: await getDisplayToken(db),
      remoteToken: await getRemoteToken(db),
    });
  });
}

export function PUT(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const defaults = defaultsSchema.parse(await request.json());
    await saveDefaults(await getDb(), defaults);
    return json({ defaults });
  });
}
