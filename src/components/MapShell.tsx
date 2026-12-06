"use client";
// Immersive map layout (U01–U03): compact header, map that fills the rest, floating control rails, and ONE docked
// bottom sheet that takes real layout space (the map shrinks once when it opens; it is never covered by an overlay).
// Presentation only: no commands, subscriptions or GPS here.
import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { BrandMark } from "./AppShell";

/**
 * Full-viewport frame with NO global app navigation: the map runs from the header to the bottom safe boundary
 * (owner fix 6 Dec 2026, supersedes the map-screen part of I2-04; ordinary pages keep FloatingNav). Exits stay in
 * the screen's own controls (Stop / End / Leave / header). Safe areas come from body padding (globals.css), once.
 */
export function MapShell({ header, children, sheet }: { header: ReactNode; children: ReactNode; sheet?: ReactNode }) {
  return (
    <div className="flex h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col overflow-hidden bg-canvas">
      {header}
      <main id="main" className="relative min-h-0 flex-1">{children}</main>
      {sheet}
    </div>
  );
}

/** Logo with the short mode label beneath it, then the bold title and one secondary line. */
export function ImmersiveHeader({ mode, title, subtitle, badge, actions }: {
  mode: string; title: ReactNode; subtitle?: ReactNode; badge?: ReactNode; actions?: ReactNode;
}) {
  return (
    <header className="z-20 flex shrink-0 items-center gap-2 border-b border-outline bg-surface px-2.5 py-1.5 sm:gap-3 sm:px-3 sm:py-2">
      <div className="flex w-12 shrink-0 flex-col items-center">
        <BrandMark size={28} />
        <span className="text-[0.7rem] font-bold uppercase tracking-wide text-primary">{mode}</span>
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-driver font-bold leading-tight">{title}</h1>
        {subtitle ? <div className="truncate text-sm text-secondary">{subtitle}</div> : null}
        {badge}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * Map overlay with deterministic stacking: [top guidance] then top rails BELOW it; bottom rails ABOVE [bottom card].
 * The container ignores pointer events so map gestures pass through; only real controls receive them.
 */
export function MapOverlay({ top, topLeft, topRight, bottomLeft, bottomRight, bottom }: {
  top?: ReactNode; topLeft?: ReactNode; topRight?: ReactNode; bottomLeft?: ReactNode; bottomRight?: ReactNode; bottom?: ReactNode;
}) {
  const rail = "flex flex-col gap-2 [@media(max-height:520px)]:flex-row [&>*]:pointer-events-auto";
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between gap-2 p-2">
      <div className="flex min-h-0 flex-col gap-2">
        {top ? <div className="pointer-events-auto mx-auto w-full max-w-md">{top}</div> : null}
        <div className="flex items-start justify-between gap-2"><div className={rail}>{topLeft}</div><div className={rail}>{topRight}</div></div>
      </div>
      {/* pb-5 keeps Google's logo and attribution visible under the card */}
      <div className="flex flex-col gap-2 pb-5">
        <div className="flex items-end justify-between gap-2"><div className={rail}>{bottomLeft}</div><div className={rail}>{bottomRight}</div></div>
        {bottom ? <div className="pointer-events-auto mx-auto w-full max-w-md">{bottom}</div> : null}
      </div>
    </div>
  );
}

/** I2-08: one Back control with a real 48 px target (arrow + label), visible focus and pressed state. */
export function BackButton({ onClick, label = "Back", className = "" }: { onClick: () => void; label?: string; className?: string }) {
  return (
    <button type="button" onClick={onClick}
      className={`press inline-flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-button px-3 text-driver font-semibold text-primary active:bg-pale-teal ${className}`}>
      <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
      {label}
    </button>
  );
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Apple's momentum projection (WWDC "Designing Fluid Interfaces"): where a flick at v px/s comes to rest. */
export const project = (v: number, d = 0.998) => ((v / 1000) * d) / (1 - d);

/** Critically damped spring (damping ratio 1, response ~0.3 s) from the CURRENT value and release velocity. */
function springTo(from: number, to: number, v0: number, apply: (x: number) => void, done: () => void): () => void {
  const response = 0.3, k = (2 * Math.PI / response) ** 2, c = (4 * Math.PI) / response;
  let x = from, v = v0, last = performance.now(), id = 0;
  const step = (now: number) => {
    const dt = Math.min(0.032, (now - last) / 1000); last = now;
    v += (-k * (x - to) - c * v) * dt; x += v * dt;
    if (Math.abs(x - to) < 0.5 && Math.abs(v) < 5) { apply(to); done(); return; }
    apply(x); id = requestAnimationFrame(step);
  };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
}

/**
 * Docked, non-modal bottom sheet (the map stays usable, so no aria-modal). Drag the handle down to close: it follows
 * the finger 1:1, a flick is projected with momentum, otherwise it springs back. Escape and the visible Close also
 * close it; Back appears for nested steps, which slide horizontally. Focus moves to the title and returns on close.
 */
export function Sheet({ title, onClose, onBack, step, back, tone, children, footer }: {
  title: string; onClose: () => void; onBack?: () => void;
  /** Changing `step` slides the new content in (from the right, or from the left when `back`). */
  step?: string; back?: boolean; tone?: "danger"; children: ReactNode; footer?: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const drag = useRef<{ y0: number; t: number; y: number; hist: Array<{ y: number; t: number }>; stop?: () => void } | null>(null);
  const live = useRef({ onClose });
  live.current = { onClose };

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    titleRef.current?.focus({ preventScroll: true });
    return () => { if (prev && document.contains(prev)) prev.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, [step]);

  const setY = (y: number) => { if (ref.current) ref.current.style.transform = y ? `translateY(${y}px)` : ""; };

  function down(e: PointerEvent<HTMLDivElement>) {
    // Back/Close keep their own taps (capturing here would retarget their click to this strip).
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current?.stop?.();
    const cur = ref.current ? new DOMMatrix(getComputedStyle(ref.current).transform).m42 : 0; // grab from the on-screen value
    drag.current = { y0: e.clientY - cur, t: e.timeStamp, y: cur, hist: [{ y: cur, t: e.timeStamp }] };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    const raw = e.clientY - d.y0;
    d.y = raw >= 0 ? raw : -((-raw * 60) / (60 + -raw)); // rubber-band upward: the sheet is already at its size
    d.hist = [...d.hist.slice(-4), { y: d.y, t: e.timeStamp }];
    setY(d.y);
  }
  function up() {
    const d = drag.current;
    if (!d) return;
    const a = d.hist[0], b = d.hist[d.hist.length - 1];
    const v = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
    const h = ref.current?.offsetHeight ?? 300;
    const close = d.y + project(v) > h * 0.4;
    if (reducedMotion()) { setY(0); if (close) live.current.onClose(); drag.current = null; return; }
    d.stop = springTo(d.y, close ? h : 0, v, setY, () => { drag.current = null; if (close) live.current.onClose(); });
  }
  function key(e: KeyboardEvent) {
    if (e.key === "Escape") { e.stopPropagation(); (onBack ?? onClose)(); }
  }

  return (
    <section ref={ref} role="region" aria-labelledby={id} onKeyDown={key}
      className={`relative z-30 flex max-h-[min(50dvh,34rem)] shrink-0 animate-sheet-in flex-col rounded-t-sheet border-t bg-surface shadow-[var(--shadow-sheet)] will-change-transform [@media(max-height:520px)]:max-h-[64dvh] ${tone === "danger" ? "border-danger" : "border-outline"}`}>
      <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="flex shrink-0 cursor-grab touch-none flex-col items-stretch px-3 pt-2 active:cursor-grabbing">
        <span aria-hidden className="mx-auto mb-1 h-1.5 w-10 rounded-full bg-outline" />
        <div className="flex min-h-12 items-center gap-2">
          {onBack ? <BackButton onClick={onBack} className="-ml-2" /> : null}
          <h2 id={id} ref={titleRef} tabIndex={-1} className={`min-w-0 flex-1 truncate text-heading font-bold outline-none ${tone === "danger" ? "text-danger" : ""}`}>{title}</h2>
          <button type="button" onClick={onClose} aria-label={`Close ${title}`} className="press inline-flex size-11 items-center justify-center rounded-full bg-canvas text-lg font-bold text-secondary">✕</button>
        </div>
      </div>
      <div key={step} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 ${step === undefined ? "" : back ? "animate-pop-in" : "animate-push-in"}`}>
        {children}
      </div>
      {footer ? <div className="shrink-0 border-t border-outline px-4 py-3">{footer}</div> : null}
    </section>
  );
}
