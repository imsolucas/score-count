import { z } from "zod";
import { login } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { clientIp, handle, json } from "@/lib/server/http";

export function POST(request: Request) {
  return handle(async () => {
    const { passcode } = z.object({ passcode: z.string().max(200) }).parse(await request.json());
    await login(await getDb(), passcode, clientIp(request));
    return json({ ok: true });
  });
}
