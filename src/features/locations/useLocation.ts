"use client";
import { useEffect, useRef, useState } from "react";
import { onDisconnect, onValue, ref, remove, serverTimestamp, set } from "firebase/database";
import { LOCATION_WRITE_INTERVAL_MS } from "@shared/constants";
import { db } from "@/lib/firebase/client";
import { clientError, toAppError, type AppError } from "@/lib/errors/appError";
import { registerSignOutCleanup } from "@/features/auth/AuthProvider";
import { geolocationSupported, validHeading } from "./geo";

export interface Position {
  lat: number;
  lng: number;
  accuracy: number;
  heading: number | null;
  capturedAt: number;
}

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const on = () => setVisible(document.visibilityState === "visible");
    on();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/**
 * Foreground position watch. Browsers only deliver positions to visible pages (W3C Geolocation),
 * so the watch is stopped while hidden and restarted (fresh fix) when visible again.
 */
export function useWatchPosition(enabled: boolean) {
  const visible = usePageVisible();
  const [position, setPosition] = useState<Position | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const active = enabled && visible;

  useEffect(() => {
    if (!active) return;
    if (!geolocationSupported()) { setError(clientError("GEO_UNSUPPORTED")); return; }
    setError(null);
    const onPos = (p: GeolocationPosition) => {
      setError(null);
      setPosition({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, heading: validHeading(p.coords.heading), capturedAt: p.timestamp });
    };
    const opts = { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 };
    const id = navigator.geolocation.watchPosition(onPos, (e) => setError(toAppError(e)), opts);
    // Some devices stop emitting watch updates while stationary; ask for a genuinely new fix periodically
    // so the host's position stays fresh enough for first-join checks (ROOM-10).
    const poll = window.setInterval(() => navigator.geolocation.getCurrentPosition(onPos, () => undefined, opts), LOCATION_WRITE_INTERVAL_MS * 2);
    return () => { navigator.geolocation.clearWatch(id); window.clearInterval(poll); };
  }, [active]);

  return { position, error, paused: enabled && !visible };
}

/**
 * LOC-01/02: publishes the latest own fix to rooms/{r}/locations/{uid} at most every 4 s, only when a
 * new fix exists (a timer cannot manufacture fresh positions). Stopping sharing removes the record.
 */
export function useRoomLocationSharing(roomId: string, uid: string | undefined, sharing: boolean) {
  const { position, error, paused } = useWatchPosition(sharing);
  const lastWrite = useRef(0);
  const lastCaptured = useRef(0);
  const [writeError, setWriteError] = useState<AppError | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);

  useEffect(() => {
    if (!sharing || !uid || !position) return;
    const now = Date.now();
    if (position.capturedAt <= lastCaptured.current || now - lastWrite.current < LOCATION_WRITE_INTERVAL_MS) return;
    lastWrite.current = now;
    lastCaptured.current = position.capturedAt;
    const record: Record<string, unknown> = {
      lat: position.lat, lng: position.lng, accuracy: Math.min(position.accuracy, 100_000),
      ageMs: Math.min(600_000, Math.max(0, now - position.capturedAt)), ts: serverTimestamp(),
    };
    if (position.heading !== null) record.heading = position.heading;
    set(ref(db(), `rooms/${roomId}/locations/${uid}`), record)
      .then(() => { setWriteError(null); setLastSentAt(Date.now()); })
      .catch((e) => setWriteError(toAppError(e))); // never queued as "sent": the next fresh fix retries
  }, [position, sharing, uid, roomId]);

  // Explicit stop (true -> false) removes own latest location (privacy). Also on sign-out.
  // Merely opening the page without sharing does not delete the last-known position.
  const wasSharing = useRef(false);
  useEffect(() => {
    if (!uid) return;
    const removeOwn = () => remove(ref(db(), `rooms/${roomId}/locations/${uid}`)).catch(() => undefined);
    if (!sharing) {
      if (wasSharing.current) void removeOwn();
      wasSharing.current = false;
      return;
    }
    wasSharing.current = true;
    return registerSignOutCleanup(removeOwn);
  }, [sharing, uid, roomId]);

  return { position, error: error ?? writeError, paused, lastSentAt };
}

/** RTDB connection presence for an active member (separate from membership and GPS freshness). */
export function usePresence(roomId: string, uid: string | undefined, enabled: boolean) {
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    if (!enabled || !uid) return;
    const presRef = ref(db(), `rooms/${roomId}/presence/${uid}`);
    const unsub = onValue(ref(db(), ".info/connected"), (s) => {
      const isOn = s.val() === true;
      setConnected(isOn);
      if (!isOn) return;
      onDisconnect(presRef).set({ state: "disconnected", lastChanged: serverTimestamp() })
        .then(() => set(presRef, { state: "connected", lastChanged: serverTimestamp() }))
        .catch(() => undefined); // fails after leaving: expected, presence is optional
    });
    return () => {
      unsub();
      onDisconnect(presRef).cancel().catch(() => undefined);
      set(presRef, { state: "disconnected", lastChanged: serverTimestamp() }).catch(() => undefined);
    };
  }, [roomId, uid, enabled]);
  return connected;
}
