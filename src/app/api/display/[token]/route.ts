import { getDb } from "@/lib/server/db";
import { getDisplayPayload } from "@/lib/server/games";
import { handle, json, noContent } from "@/lib/server/http";

/**
 * Public, read-only poll endpoint for the audience display. Answers 204 when
 * the caller's tag is still current.
 */
export function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    const { token } = await params;
    const url = new URL(request.url);
    const { tag, payload } = await getDisplayPayload(
      await getDb(),
      token,
      url.searchParams.get("tag"),
      url.searchParams.get("hb"),
    );
    if (!payload) return noContent({ "X-Server-Now": String(Date.now()) });
    return json({ tag, payload });
  });
}
