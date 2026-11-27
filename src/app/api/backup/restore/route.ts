import { importBackup } from "@/lib/server/backup";
import { getDb } from "@/lib/server/db";
import { handle, json, operatorOnly } from "@/lib/server/http";

export function POST(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    return json(await importBackup(await getDb(), await request.json()));
  });
}
