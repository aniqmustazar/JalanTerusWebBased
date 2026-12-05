"use client";
import { useEffect, useRef, useState } from "react";
import type { Fix } from "@shared/types";
import { useCommand } from "@/components/ui";
import { getAccurateFix } from "./geo";
import { locatedRunner, type LocatedPhase } from "./locatedRunner";

export type { LocatedPhase };

/** useCommand + location phases for room actions (create, join, nearby). Abandoning the screen cancels acquisition. */
export function useLocatedCommand() {
  const cmd = useCommand();
  const [phase, setPhase] = useState<LocatedPhase>({ k: "idle" });
  const runner = useRef<ReturnType<typeof locatedRunner> | null>(null);
  runner.current ??= locatedRunner({ getFix: getAccurateFix, onPhase: setPhase });
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; runner.current?.cancel(); }; }, []);
  /** undefined = ignored (already running), failed (see error) or the screen was left meanwhile (no late navigation). */
  async function run<T>(send: (fix: Fix) => Promise<T>): Promise<T | undefined> {
    const r = runner.current!;
    if (r.busy()) return undefined;
    const out = await cmd.run(() => r.run(send));
    return mounted.current ? out : undefined;
  }
  return { busy: cmd.busy || phase.k !== "idle", error: cmd.error, setError: cmd.setError, phase, run, cancel: () => runner.current?.cancel() };
}
