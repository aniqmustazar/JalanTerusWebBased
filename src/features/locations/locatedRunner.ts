import type { Fix } from "@shared/types";
import { clientError } from "@/lib/errors/appError";
import type { FixProgress, getAccurateFix } from "./geo";

export type LocatedPhase = { k: "idle" } | { k: "locating"; bestAccuracyM: number | null } | { k: "sending" };

/**
 * One operation at a time: acquire a qualifying fix, then send exactly once. Nothing is sent before a qualifying fix,
 * a second start while one runs is ignored (no duplicate submission), and cancel() stops acquisition and cleans up.
 * A request that was already sent cannot be recalled; its result is reported as usual.
 */
export function locatedRunner(deps: { getFix: typeof getAccurateFix; onPhase: (p: LocatedPhase) => void }) {
  let current: AbortController | null = null;
  return {
    busy: () => current !== null,
    cancel: () => current?.abort(),
    /** Resolves undefined when ignored (already running); rejects with the acquisition or send error. */
    async run<T>(send: (fix: Fix) => Promise<T>): Promise<T | undefined> {
      if (current) return undefined;
      const ctl = new AbortController();
      current = ctl;
      deps.onPhase({ k: "locating", bestAccuracyM: null });
      try {
        const { fix } = await deps.getFix({
          signal: ctl.signal,
          onProgress: (p: FixProgress) => { if (current === ctl) deps.onPhase({ k: "locating", bestAccuracyM: p.bestAccuracyM }); },
        });
        if (ctl.signal.aborted) throw clientError("CANCELLED");
        deps.onPhase({ k: "sending" });
        return await send(fix);
      } finally {
        if (current === ctl) { current = null; deps.onPhase({ k: "idle" }); }
      }
    },
  };
}
