import { exportBackup } from "@/lib/server/backup";
import { getDb } from "@/lib/server/db";
import { handle, json, operatorOnly } from "@/lib/server/http";

export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const backup = await exportBackup(await getDb());
    const stamp = backup.exportedAt.slice(0, 16).replace(/[:T]/g, "-");
    return json(backup, {
      headers: { "Content-Disposition": `attachment; filename="score-count-backup-${stamp}.json"` },
    });
  });
}
