"use client";
// Rendering only: size + accessibility. Never sends commands, checks permissions or starts GPS/microphone work.
import type { ButtonHTMLAttributes } from "react";
import { ICONS, type IconKey } from "./iconRegistry";

const GLYPH = { sm: 20, md: 28, lg: 34 } as const;

/** Decorative by default (the parent control carries the name). Pass `alt` for a meaningful standalone icon. */
export function AppIcon({ name, size = "md", alt }: { name: IconKey; size?: keyof typeof GLYPH; alt?: string }) {
  const a = ICONS[name];
  const px = GLYPH[size];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={a.src} width={px} height={Math.round((px * a.h) / a.w)} alt={alt ?? ""} aria-hidden={alt ? undefined : true}
      decoding="async" draggable={false} className="pointer-events-none shrink-0 select-none object-contain" />
  );
}

type Tone = "light" | "danger" | "primary";
const TONE: Record<Tone, string> = {
  light: "bg-surface border-outline",
  danger: "bg-danger border-danger",
  primary: "bg-primary border-primary",
};

/**
 * Opaque circular map control (U03): solid background, ≥48 px target, visible focus/pressed/pending/disabled states,
 * accessible name from `label`. Pointer-down only changes the look; the action runs on click like any button.
 */
export function IconButton({ icon, label, tone = "light", size = "md", busy, badge, className = "", disabled, ...rest }:
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & { icon: IconKey; label: string; tone?: Tone; size?: "md" | "lg"; busy?: boolean; badge?: string | number | null }) {
  // I2-12: 48 px controls on phones (still ≥ 44–48 px targets), 56 px from the sm breakpoint.
  const box = size === "lg" ? "size-14 sm:size-16" : "size-12 sm:size-14";
  return (
    <button type="button" {...rest} aria-label={label} title={label} disabled={disabled || busy} aria-busy={busy || undefined}
      className={`press relative inline-flex ${box} shrink-0 items-center justify-center rounded-full border shadow-[0_2px_10px_rgb(20_46_43/0.22)] disabled:opacity-55 ${TONE[tone]} ${className}`}>
      <AppIcon name={icon} size={size === "lg" ? "lg" : "md"} />
      {busy ? <span aria-hidden className="absolute inset-1 animate-spin rounded-full border-2 border-primary/70 border-t-transparent" /> : null}
      {badge !== undefined && badge !== null && badge !== 0 ? (
        <span aria-hidden className="absolute -right-1 -top-1 min-w-5 rounded-full bg-danger px-1 text-center text-xs font-bold leading-5 text-white">{badge}</span>
      ) : null}
    </button>
  );
}
