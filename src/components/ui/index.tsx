"use client";
// Reusable accessible primitives built on semantic HTML (buttons, native <dialog>, labelled fields).
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { toAppError, type AppError } from "@/lib/errors/appError";

type Variant = "primary" | "secondary" | "outline" | "danger" | "dangerOutline" | "ghost" | "mint";
const VARIANT: Record<Variant, string> = {
  primary: "bg-primary text-on-primary border-primary",
  secondary: "bg-pale-teal text-primary border-pale-teal",
  outline: "bg-surface text-primary border-primary",
  danger: "bg-danger text-white border-danger",
  dangerOutline: "bg-surface text-danger border-danger",
  ghost: "bg-transparent text-primary border-transparent underline-offset-4 hover:underline",
  mint: "bg-mint text-ink border-mint",
};

export function Button({ variant = "primary", size = "md", busy, className = "", children, disabled, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "md" | "lg" | "driver"; busy?: boolean }) {
  // md ≥ 48px (touch target), lg 56px (driver/host), driver 72px (primary driving action)
  const h = size === "driver" ? "min-h-[72px] text-driver" : size === "lg" ? "min-h-14 text-driver" : "min-h-12 text-base";
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`press inline-flex items-center justify-center gap-2 rounded-button border-2 px-5 py-2 font-semibold disabled:cursor-not-allowed disabled:border-outline disabled:bg-outline disabled:text-secondary ${h} ${VARIANT[variant]} ${className}`}
    >
      {busy ? <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" /> : null}
      {children}
    </button>
  );
}

export function Card({ children, className = "", as: As = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article"; "aria-labelledby"?: string; "aria-label"?: string }) {
  return <As {...rest} className={`rounded-card border border-outline bg-surface p-4 shadow-[0_1px_2px_rgb(20_46_43/0.05)] ${className}`}>{children}</As>;
}

type Tone = "teal" | "amber" | "red" | "neutral";
const TONE: Record<Tone, string> = {
  teal: "bg-pale-teal text-primary",
  amber: "bg-pale-warning text-warning",
  red: "bg-pale-danger text-danger",
  neutral: "bg-[#EDF1EE] text-ink",
};
/** Status pill: always text + symbol, never colour alone. */
export function Pill({ tone = "teal", symbol, children }: { tone?: Tone; symbol?: string; children: ReactNode }) {
  return (
    <span className={`inline-flex min-h-7 items-center gap-1 rounded-full px-3 text-sm font-semibold ${TONE[tone]}`}>
      {symbol ? <span aria-hidden>{symbol}</span> : null}
      {children}
    </span>
  );
}

export function Notice({ tone = "info", title, children, role }: { tone?: "info" | "wait" | "error" | "success"; title: string; children?: ReactNode; role?: "status" | "alert" }) {
  const map = {
    info: ["bg-pale-teal border-primary/30", "ℹ"],
    success: ["bg-pale-teal border-primary/30", "✓"],
    wait: ["bg-pale-warning border-warning/30", "!"],
    error: ["bg-pale-danger border-danger/30", "✕"],
  } as const;
  const [cls, sym] = map[tone];
  return (
    <div role={role ?? (tone === "error" ? "alert" : "status")} className={`rounded-small border p-3 ${cls}`}>
      <p className="font-bold"><span aria-hidden className="mr-1">{sym}</span>{title}</p>
      {children ? <div className="mt-1 text-sm text-ink">{children}</div> : null}
    </div>
  );
}

/** Shows what failed, a stable code, whether anything was saved, what to do, and optional safe developer details. */
export function ErrorNotice({ error, onRetry, title }: { error: AppError; onRetry?: () => void; title?: string }) {
  const saved = error.saved === "nothing" ? "Nothing was saved or sent." : error.saved === "partial" ? "Part of this was already saved." : "We could not confirm whether it was saved.";
  return (
    <Notice tone="error" title={title ?? error.message}>
      {title ? <p>{error.message}</p> : null}
      <p>{saved} {error.action}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {onRetry ? <Button variant="outline" onClick={onRetry}>Retry</Button> : null}
        <details className="text-xs text-secondary">
          <summary className="cursor-pointer py-2">Developer details</summary>
          <p>Code: {error.code}{error.details ? ` · ${error.details}` : ""}</p>
        </details>
      </div>
    </Notice>
  );
}

export function Field({ label, hint, error, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">{label}</label>
      <input
        id={id}
        aria-describedby={hint || error ? `${id}-d` : undefined}
        aria-invalid={error ? true : undefined}
        {...rest}
        className="min-h-12 rounded-small border border-secondary/60 bg-surface px-3 text-base transition-colors focus:border-primary aria-[invalid=true]:border-danger"
      />
      {hint || error ? <p id={`${id}-d`} className={`text-sm ${error ? "text-danger" : "text-secondary"}`}>{error ?? hint}</p> : null}
    </div>
  );
}

/** Accessible modal on native <dialog>: focus trap, Escape, focus return are handled by the browser. */
export function Dialog({ open, onClose, title, children, tone }: { open: boolean; onClose: () => void; title: string; children: ReactNode; tone?: "danger" }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={`m-auto w-[min(92vw,30rem)] animate-fade-in rounded-sheet border-2 p-0 shadow-2xl ${tone === "danger" ? "border-danger" : "border-outline"}`}
    >
      {open ? (
        <div className="flex flex-col gap-4 p-5">
          <h2 id={titleId} className={`text-heading font-bold ${tone === "danger" ? "text-danger" : ""}`}>{title}</h2>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-secondary">
      <span aria-hidden className="size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      {label}
    </p>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-outline p-6 text-center">
      <p className="font-semibold">{title}</p>
      {children ? <div className="mt-2 text-sm text-secondary">{children}</div> : null}
    </div>
  );
}

/** Segmented single choice using real radio inputs (keyboard + screen-reader friendly). */
export function Segmented<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-1 rounded-button bg-[#E6EEEA] p-1">
        {options.map((o) => (
          <label key={o.value} className={`press inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[12px] px-3 text-center font-semibold has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-primary ${value === o.value ? "bg-primary text-on-primary shadow-sm" : "text-ink"}`}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {value === o.value ? <span aria-hidden className="mr-1">✓</span> : null}
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Runs an async command with a busy flag and safe AppError capture (no fake success). */
export function useCommand() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try { return await fn(); }
    catch (e) { setError(toAppError(e)); return undefined; }
    finally { setBusy(false); }
  }
  return { busy, error, setError, run };
}
