"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_ACCURACY_M } from "@shared/constants";
import { bearingDeg, decodePolyline, distanceM } from "@shared/geo";
import { advanceTracker, buildTrack, initialTracker, rerouteGate, type NavView, type TrackerState } from "@shared/guidance";
import { STOP_ARRIVAL_FIXES, stopArrivalStep, type Stop } from "@shared/journey";
import type { LatLng, RouteGeometry } from "@shared/types";
import { toAppError, type AppError } from "@/lib/errors/appError";
import type { Position } from "@/features/locations/useLocation";

/** Route progress from real fixes along the real route line. Resets whenever the route geometry is replaced. */
export function useRouteProgress(route: RouteGeometry, position: Position | null) {
  const path = useMemo(() => decodePolyline(route.polyline), [route.polyline]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const track = useMemo(() => buildTrack(route, path), [path, route.steps, route.distanceM]);
  const tracker = useRef<{ track: typeof track; state: TrackerState }>({ track, state: initialTracker() });
  const [view, setView] = useState<NavView | null>(null);

  useEffect(() => {
    if (tracker.current.track !== track) { tracker.current = { track, state: initialTracker() }; setView(null); }
    if (!position) return;
    const r = advanceTracker(route, track, tracker.current.state, position);
    tracker.current.state = r.state;
    setView(r.view);
    // position identity changes once per fix; route/track handled above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, track]);

  return { path, track, view };
}

/**
 * Display heading: the browser's course while moving, otherwise the bearing of real displacement ≥ 12 m
 * with a usable fix. Stationary jitter never rotates anything; the last good heading is kept.
 */
export function useMovementHeading(position: Position | null): number | null {
  const anchor = useRef<LatLng | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  useEffect(() => {
    if (!position || position.accuracy > MAX_ACCURACY_M) return;
    if (position.heading !== null) { setHeading(position.heading); anchor.current = position; return; }
    if (!anchor.current) { anchor.current = position; return; }
    if (distanceM(anchor.current, position) >= 12) {
      setHeading(bearingDeg(anchor.current, position));
      anchor.current = position;
    }
  }, [position]);
  return heading;
}

export type CameraMode = "preview" | "follow" | "overview" | "free";

/** Camera intent shared by the map (which applies it) and the overlay buttons (which change it). */
export function useNavCamera(initial: CameraMode = "preview") {
  const [mode, setMode] = useState<CameraMode>(initial);
  // A deliberate pan/zoom stops following/overview until the user taps Recenter.
  const onUserMove = useCallback(() => setMode("free"), []);
  return useMemo(() => ({ mode, setMode, onUserMove }), [mode, onUserMove]);
}
export type NavCamera = ReturnType<typeof useNavCamera>;

export type RecalcState = { k: "idle" } | { k: "running" } | { k: "failed"; error: AppError } | { k: "needsFix" };

/**
 * Controlled recalculation (limits in shared rerouteGate): fresh fix within the accuracy limit, one request at a
 * time, cooldowns, at most 3 automatic attempts per off-route episode — counted only when a request really starts.
 * Results from superseded requests are ignored and the last valid route stays in place when a request fails.
 */
export function useRecalculation<T>(opts: {
  enabled: boolean; offRoute: boolean; position: Position | null;
  fetch: ((origin: LatLng) => Promise<T>) | undefined; apply: (result: T) => void;
}) {
  const { enabled, offRoute, position, fetch, apply } = opts;
  const [state, setState] = useState<RecalcState>({ k: "idle" });
  const seq = useRef(0);
  const running = useRef(false);
  const lastAt = useRef(0);
  const autoAttempts = useRef(0);
  const live = useRef({ fetch, apply });
  live.current = { fetch, apply };
  useEffect(() => () => { seq.current++; }, []); // unmount: ignore anything still in flight

  const trigger = useCallback(async (manual: boolean) => {
    const f = live.current.fetch;
    if (!f) return;
    const now = Date.now();
    const gate = rerouteGate({ now, manual, running: running.current, lastRequestAt: lastAt.current, autoAttempts: autoAttempts.current, fix: position });
    if (gate === "needsFix") setState({ k: "needsFix" });
    if (gate !== "go" || !position) return;
    running.current = true; lastAt.current = now;
    if (!manual) autoAttempts.current++;
    const id = ++seq.current;
    setState({ k: "running" });
    try {
      const result = await f({ lat: position.lat, lng: position.lng });
      if (id !== seq.current) return;
      live.current.apply(result);
      setState({ k: "idle" });
    } catch (e) {
      if (id === seq.current) setState({ k: "failed", error: toAppError(e) });
    } finally {
      if (id === seq.current) running.current = false;
    }
  }, [position]);

  useEffect(() => {
    if (!offRoute) { autoAttempts.current = 0; return; } // back on route: a new episode gets fresh attempts
    if (enabled) void trigger(false);
  }, [offRoute, enabled, position, trigger]);

  return { state, recalculate: () => void trigger(true), available: !!fetch };
}

/**
 * N01: fires onArrive(sid) once per stop occurrence after STOP_ARRIVAL_FIXES consecutive qualifying fixes
 * (fresh, accurate, on-route, within ARRIVE_M — see shared/journey.ts). legRemainingM is measured on the route
 * being driven. Returns `retry` so a caller whose arrival command failed can let the next fixes try again.
 */
export function useStopArrival(stop: Stop | null, view: NavView | null, position: Position | null, legRemainingM: number | null, onArrive: (sid: string) => void) {
  const count = useRef(0);
  const fired = useRef<string | null>(null);
  const live = useRef(onArrive);
  live.current = onArrive;
  const sid = stop?.sid ?? null;
  useEffect(() => { count.current = 0; }, [sid]);
  useEffect(() => {
    if (!stop || !view || !position || fired.current === stop.sid) return;
    count.current = stopArrivalStep(count.current, {
      status: view.status, accuracyM: position.accuracy, fixAgeMs: Date.now() - position.capturedAt, legRemainingM, distToStopM: distanceM(position, stop),
    });
    if (count.current >= STOP_ARRIVAL_FIXES) { fired.current = stop.sid; live.current(stop.sid); }
    // one evaluation per fix
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position]);
  return useCallback(() => { fired.current = null; count.current = 0; }, []);
}
