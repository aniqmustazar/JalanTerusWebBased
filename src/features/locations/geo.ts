"use client";
import { MAX_ACCURACY_M } from "@shared/constants";
import { validateFix } from "@shared/rules";
import type { Fix } from "@shared/types";
import { appError, clientError, type AppError } from "@/lib/errors/appError";

export function geolocationSupported(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator && window.isSecureContext;
}

/** One fresh high-accuracy fix for a command (join, create, SOS). ageMs is measured just before sending. */
export function getFreshFix(timeoutMs = 15_000): Promise<{ fix: Fix; capturedAt: number; heading: number | null }> {
  return new Promise((resolve, reject) => {
    if (!geolocationSupported()) { reject(clientError("GEO_UNSUPPORTED")); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ fix: toFix(p), capturedAt: p.timestamp, heading: validHeading(p.coords.heading) }),
      (e) => reject(e),
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs },
    );
  });
}

/** Accuracy too coarse for room checks: keeps the measured accuracy and the requirement. Nothing was sent. */
export function inaccurateError(bestM: number): AppError {
  return appError({
    code: "LOCATION_INACCURATE",
    message: `Your location is only accurate to about ±${Math.round(bestM)} m. Room actions need ±${MAX_ACCURACY_M} m or better.`,
    action: "On a phone: allow precise location and move outdoors or near a window. On a laptop: keep Wi-Fi on (laptops often cannot reach ±50 m; a phone on the HTTPS address works best). Then retry. The browser decides accuracy; the app cannot force GPS.",
    saved: "nothing",
  });
}

const GEO_CODE = { 1: "GEO_DENIED", 2: "GEO_UNAVAILABLE", 3: "GEO_TIMEOUT" } as const;

export interface FixProgress { bestAccuracyM: number | null; readings: number }

/**
 * Fresh fix for room actions (create, join, nearby). Watches (high accuracy) for up to maxWaitMs and resolves the
 * first reading that passes the backend's own rule (validateFix: valid, ≤ 30 s old, ≤ requiredM). Never relaxes
 * the limit. Settles exactly once and always clears its watch and timer (success, failure, timeout, abort).
 * Rejections are normalized AppErrors, chosen by what actually happened:
 * denied (immediately) · coarse readings only → LOCATION_INACCURATE with the best accuracy measured ·
 * only stale/invalid readings → GEO_STALE · no reading → the device's last error (unavailable/timeout) or GEO_TIMEOUT.
 */
export function getAccurateFix(opts: { requiredM?: number; maxWaitMs?: number; signal?: AbortSignal; onProgress?: (p: FixProgress) => void } = {}): Promise<{ fix: Fix; capturedAt: number; heading: number | null }> {
  const { requiredM = MAX_ACCURACY_M, maxWaitMs = 20_000, signal, onProgress } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(clientError("CANCELLED")); return; }
    if (!geolocationSupported()) { reject(clientError("GEO_UNSUPPORTED")); return; }
    const geo = navigator.geolocation;
    let settled = false;
    let watchId: number | null = null;
    let best: number | null = null;
    let readings = 0, unusable = 0;
    let lastCode: 1 | 2 | 3 | null = null;
    const finish = (fn: () => void) => {
      if (settled) return; // late callbacks of a finished operation never change anything
      settled = true;
      if (watchId !== null) geo.clearWatch(watchId);
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      fn();
    };
    const onAbort = () => finish(() => reject(clientError("CANCELLED")));
    const timer = setTimeout(() => finish(() => reject(
      best !== null ? inaccurateError(best)
        : unusable ? clientError("GEO_STALE")
        : clientError(lastCode ? GEO_CODE[lastCode] : "GEO_TIMEOUT"),
    )), maxWaitMs);
    signal?.addEventListener("abort", onAbort);
    watchId = geo.watchPosition((p) => {
      if (settled) return;
      const fix = toFix(p);
      const check = validateFix(fix);
      if (!check.ok && check.reason !== "LOCATION_INACCURATE") { unusable++; return; } // stale or invalid: never accepted
      readings++;
      best = best === null ? fix.accuracy : Math.min(best, fix.accuracy);
      onProgress?.({ bestAccuracyM: best, readings });
      if (fix.accuracy <= requiredM && check.ok) finish(() => resolve({ fix, capturedAt: p.timestamp, heading: validHeading(p.coords.heading) }));
    }, (e) => {
      if (settled) return;
      lastCode = e.code === 1 || e.code === 2 || e.code === 3 ? e.code : 2;
      if (e.code === 1) finish(() => reject(clientError("GEO_DENIED")));
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: maxWaitMs });
    if (settled) geo.clearWatch(watchId); // a synchronous callback may already have settled before watchId was known
  });
}

export function toFix(p: GeolocationPosition): Fix {
  return {
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    accuracy: p.coords.accuracy,
    ageMs: Math.max(0, Date.now() - p.timestamp),
  };
}

export const validHeading = (h: number | null) => (h !== null && Number.isFinite(h) && h >= 0 && h <= 360 ? h : null);
