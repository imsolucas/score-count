import { connection } from "next/server";
import { ZodError } from "zod";
import { requireOperator } from "./auth";
import { AppError } from "./games";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return Response.json(data, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function noContent(headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 204, headers: { ...NO_STORE, ...headers } });
}

function toResponse(err: unknown): Response {
  if (err instanceof AppError) return json({ error: err.message, code: err.code }, { status: err.status });
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const where = first?.path.length ? `${first.path.join(".")}: ` : "";
    return json({ error: `${where}${first?.message ?? "Invalid input"}`, code: "invalid" }, { status: 400 });
  }
  if (err instanceof SyntaxError) return json({ error: "Request body is not valid JSON", code: "invalid" }, { status: 400 });
  console.error(err);
  return json({ error: "Something went wrong on the server.", code: "server_error" }, { status: 500 });
}

/**
 * Wraps a route handler so every failure becomes a JSON error response.
 * `connection()` marks the handler as request-time only: without it a GET
 * handler that happens not to touch the request can be prerendered at build
 * time and then serve the same stale answer to everyone.
 */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  await connection();
  try {
    return await fn();
  } catch (err) {
    return toResponse(err);
  }
}

/**
 * Authorises an operator request. For state-changing methods it also rejects
 * requests whose Origin is another site, on top of the SameSite cookie.
 */
export async function operatorOnly(request: Request): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (origin && host) {
      let originHost: string | null = null;
      try {
        originHost = new URL(origin).host;
      } catch {
        /* "null" or malformed origin */
      }
      if (originHost !== host) throw new AppError(403, "Cross-site request refused.", "forbidden");
    }
  }
  await requireOperator();
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
