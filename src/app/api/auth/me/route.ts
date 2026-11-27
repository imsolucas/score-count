import { authMode, isOperator } from "@/lib/server/auth";
import { handle, json } from "@/lib/server/http";

export function GET() {
  return handle(async () => json({ operator: await isOperator(), mode: authMode() }));
}
