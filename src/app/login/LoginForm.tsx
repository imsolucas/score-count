"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Lock } from "lucide-react";
import { api } from "@/lib/client/api";
import { Button, Input } from "@/components/ui";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const next = params.get("next");
  // Only ever return to a plain path on this site.
  const target = next && /^\/[A-Za-z0-9\-._~/?=&%[\]]*$/.test(next) && !next.startsWith("//") ? next : "/";

  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <form
        className="w-full max-w-sm rounded-2xl border border-line bg-panel p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/login", { method: "POST", body: { passcode } });
            router.replace(target);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not sign in");
            setBusy(false);
          }
        }}
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-ink">
          <Lock size={20} strokeWidth={2.5} />
        </span>
        <h1 className="mt-5 text-xl font-semibold">Operator access</h1>
        <p className="mt-1 text-sm text-muted">Enter the organiser passcode to control the scoreboard.</p>
        <Input
          className="mt-6"
          type="password"
          autoFocus
          autoComplete="current-password"
          aria-label="Passcode"
          placeholder="Passcode"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
        />
        {error && (
          <p role="alert" className="mt-3 text-sm text-bad">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" className="mt-5 w-full" disabled={busy || passcode.length === 0}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
      </form>
    </main>
  );
}
