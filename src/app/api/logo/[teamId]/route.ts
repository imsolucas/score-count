import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { getTeamLogo } from "@/lib/server/games";
import { handle } from "@/lib/server/http";

/** Team logos are served separately so they stay out of the polled state. */
export function GET(_request: Request, { params }: { params: Promise<{ teamId: string }> }) {
  return handle(async () => {
    const id = z.uuid().safeParse((await params).teamId);
    const logo = id.success ? await getTeamLogo(await getDb(), id.data) : null;
    const match = logo?.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!match) return new Response(null, { status: 404 });
    return new Response(Buffer.from(match[2], "base64"), {
      headers: {
        "Content-Type": match[1],
        // The URL carries a content hash, so the image can be cached for good.
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
