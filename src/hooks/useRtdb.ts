"use client";
import { useEffect, useState } from "react";
import { onValue, ref, type Query } from "firebase/database";
import { db } from "@/lib/firebase/client";
import { toAppError, type AppError } from "@/lib/errors/appError";

export type Live<T> = { status: "loading" } | { status: "ready"; value: T | null } | { status: "error"; error: AppError };

/**
 * Scoped live subscription to one RTDB path (never a whole collection). Detaches on unmount/path change.
 * Distinguishes loading, empty (value null) and error (e.g. permission denied after leaving).
 */
export function useRtdbValue<T>(path: string | null, makeQuery?: (path: string) => Query): Live<T> {
  const [state, setState] = useState<Live<T>>({ status: "loading" });
  useEffect(() => {
    if (!path) { setState({ status: "ready", value: null }); return; }
    setState({ status: "loading" });
    let q: Query;
    try { q = makeQuery ? makeQuery(path) : ref(db(), path); }
    catch (e) { setState({ status: "error", error: toAppError(e) }); return; }
    return onValue(q, (snap) => setState({ status: "ready", value: (snap.val() as T) ?? null }), (err) => setState({ status: "error", error: toAppError(err) }));
    // makeQuery is expected to be stable for a given path
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);
  return state;
}

/** A parsed subscription can also report data that exists but is malformed (never shown as valid). */
export type Parsed<T> = Live<T> | { status: "invalid"; problem: string };

export const valueOf = <T,>(l: Parsed<T>): T | null => (l.status === "ready" ? l.value : null);

/** Server clock offset so countdowns use server time (display only; the backend enforces deadlines). */
export function useServerTimeOffset(): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    try {
      return onValue(ref(db(), ".info/serverTimeOffset"), (s) => setOffset(Number(s.val()) || 0));
    } catch { return; }
  }, []);
  return offset;
}

/** Re-renders every `ms` while mounted (for countdowns and "updated Xs ago" labels). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}
