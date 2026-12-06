"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { AppIcon } from "@/components/icons/AppIcon";
import type { IconKey } from "@/components/icons/iconRegistry";
import { ActiveRoomChip } from "@/features/rooms/ActiveRoom";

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

const TABS: Array<{ href: string; label: string; icon: IconKey; match: (p: string) => boolean }> = [
  { href: "/", label: "Home", icon: "navHome", match: (p) => p === "/" },
  { href: "/convoy", label: "Convoy", icon: "navConvoy", match: (p) => p.startsWith("/convoy") || p.startsWith("/room") || p.startsWith("/join") },
  { href: "/solo", label: "Solo", icon: "navSolo", match: (p) => p.startsWith("/solo") },
  { href: "/copilot", label: "Co-Pilot", icon: "navCopilot", match: (p) => p.startsWith("/copilot") },
  { href: "/settings", label: "More", icon: "navMore", match: (p) => p.startsWith("/settings") || p.startsWith("/music") },
];

/**
 * I2-04 compact floating navigation (the one "Main" landmark at every width): icon-only destinations, the current one
 * expands into a labelled pill. `docked` = in the layout flow under a map screen so it never covers map controls,
 * sheets or Google attribution; otherwise it floats over normal pages (which reserve room with bottom padding).
 * Navigating is never Leave/End: an active room keeps its state (see ActiveRoomChip).
 */
export function FloatingNav({ docked }: { docked?: boolean }) {
  const path = usePathname() ?? "/";
  return (
    <nav aria-label="Main" className={docked ? "z-20 shrink-0 bg-canvas px-2 pb-1.5 pt-1" : "pointer-events-none fixed inset-x-0 bottom-0 z-30 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"}>
      <div className="pointer-events-auto">{docked ? null : <ActiveRoomChip />}</div>
      <ul className="pointer-events-auto mx-auto flex w-fit max-w-full items-center gap-0.5 rounded-full border border-outline bg-surface p-1 shadow-[var(--shadow-float)]">
        {TABS.map((t) => {
          const on = t.match(path);
          return (
            <li key={t.href}>
              <Link href={t.href} aria-current={on ? "page" : undefined} aria-label={t.label} title={t.label}
                className={`press flex h-12 min-w-12 items-center justify-center gap-1.5 rounded-full font-semibold transition-colors ${on ? "bg-pale-teal pl-3 pr-4 text-primary" : "px-3 text-secondary"}`}>
                <AppIcon name={t.icon} size="sm" />
                {on ? <span className="whitespace-nowrap">{t.label}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Page frame: header + main + the floating navigation. Same features at every width. */
export function AppShell({ title, subtitle, actions, children, wide }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-20 border-b border-outline/70 bg-surface/90 backdrop-blur">
        <div className={`mx-auto flex items-center gap-3 px-4 py-2.5 ${wide ? "max-w-7xl" : "max-w-3xl"}`}>
          <Link href="/" aria-label="jalanTerus home" className="min-h-12 content-center"><BrandMark /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-heading font-bold">{title}</h1>
            {subtitle ? <p className="truncate text-sm text-secondary">{subtitle}</p> : null}
          </div>
          {actions}
        </div>
      </header>
      <main id="main" className={`mx-auto w-full min-w-0 flex-1 px-4 pb-32 pt-4 ${wide ? "max-w-7xl" : "max-w-3xl"}`}>{children}</main>
      <FloatingNav />
    </div>
  );
}
