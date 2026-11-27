import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { executeCommand } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";
import { commandEnvelopeSchema } from "@/lib/shared/types";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await operatorOnly(request);
    const id = z.uuid().parse((await params).id);
    const { commandId, command } = commandEnvelopeSchema.parse(await request.json());
    return json(await executeCommand(await getDb(), id, commandId, command));
  });
}
