import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Db } from "./db";
import { AppError } from "./games";
import { checkPasscode } from "./passcode";

const COOKIE = "sc_session";
const SESSION_DAYS = 30;

/**
 * - "locked": a passcode is configured and required.
 * - "open": local development without a passcode; everyone is the operator.
 * - "unconfigured": production without a passcode; operator access is refused
 *   rather than silently left open on the public internet.
 */
export type AuthMode = "locked" | "open" | "unconfigured";

function passcode(): string | null {
  const p = process.env.OPERATOR_PASSCODE?.trim();
  return p ? p : null;
}

export function authMode(): AuthMode {
  if (passcode()) return "locked";
  return process.env.NODE_ENV === "production" ? "unconfigured" : "open";
}

const sha = (s: string) => createHash("sha256").update(s).digest();

/** Session key derived from the passcode, so changing the passcode signs everyone out. */
function sessionKey(): Buffer {
  return sha(`score-count-session:${process.env.SESSION_SECRET ?? ""}:${passcode()}`);
}

function sign(exp: number): string {
  return createHmac("sha256", sessionKey()).update(String(exp)).digest("base64url");
}

function verify(value: string | undefined): boolean {
  if (!value) return false;
  const [expRaw, mac] = value.split(".");
  const exp = Number(expRaw);
  if (!mac || !Number.isFinite(exp) || exp < Date.now()) return false;
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(exp));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function isOperator(): Promise<boolean> {
  const mode = authMode();
  if (mode === "open") return true;
  if (mode === "unconfigured") return false;
  return verify((await cookies()).get(COOKIE)?.value);
}

export async function requireOperator(): Promise<void> {
  if (await isOperator()) return;
  if (authMode() === "unconfigured") {
    throw new AppError(503, "No operator passcode is configured. Set OPERATOR_PASSCODE in the environment.", "unconfigured");
  }
  throw new AppError(401, "Enter the operator passcode to continue.", "unauthorized");
}

export async function login(db: Db, attempt: string, ip: string): Promise<void> {
  const real = passcode();
  if (!real) {
    if (authMode() === "open") return;
    throw new AppError(503, "No operator passcode is configured. Set OPERATOR_PASSCODE in the environment.", "unconfigured");
  }
  const outcome = await checkPasscode(db, attempt, real, ip);
  if (outcome === "limited") {
    throw new AppError(429, "Too many wrong passcodes. Wait 15 minutes and try again.", "rate_limited");
  }
  if (outcome === "wrong") throw new AppError(401, "Wrong passcode.", "wrong_passcode");
  const exp = Date.now() + SESSION_DAYS * 86_400_000;
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(exp),
  });
}

export async function logout(): Promise<void> {
  (await cookies()).delete(COOKIE);
}
