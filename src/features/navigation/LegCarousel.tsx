"use client";
// N03 leg selection for Solo and Co-Pilot (never Convoy). Choosing a leg asks the caller to route to that target for
// real; the card only shows what is selected/pending. Swipe, ‹ › buttons and arrow keys all do the same thing.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Stop } from "@shared/journey";
import type { Place } from "@shared/types";
import { project } from "@/components/MapShell";
import { toAppError, type AppError } from "@/lib/errors/appError";

/** ◆ for stops, ● (red) for the main destination: shape + text, never colour alone. */
export function LegLabel({ stop, destination, bold }: { stop: Stop | null; destination: Place; bold?: boolean }) {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 ${bold ? "font-bold" : ""}`}>
      {stop ? <span aria-hidden className="text-ink">◆</span> : <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full bg-danger" />}
      <span className="truncate">{stop ? stop.name : destination.name}</span>
      <span className="sr-only">{stop ? "(stop)" : "(destination)"}</span>
    </span>
  );
}

/**
 * One routing request at a time; rapid swipes collapse to the LAST choice (sent when the current one finishes),
 * so request cadence stays bounded and a late result can never replace a newer choice.
 */
export function useLegSelection(run: (target: string | null) => Promise<void>) {
  const [pending, setPending] = useState<{ key: string | null } | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const queued = useRef<{ key: string | null } | null>(null);
  const inflight = useRef(false);
  const live = useRef(run);
  live.current = run;
  async function select(key: string | null) {
    queued.current = { key };
    setPending({ key });
    setError(null);
    if (inflight.current) return;
    inflight.current = true;
    while (queued.current) {
      const k = queued.current.key;
      queued.current = null;
      try { await live.current(k); } catch (e) { if (!queued.current) setError(toAppError(e)); }
    }
    inflight.current = false;
    setPending(null);
  }
  return { pending, error, select, clearError: () => setError(null) };
}

export function LegCarousel({ stops, destination, target, pendingKey, onSelect, disabled }: {
  stops: Stop[]; destination: Place; target: string | null; pendingKey?: { key: string | null } | null;
  onSelect: (target: string | null) => void; disabled?: boolean;
}) {
  const keys: Array<string | null> = [...stops.map((s) => s.sid), null];
  const shownKey = pendingKey ? pendingKey.key : target;
  const idx = Math.max(0, keys.indexOf(shownKey));
  const stop = stops.find((s) => s.sid === keys[idx]) ?? null;
  const label = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x0: number; dx: number; hist: Array<{ x: number; t: number }>; on: boolean } | null>(null);

  const go = (d: number) => { const j = idx + d; if (!disabled && j >= 0 && j < keys.length && keys[j] !== shownKey) onSelect(keys[j]); };
  const setX = (x: number) => { if (label.current) label.current.style.transform = x ? `translateX(${x}px)` : ""; };

  function down(e: PointerEvent<HTMLDivElement>) {
    if (disabled || e.button !== 0 || keys.length < 2) return;
    drag.current = { x0: e.clientX, dx: 0, hist: [{ x: 0, t: e.timeStamp }], on: false };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d) return;
    d.dx = e.clientX - d.x0;
    if (!d.on && Math.abs(d.dx) > 10) { d.on = true; e.currentTarget.setPointerCapture(e.pointerId); } // ~10 px hysteresis
    if (!d.on) return;
    const atEdge = (d.dx > 0 && idx === 0) || (d.dx < 0 && idx === keys.length - 1);
    const x = atEdge ? (d.dx * 40) / (40 + Math.abs(d.dx)) : d.dx; // rubber-band at the ends
    d.hist = [...d.hist.slice(-4), { x, t: e.timeStamp }];
    setX(x);
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    setX(0);
    if (!d?.on) return;
    const a = d.hist[0], b = d.hist[d.hist.length - 1];
    const v = b.t > a.t ? ((b.x - a.x) / (b.t - a.t)) * 1000 : 0;
    const end = d.dx + project(v, 0.99);
    if (end < -60) go(1); else if (end > 60) go(-1);
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
  }

  return (
    <div className="mt-1 flex items-center gap-1" role="group" aria-label="Choose where to go next" onKeyDown={key}>
      <button type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-xl font-bold text-primary disabled:text-outline"
        onClick={() => go(-1)} disabled={disabled || idx === 0} aria-label="Previous stop">‹</button>
      <div className="min-w-0 flex-1 touch-pan-y overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div ref={label} className="flex flex-col items-center text-center">
          <span className="max-w-full"><LegLabel stop={stop} destination={destination} bold /></span>
          <span className="text-xs text-secondary" aria-live="polite">
            {pendingKey ? "Routing…" : stop ? "Stop" : "Destination"} · {idx + 1} of {keys.length}
          </span>
        </div>
      </div>
      <button type="button" className="press inline-flex size-11 shrink-0 items-center justify-center rounded-full text-xl font-bold text-primary disabled:text-outline"
        onClick={() => go(1)} disabled={disabled || idx === keys.length - 1} aria-label="Next stop or destination">›</button>
    </div>
  );
}
