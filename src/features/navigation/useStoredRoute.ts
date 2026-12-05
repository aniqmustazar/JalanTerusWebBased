"use client";
import { useMemo } from "react";
import { parseStoredRoute } from "@shared/routeData";
import type { CopilotRoute, SharedRoute } from "@shared/types";
import { useRtdbValue, type Parsed } from "@/hooks/useRtdb";

/**
 * Live stored route with RTDB-omitted empty `stops`/`steps` restored to []. States stay distinct:
 * loading · ready (null = no route yet) · invalid (malformed data, never rendered as a route) · error.
 */
export function useStoredRoute<T extends SharedRoute | CopilotRoute>(path: string | null): Parsed<T> {
  const live = useRtdbValue<unknown>(path);
  return useMemo<Parsed<T>>(() => {
    if (live.status !== "ready" || live.value === null) return live as Parsed<T>;
    const r = parseStoredRoute<T>(live.value);
    return r.ok ? { status: "ready", value: r.route } : { status: "invalid", problem: r.problem };
  }, [live]);
}
