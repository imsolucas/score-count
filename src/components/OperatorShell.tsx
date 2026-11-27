"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";
import { History, Home, Settings, Trophy } from "lucide-react";

const NAV = [
  { href: "/", label: "Home", icon: Home },
  { href: "/history", label: "History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

/** Page frame for every operator screen. There is no sign-in. */
export function OperatorShell({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const pathname = usePathname();

  if (bare) return <>{children}</>;

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b-[3px] border-ink bg-accent">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4">
          <Link href="/" className="flex items-center gap-2 pt-0.5 font-display text-2xl uppercase leading-none">
            <span className="-mt-0.5 flex h-8 w-8 items-center justify-center rounded-md border-2 border-ink bg-hero-red text-paper">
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
                  className={`flex h-9 items-center gap-2 rounded-lg border-2 px-3 text-sm font-extrabold transition ${active ? "border-ink bg-paper text-text" : "border-transparent text-text hover:bg-sun-300"}`}
                >
                  <Icon size={16} />
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>
      <main className="sc-op-main mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
