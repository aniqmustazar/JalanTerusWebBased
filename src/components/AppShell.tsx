"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Approved Option B logo: the original symbol file, never stretched or redrawn. */
export function BrandMark({ size = 32 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/b-shared-heading-symbol-v2.svg" width={size} height={size} alt="" aria-hidden className="shrink-0" />;
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2 text-heading font-bold text-ink">
      <BrandMark />
      <span>jalan<span className="text-primary">Terus</span></span>
    </span>
  );
}

const TABS = [
  { href: "/", label: "Home", match: (p: string) => p === "/" },
  { href: "/convoy", label: "Convoy", match: (p: string) => p.startsWith("/convoy") || p.startsWith("/room") || p.startsWith("/join") },
  { href: "/solo", label: "Solo", match: (p: string) => p.startsWith("/solo") },
  { href: "/copilot", label: "Co-Pilot", match: (p: string) => p.startsWith("/copilot") },
  { href: "/settings", label: "More", match: (p: string) => p.startsWith("/settings") || p.startsWith("/music") },
];

/** Page frame: header + main + bottom tabs on mobile / top nav on desktop. Same features at every width. */
export function AppShell({ title, subtitle, actions, children, wide }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  const path = usePathname() ?? "/";
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-outline/70 bg-surface/90 backdrop-blur">
        <div className={`mx-auto flex items-center gap-3 px-4 py-3 ${wide ? "max-w-7xl" : "max-w-3xl"}`}>
          <Link href="/" aria-label="jalanTerus home" className="min-h-12 content-center"><BrandMark /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-heading font-bold">{title}</h1>
            {subtitle ? <p className="truncate text-sm text-secondary">{subtitle}</p> : null}
          </div>
          {actions}
          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex gap-1">
              {TABS.map((t) => (
                <li key={t.href}>
                  <Link href={t.href} aria-current={t.match(path) ? "page" : undefined}
                    className={`press inline-flex min-h-12 items-center rounded-button px-3 font-semibold ${t.match(path) ? "bg-pale-teal text-primary" : "text-ink"}`}>{t.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="main" className={`mx-auto w-full flex-1 px-4 pb-28 pt-4 md:pb-8 ${wide ? "max-w-7xl" : "max-w-3xl"}`}>{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t border-outline/70 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <ul className="grid grid-cols-5">
          {TABS.map((t) => (
            <li key={t.href}>
              <Link href={t.href} aria-current={t.match(path) ? "page" : undefined} className="press flex min-h-16 flex-col items-center justify-center text-sm font-semibold">
                <span className={`rounded-full px-3 py-1 transition-colors ${t.match(path) ? "bg-pale-teal text-primary" : "text-secondary"}`}>{t.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
