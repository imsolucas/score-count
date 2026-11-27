import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { getGameDetail } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await operatorOnly(request);
    const id = z.uuid().parse((await params).id);
    return json(await getGameDetail(await getDb(), id));
  });
}
