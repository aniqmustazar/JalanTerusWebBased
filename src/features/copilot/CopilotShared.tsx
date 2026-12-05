"use client";
import { useEffect, useRef, useState } from "react";
import { get, ref, serverTimestamp, set } from "firebase/database";
import { LOCATION_WRITE_INTERVAL_MS } from "@shared/constants";
import { parseStoredRoute } from "@shared/routeData";
import type { CopilotMeta, CopilotRoute } from "@shared/types";
import { useRtdbValue } from "@/hooks/useRtdb";
import { useStoredRoute } from "@/features/navigation/useStoredRoute";
import type { CameraMode } from "@/features/navigation/useNavigation";
import type { Position } from "@/features/locations/useLocation";
import { db } from "@/lib/firebase/client";
import { toAppError, type AppError } from "@/lib/errors/appError";

export function useCopilotSession(sessionId: string | null) {
  const meta = useRtdbValue<CopilotMeta>(sessionId ? `copilotSessions/${sessionId}/meta` : null);
  const route = useStoredRoute<CopilotRoute>(sessionId ? `copilotSessions/${sessionId}/route` : null);
  return { meta, route };
}

/** Tab-scoped hand-over between the Solo and Co-Pilot screens (sessionStorage; never shared, cleared on read). */
export const DRIVER_SESSION_KEY = "jt.copilotDriverSession";
const SOLO_JOURNEY_KEY = "jt.soloJourney";
const NAV_CAMERA_KEY = "jt.navCamera";

function stash(key: string, value: unknown) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable: start fresh */ } }
function take(key: string): unknown {
  try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
}
const CAMERA: CameraMode[] = ["preview", "follow", "overview", "free"];

export function stashCamera(mode: CameraMode) { stash(NAV_CAMERA_KEY, mode); }
export function takeCamera(): CameraMode | null { const m = take(NAV_CAMERA_KEY); return CAMERA.includes(m as CameraMode) ? (m as CameraMode) : null; }
/** Latest Co-Pilot route (stops = those still ahead) for Solo to continue with. */
export function stashSoloJourney(route: CopilotRoute) { stash(SOLO_JOURNEY_KEY, route); }
export function takeSoloJourney(): CopilotRoute | null {
  const raw = take(SOLO_JOURNEY_KEY);
  if (!raw) return null;
  const r = parseStoredRoute<CopilotRoute>(raw);
  return r.ok ? r.route : null;
}

/** One-time read of a session route the driver may read (null = none or unreadable). */
export async function readCopilotRoute(sessionId: string): Promise<CopilotRoute | null> {
  const raw = (await get(ref(db(), `copilotSessions/${sessionId}/route`))).val();
  if (raw === null) return null;
  const r = parseStoredRoute<CopilotRoute>(raw);
  return r.ok ? r.route : null;
}

/**
 * Publishes the driver's own latest fix to copilotSessions/{id}/driverFix (Rules: driver-only write, nobody reads)
 * so passenger edits are planned from where the driver is. Only new fixes, at most every 4 s.
 */
export function useDriverFixSharing(sessionId: string | null, position: Position | null): AppError | null {
  const lastWrite = useRef(0);
  const lastCaptured = useRef(0);
  const [error, setError] = useState<AppError | null>(null);
  useEffect(() => {
    if (!sessionId || !position) return;
    const now = Date.now();
    if (position.capturedAt <= lastCaptured.current || now - lastWrite.current < LOCATION_WRITE_INTERVAL_MS) return;
    lastWrite.current = now;
    lastCaptured.current = position.capturedAt;
    const record: Record<string, unknown> = {
      lat: position.lat, lng: position.lng, accuracy: Math.min(position.accuracy, 100_000),
      ageMs: Math.min(600_000, Math.max(0, now - position.capturedAt)), ts: serverTimestamp(),
    };
    if (position.heading !== null) record.heading = position.heading;
    set(ref(db(), `copilotSessions/${sessionId}/driverFix`), record).then(() => setError(null), (e) => setError(toAppError(e)));
  }, [sessionId, position]);
  return error;
}
