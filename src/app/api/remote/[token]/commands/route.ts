import { getDb } from "@/lib/server/db";
import { AppError, executeCommand, requireRemoteToken, toRemoteSnapshot } from "@/lib/server/games";
import { handle, json, sameOriginOnly } from "@/lib/server/http";
import { REMOTE_COMMANDS, remoteEnvelopeSchema } from "@/lib/shared/types";

/** Scoring from the phone remote: adding, deducting, undo and redo, nothing else. */
export function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    sameOriginOnly(request);
    const db = await getDb();
    await requireRemoteToken(db, (await params).token);
    const { gameId, commandId, command } = remoteEnvelopeSchema.parse(await request.json());
    if (!REMOTE_COMMANDS.has(command.type)) {
      throw new AppError(403, "The remote control can only change scores.", "forbidden");
    }
    return json(toRemoteSnapshot(await executeCommand(db, gameId, commandId, command)));
  });
}
