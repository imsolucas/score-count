import { getDb } from "@/lib/server/db";
import { createGame, getOperatorSnapshot, listGames } from "@/lib/server/games";
import { handle, json, operatorOnly } from "@/lib/server/http";
import { createGameSchema } from "@/lib/shared/types";

export function GET(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const search = new URL(request.url).searchParams.get("q") ?? undefined;
    return json({ games: await listGames(await getDb(), { search }) });
  });
}

export function POST(request: Request) {
  return handle(async () => {
    await operatorOnly(request);
    const input = createGameSchema.parse(await request.json());
    const db = await getDb();
    const id = await createGame(db, input);
    return json(await getOperatorSnapshot(db, id), { status: 201 });
  });
}
