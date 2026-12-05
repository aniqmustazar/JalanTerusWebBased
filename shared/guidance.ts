// Foreground, best-effort web guidance computed from real route data (no native turn-by-turn engine).
// Progress = distance travelled ALONG the backend route polyline, never elapsed time or simulated movement.
import { MAX_ACCURACY_M, MAX_FIX_AGE_MS } from "./constants";
import { distanceM } from "./geo";
import type { LatLng, RouteGeometry } from "./types";

/** ENGINEERING DEFAULT: farther than this (plus GPS uncertainty, capped) from the route line counts as off-route. */
export const OFF_ROUTE_M = 60;
/** Fixes worse than this are too vague to move progress or declare off-route. */
export const WEAK_GPS_M = 100;
/** Within this remaining distance (or this close to the end point) counts as arrived. */
export const ARRIVE_M = 30;
/** Search window around the previous progress, so a parallel/overlapping road cannot jump far ahead. */
const BACK_WINDOW_M = 40;
const AHEAD_WINDOW_M = 400;
/** Small backward movement is GPS jitter, not a U-turn: keep the previous progress. */
const JITTER_BACK_M = 15;
/** Off-route must persist for this many consecutive fixes and this long before it is reported. */
const OFF_ROUTE_FIXES = 2;
const OFF_ROUTE_MIN_MS = 4_000;

export interface Track {
  path: LatLng[];
  /** cum[i] = metres along the path at vertex i. */
  cum: number[];
  length: number;
  /** Metres along the path where each step ends (step distances scaled onto the real path length). */
  stepEnds: number[];
}

export function buildTrack(route: Pick<RouteGeometry, "steps"> & { distanceM?: number }, path: LatLng[]): Track {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + distanceM(path[i - 1], path[i]));
  const length = cum[cum.length - 1] ?? 0;
  const steps = route.steps ?? [];
  // The backend caps the step list; scaling capped steps by their own sum would stretch them over the whole route.
  const total = Math.max(steps.reduce((s, x) => s + Math.max(0, x.distanceM), 0), route.distanceM ?? 0);
  let run = 0;
  const stepEnds = steps.map((s, i) => {
    run += Math.max(0, s.distanceM);
    return total > 0 ? (run / total) * length : ((i + 1) / steps.length) * length;
  });
  return { path, cum, length, stepEnds };
}

/** Projection of p onto segment ab (equirectangular, fine at city scale): distance and fraction t along ab. */
function project(p: LatLng, a: LatLng, b: LatLng): { d: number; t: number } {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const ax = a.lng * k, ay = a.lat, dx = b.lng * k - ax, dy = b.lat - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.lng * k - ax) * dx + (p.lat - ay) * dy) / len2));
  return { d: distanceM(p, { lat: ay + t * dy, lng: (ax + t * dx) / k }), t };
}

/** Where p lies along the track. Prefers the window around prevAlong; re-acquires globally only when clearly on the route. */
export function locateOnTrack(track: Track, p: LatLng, prevAlong: number | null): { alongM: number; offsetM: number } | null {
  const { path, cum } = track;
  if (path.length < 2) return null;
  const lo = prevAlong === null ? -Infinity : prevAlong - BACK_WINDOW_M;
  const hi = prevAlong === null ? Infinity : prevAlong + AHEAD_WINDOW_M;
  let win: { alongM: number; offsetM: number } | null = null;
  let all: { alongM: number; offsetM: number } | null = null;
  for (let i = 1; i < path.length; i++) {
    const { d, t } = project(p, path[i - 1], path[i]);
    const along = cum[i - 1] + t * (cum[i] - cum[i - 1]);
    if (!all || d < all.offsetM) all = { alongM: along, offsetM: d };
    if (along >= lo && along <= hi && (!win || d < win.offsetM)) win = { alongM: along, offsetM: d };
  }
  if (win && win.offsetM <= OFF_ROUTE_M) return win;
  if (all && all.offsetM <= OFF_ROUTE_M) return all;
  return win ?? all;
}

/** Metres along the track of p's closest point at or after fromM. */
function alongFrom(track: Track, p: LatLng, fromM: number): number {
  let best = { d: Infinity, along: fromM };
  for (let i = 1; i < track.path.length; i++) {
    if (track.cum[i] < fromM) continue;
    const { d, t } = project(p, track.path[i - 1], track.path[i]);
    if (d < best.d) best = { d, along: Math.max(fromM, track.cum[i - 1] + t * (track.cum[i] - track.cum[i - 1])) };
  }
  return best.along;
}

/**
 * Stops still ahead of the traveller's progress on this route, in order (stops are located in route order, so an
 * out-and-back route cannot place a later stop behind an earlier one). Rerouting uses this so completed stops are
 * never revisited. No progress yet → all stops.
 */
export function stopsAhead<T extends LatLng>(stops: T[], track: Track, alongM: number | null): T[] {
  if (alongM === null || track.path.length < 2) return stops;
  let from = 0;
  return stops.filter((stop) => { from = alongFrom(track, stop, from); return from > alongM; });
}

export interface NavFix extends LatLng { accuracy: number; capturedAt: number }

export const REROUTE_AUTO_COOLDOWN_MS = 30_000;
export const REROUTE_MANUAL_COOLDOWN_MS = 5_000;
export const REROUTE_MAX_AUTO = 3;

/**
 * May a reroute request start now? Only "go" sends a request (and only then does an automatic attempt count).
 * One request at a time; cooldown since the last real request; fresh fix within the accuracy limit.
 */
export function rerouteGate(o: { now: number; manual: boolean; running: boolean; lastRequestAt: number; autoAttempts: number; fix: NavFix | null }):
  "busy" | "capped" | "cooldown" | "needsFix" | "go" {
  if (o.running) return "busy";
  if (!o.manual && o.autoAttempts >= REROUTE_MAX_AUTO) return "capped";
  if (o.now - o.lastRequestAt < (o.manual ? REROUTE_MANUAL_COOLDOWN_MS : REROUTE_AUTO_COOLDOWN_MS)) return "cooldown";
  if (!o.fix || !(o.fix.accuracy <= MAX_ACCURACY_M) || o.now - o.fix.capturedAt > MAX_FIX_AGE_MS) return "needsFix";
  return "go";
}

export interface TrackerState {
  alongM: number | null;
  offFixes: number;
  offSince: number | null;
  lastFixAt: number;
  lastStatus: NavView["status"];
}

export const initialTracker = (): TrackerState => ({ alongM: null, offFixes: 0, offSince: null, lastFixAt: 0, lastStatus: "waiting" });

export interface NavView {
  status: "waiting" | "weakSignal" | "tracking" | "offRoute" | "arrived";
  accuracyM: number | null;
  alongM: number;
  remainingM: number;
  /** Index of the step currently being driven. */
  stepIndex: number;
  /** The next manoeuvre (start of the following step), or null when the next event is arrival. */
  next: { maneuver?: string; instruction: string; distanceM: number } | null;
}

/** Pure tracker step: one fresh fix in, new state + view out. Old or duplicate fixes are ignored. */
export function advanceTracker(route: Pick<RouteGeometry, "steps">, track: Track, prev: TrackerState, fix: NavFix): { state: TrackerState; view: NavView } {
  if (fix.capturedAt <= prev.lastFixAt) return { state: prev, view: viewFor(route, track, prev.alongM ?? 0, prev.lastStatus, fix.accuracy) };
  const done = (s: Omit<TrackerState, "lastStatus">, status: NavView["status"]) =>
    ({ state: { ...s, lastStatus: status }, view: viewFor(route, track, s.alongM ?? 0, status, fix.accuracy) });

  if (!Number.isFinite(fix.accuracy) || fix.accuracy > WEAK_GPS_M) return done({ ...prev, lastFixAt: fix.capturedAt }, "weakSignal");
  const loc = locateOnTrack(track, fix, prev.alongM);
  if (!loc) return done({ ...prev, lastFixAt: fix.capturedAt }, "waiting");

  const isOff = loc.offsetM > OFF_ROUTE_M + Math.min(fix.accuracy, 50);
  let along = prev.alongM;
  if (!isOff) {
    along = loc.alongM;
    if (prev.alongM !== null && along < prev.alongM && prev.alongM - along < JITTER_BACK_M) along = prev.alongM;
  }
  const offFixes = isOff ? prev.offFixes + 1 : 0;
  const offSince = isOff ? prev.offSince ?? fix.capturedAt : null;
  const s = { alongM: along, offFixes, offSince, lastFixAt: fix.capturedAt };

  const end = track.path[track.path.length - 1];
  const remaining = Math.max(0, track.length - (along ?? 0));
  if (along !== null && !isOff && (remaining <= ARRIVE_M || (end && distanceM(fix, end) <= ARRIVE_M))) return done(s, "arrived");
  const offConfirmed = isOff && offFixes >= OFF_ROUTE_FIXES && fix.capturedAt - (offSince ?? fix.capturedAt) >= OFF_ROUTE_MIN_MS;
  return done(s, offConfirmed ? "offRoute" : along === null ? "waiting" : "tracking");
}

function viewFor(route: Pick<RouteGeometry, "steps">, track: Track, alongM: number, status: NavView["status"], accuracyM: number | null): NavView {
  const steps = route.steps ?? [];
  let i = track.stepEnds.findIndex((e) => e > alongM + 0.5);
  if (i < 0) i = Math.max(0, steps.length - 1);
  const following = steps[i + 1];
  const next = following
    ? { maneuver: following.maneuver, instruction: following.instruction ?? "", distanceM: Math.max(0, Math.round(track.stepEnds[i] - alongM)) }
    : null;
  return { status, accuracyM, alongM, remainingM: Math.max(0, Math.round(track.length - alongM)), stepIndex: i, next };
}

/** Remaining time estimated proportionally from the PLANNED duration — not a live-traffic ETA. */
export function estimateRemainingSec(route: Pick<RouteGeometry, "etaSec">, track: Track, remainingM: number): number {
  return track.length > 0 ? Math.round(route.etaSec * Math.min(1, remainingM / track.length)) : route.etaSec;
}

export function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km` : `${Math.max(0, Math.round(m / 10) * 10)} m`;
}

export function formatDuration(sec: number): string {
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${min % 60} min`;
}

export function formatAge(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}
