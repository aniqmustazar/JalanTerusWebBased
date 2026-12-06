// Stop occurrences, the active leg target and stop arrival (N01–N03). Pure; used by Solo, Co-Pilot (backend too) and Convoy.
//
// Model: a journey is { destination, stops (the UNFINISHED itinerary, in order), target }. `target` is the sid of
// the stop being driven to, or null for the main destination. Guidance always routes origin -> target (one leg).
// Stops before the target that are not finished are "bypassed": they stay listed and selectable but are never
// routed through automatically. A completed stop is removed from `stops`, so nothing can bring it back except a
// deliberate new add (which is a new occurrence with a new sid).
import { MAX_ACCURACY_M, MAX_FIX_AGE_MS } from "./constants";
import { ARRIVE_M, type NavView } from "./guidance";
import type { Place } from "./types";

export type Stop = Place & { sid: string };
export interface Leg { stops: Stop[]; target: string | null }

/** Occurrence id: random, never derived from place or position (the same place can be visited twice). */
export const newStopId = () => globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16);

/** Routes stored before occurrence ids existed: a stable-per-version fallback id. */
export const withIds = (stops: Place[]): Stop[] => stops.map((s, i) => ({ ...s, sid: s.sid ?? `${s.placeId}#${i}` }));

/** The stop being driven to, or null when the target is the main destination (or a stale sid). */
export const targetStop = (j: Leg): Stop | null => j.stops.find((s) => s.sid === j.target) ?? null;
/** A stale target (stop removed elsewhere) means the destination. */
export const normalizeTarget = (j: Leg): string | null => (targetStop(j) ? j.target : null);
/** Selectable legs in order: every unfinished stop, then the destination (null). */
export const legKeys = (j: Leg): Array<string | null> => [...j.stops.map((s) => s.sid), null];

/** New journey or new stop list: guidance goes to the first stop first. */
export const firstTarget = (stops: Stop[]): string | null => stops[0]?.sid ?? null;

/** Arrived at `sid`: drop it and continue with the next occurrence AFTER it (never back to bypassed stops). */
export function completeStop(j: Leg, sid: string): Leg {
  const i = j.stops.findIndex((s) => s.sid === sid);
  if (i < 0) return j;
  const stops = j.stops.filter((_, k) => k !== i);
  return { stops, target: j.target === sid ? stops[i]?.sid ?? null : j.target };
}

/** A new stop is guided to first when it sits at or before the current target. */
export function addStopTo(j: Leg, stop: Stop, at = j.stops.length): Leg {
  const stops = [...j.stops];
  const pos = Math.max(0, Math.min(at, stops.length));
  stops.splice(pos, 0, stop);
  const ti = j.target === null ? Infinity : stops.findIndex((s) => s.sid === j.target);
  return { stops, target: ti < 0 || pos <= ti ? stop.sid : j.target };
}

/** Removing the target stop moves guidance to the stop that followed it (or the destination). */
export function removeStopFrom(j: Leg, sid: string): Leg {
  const i = j.stops.findIndex((s) => s.sid === sid);
  if (i < 0) return j;
  const stops = j.stops.filter((_, k) => k !== i);
  return { stops, target: j.target === sid ? stops[i]?.sid ?? null : j.target };
}

/** Consecutive qualifying fixes needed before a stop counts as reached (one noisy jump never completes a stop). */
export const STOP_ARRIVAL_FIXES = 2;

/**
 * One fix of stop-arrival confirmation. Qualifies only when guidance is on-route (tracking/arrived), the fix is
 * fresh and accurate (same limits as room checks), and the traveller is within ARRIVE_M of the stop: either along
 * the route leg (legRemainingM, measured on the route being driven, so a parallel road does not count) or in a
 * straight line. Returns the new count; the stop is reached when it reaches STOP_ARRIVAL_FIXES.
 */
export function stopArrivalStep(count: number, o: {
  status: NavView["status"]; accuracyM: number; fixAgeMs: number; legRemainingM: number | null; distToStopM: number;
}): number {
  const onRoute = o.status === "tracking" || o.status === "arrived";
  const good = o.accuracyM <= MAX_ACCURACY_M && o.fixAgeMs <= MAX_FIX_AGE_MS;
  const near = o.distToStopM <= ARRIVE_M || (o.legRemainingM !== null && o.legRemainingM <= ARRIVE_M);
  return onRoute && good && near ? count + 1 : 0;
}
