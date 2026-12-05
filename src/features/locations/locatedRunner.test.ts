// Located command flow: no request before a qualifying fix, one at a time, cancellation, honest error kinds.
import { FirebaseError } from "firebase/app";
import { describe, expect, it, vi } from "vitest";
import type { Fix } from "@shared/types";
import { clientError, toAppError } from "@/lib/errors/appError";
import { inaccurateError, type FixProgress } from "./geo";
import { locatedRunner, type LocatedPhase } from "./locatedRunner";

const FIX: Fix = { lat: 3.1, lng: 101.7, accuracy: 20, ageMs: 100 };
type GetFix = (o: { signal?: AbortSignal; onProgress?: (p: FixProgress) => void }) => Promise<{ fix: Fix; capturedAt: number; heading: null }>;

function setup() {
  let resolveFix!: (f: Fix) => void, rejectFix!: (e: unknown) => void;
  let opts!: Parameters<GetFix>[0];
  const getFix: GetFix = (o) => { opts = o; return new Promise((res, rej) => {
    resolveFix = (f) => res({ fix: f, capturedAt: 0, heading: null }); rejectFix = rej;
    o.signal?.addEventListener("abort", () => rej(clientError("CANCELLED")));
  }); };
  const phases: LocatedPhase[] = [];
  const runner = locatedRunner({ getFix: getFix as never, onPhase: (p) => phases.push(p) });
  return { runner, phases, resolveFix: (f: Fix) => resolveFix(f), rejectFix: (e: unknown) => rejectFix(e), progress: (m: number) => opts.onProgress?.({ bestAccuracyM: m, readings: 1 }) };
}

describe("locatedRunner", () => {
  it("sends once, only after a qualifying fix; phases show real progress", async () => {
    const t = setup();
    const send = vi.fn(async (f: Fix) => ({ roomId: "r1", at: f.accuracy }));
    const p = t.runner.run(send);
    t.progress(117);
    expect(send).not.toHaveBeenCalled();
    t.resolveFix(FIX);
    await expect(p).resolves.toEqual({ roomId: "r1", at: 20 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(t.phases).toEqual([{ k: "locating", bestAccuracyM: null }, { k: "locating", bestAccuracyM: 117 }, { k: "sending" }, { k: "idle" }]);
  });
  it("a second start while running is ignored (no duplicate submission)", async () => {
    const t = setup();
    const send = vi.fn(async () => "ok");
    const first = t.runner.run(send);
    expect(await t.runner.run(send)).toBeUndefined();
    t.resolveFix(FIX);
    await first;
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("cancel stops acquisition: nothing is sent, state returns to idle, retry works", async () => {
    const t = setup();
    const send = vi.fn(async () => "ok");
    const p = t.runner.run(send);
    t.runner.cancel();
    await expect(p).rejects.toMatchObject({ code: "CANCELLED" });
    t.resolveFix(FIX); // late fix for the cancelled operation
    await Promise.resolve();
    expect(send).not.toHaveBeenCalled();
    expect(t.runner.busy()).toBe(false);
    expect(t.phases.at(-1)).toEqual({ k: "idle" });
    const again = t.runner.run(send);
    t.resolveFix(FIX);
    await expect(again).resolves.toBe("ok");
  });
  it("acquisition failure (nothing sent) and post-submission uncertainty stay different", async () => {
    const t = setup();
    const send = vi.fn(async () => { throw new FirebaseError("functions/unavailable", "x"); });
    const a = t.runner.run(send);
    t.rejectFix(inaccurateError(117));
    const ea = toAppError(await a.catch((e) => e));
    expect(ea).toMatchObject({ code: "LOCATION_INACCURATE", saved: "nothing" });
    expect(send).not.toHaveBeenCalled();
    const b = t.runner.run(send);
    t.resolveFix(FIX);
    const eb = toAppError(await b.catch((e) => e));
    expect(eb).toMatchObject({ code: "NETWORK", saved: "unknown", uncertain: true });
  });
});
