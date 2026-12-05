"use client";
import { get, ref } from "firebase/database";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_FIX_AGE_MS, SOS_CANCELLED_MESSAGE, SOS_CONFIRM_MS } from "@shared/constants";
import type { SosIncident } from "@shared/types";
import { db } from "@/lib/firebase/client";
import { toAppError, type AppError } from "@/lib/errors/appError";
import { sosCmd } from "@/lib/repositories/commands";
import { getFreshFix } from "@/features/locations/geo";
import type { Position } from "@/features/locations/useLocation";

type Loc = { lat: number; lng: number; accuracy: number | null; capturedAt: number } | null;

export type SosSendState =
  | { k: "idle"; message?: string }
  | { k: "confirming"; id: string; deadline: number }
  | { k: "sending"; id: string }
  | { k: "notSent"; id: string; error: AppError }          // backend definitively refused; retry reuses id + location
  | { k: "unknown"; id: string; error: AppError }          // response lost; reconcile by id before retrying
  | { k: "active"; id: string; askDetails: boolean };

/**
 * Revised SOS flow (Khai branch → real backend): opening starts a 5-second confirmation window.
 * Confirm sends; Cancel or expiry sends nothing ("SOS cancelled — no alert sent."). One stable client
 * incident id and one activation location per request make retries idempotent.
 */
export function useSosSender(roomId: string, uid: string, myPosition: Position | null) {
  const [state, setState] = useState<SosSendState>({ k: "idle" });
  const loc = useRef<Loc>(null);
  const inFlight = useRef(false);
  const posRef = useRef(myPosition);
  posRef.current = myPosition;
  const stateRef = useRef(state);
  stateRef.current = state;

  const open = useCallback(() => {
    {
      const s = stateRef.current;
      if (s.k === "confirming" || s.k === "sending" || s.k === "unknown") return; // repeated taps keep the same prompt
      const id = crypto.randomUUID();
      loc.current = null;
      const p = posRef.current;
      if (p && Date.now() - p.capturedAt <= MAX_FIX_AGE_MS) {
        loc.current = { lat: p.lat, lng: p.lng, accuracy: p.accuracy, capturedAt: p.capturedAt };
      } else {
        // Try one fresh fix during the confirmation window; never block or fake the location.
        getFreshFix(SOS_CONFIRM_MS - 500).then(({ fix, capturedAt }) => {
          if (!loc.current) loc.current = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, capturedAt };
        }).catch(() => undefined);
      }
      setState({ k: "confirming", id, deadline: Date.now() + SOS_CONFIRM_MS });
    }
  }, []);

  const cancel = useCallback(() => {
    setState((s) => (s.k === "confirming" ? { k: "idle", message: SOS_CANCELLED_MESSAGE } : s));
  }, []);

  // Expiry sends nothing — there is no automatic send at zero.
  useEffect(() => {
    if (state.k !== "confirming") return;
    const t = window.setTimeout(() => setState((s) => (s.k === "confirming" && s.id === state.id ? { k: "idle", message: SOS_CANCELLED_MESSAGE } : s)), Math.max(0, state.deadline - Date.now()));
    return () => window.clearTimeout(t);
  }, [state]);

  const send = useCallback(async (id: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState({ k: "sending", id });
    const l = loc.current;
    try {
      await sosCmd.create(roomId, id, l ? { lat: l.lat, lng: l.lng, accuracy: l.accuracy, ageMs: Math.max(0, Date.now() - l.capturedAt) } : null);
      setState({ k: "active", id, askDetails: true });
    } catch (e) {
      const err = toAppError(e);
      setState(err.uncertain || err.saved === "unknown" ? { k: "unknown", id, error: err } : { k: "notSent", id, error: err });
    } finally { inFlight.current = false; }
  }, [roomId]);

  const confirm = useCallback(() => {
    if (state.k !== "confirming") return;
    if (Date.now() >= state.deadline) { setState({ k: "idle", message: SOS_CANCELLED_MESSAGE }); return; }
    void send(state.id);
  }, [state, send]);

  /** Checks whether the backend already accepted this id; never claims "not sent" without evidence. */
  const reconcile = useCallback(async () => {
    if (state.k !== "unknown" && state.k !== "notSent") return;
    const id = state.id;
    try {
      const snap = await get(ref(db(), `rooms/${roomId}/sos/${id}`));
      const inc = snap.val() as SosIncident | null;
      if (inc && inc.senderUid === uid) { setState({ k: "active", id, askDetails: true }); return; }
      void send(id); // same id + same activation location: idempotent on the backend
    } catch (e) {
      setState({ k: "unknown", id, error: toAppError(e) });
    }
  }, [state, roomId, uid, send]);

  const discard = useCallback(() => {
    // Only for a definitive refusal; an accepted incident is never "discarded" locally.
    setState((s) => (s.k === "notSent" ? { k: "idle" } : s));
  }, []);

  const closeDetails = useCallback(() => setState((s) => (s.k === "active" ? { ...s, askDetails: false } : s)), []);
  const reset = useCallback(() => setState({ k: "idle" }), []);

  return { state, open, cancel, confirm, reconcile, discard, closeDetails, reset };
}
