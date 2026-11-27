import { logout } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";

export function POST() {
  return handle(async () => {
    await logout();
    return json({ ok: true });
  });
}
