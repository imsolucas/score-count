"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { History, Home, LogOut, Settings, Trophy } from "lucide-react";
import { api } from "@/lib/client/api";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/history", label: "History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

type Me = { operator: boolean; mode: "locked" | "open" | "unconfigured" };

/** Page frame for every operator screen. Sends visitors without a session to the passcode page. */
export function OperatorShell({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let active = true;
    api<Me>("/api/auth/me")
      .then((m) => {
        if (!active) return;
        if (!m.operator) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        else setMe(m);
      })
      .catch(() => active && setMe({ operator: true, mode: "locked" })); // offline: let the page show its own state
    return () => {
      active = false;
    };
  }, [router, pathname]);

  if (!me) {
    return <div className="flex flex-1 items-center justify-center text-sm text-muted">Loading…</div>;
  }
  if (bare) return <>{children}</>;

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-line bg-panel/60">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-accent-ink">
              <Trophy size={16} strokeWidth={2.5} />
            </span>
            Score Count
          </Link>
          <nav className="flex flex-1 items-center gap-1">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition ${active ? "bg-panel-3 text-text" : "text-muted hover:text-text"}`}
                >
                  <Icon size={16} />
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          {me.mode === "locked" && (
            <button
              type="button"
              className="flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-muted hover:text-text"
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST" }).catch(() => {});
                router.replace("/login");
              }}
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Lock</span>
            </button>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
