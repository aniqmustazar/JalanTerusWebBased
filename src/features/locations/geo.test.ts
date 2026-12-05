// getAccurateFix lifecycle with a mocked browser geolocation (no real GPS).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toAppError } from "@/lib/errors/appError";
import { getAccurateFix } from "./geo";

type Ok = (p: GeolocationPosition) => void;
type Err = (e: GeolocationPositionError) => void;
class FakeGeo {
  watches = new Map<number, { ok: Ok; err: Err }>();
  next = 1;
  sync: GeolocationPosition | null = null; // deliver a reading synchronously inside watchPosition
  watchPosition(ok: Ok, err: Err) { const id = this.next++; this.watches.set(id, { ok, err }); if (this.sync) ok(this.sync); return id; }
  clearWatch(id: number) { this.watches.delete(id); }
  emit(p: GeolocationPosition) { for (const w of [...this.watches.values()]) w.ok(p); }
  fail(code: 1 | 2 | 3) { for (const w of [...this.watches.values()]) w.err({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "" } as GeolocationPositionError); }
}
const pos = (accuracy: number, ageMs = 0, lat = 3.1): GeolocationPosition =>
  ({ coords: { latitude: lat, longitude: 101.7, accuracy, heading: null }, timestamp: Date.now() - ageMs } as unknown as GeolocationPosition);
const reasonOf = (p: Promise<unknown>) => p.then(() => "OK", (e) => toAppError(e));

let geo: FakeGeo;
beforeEach(() => {
  vi.useFakeTimers();
  geo = new FakeGeo();
  vi.stubGlobal("navigator", { geolocation: geo });
  vi.stubGlobal("window", { isSecureContext: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const clean = () => { expect(geo.watches.size).toBe(0); expect(vi.getTimerCount()).toBe(0); };

describe("getAccurateFix", () => {
  it("accepts a qualifying fix at once and cleans up", async () => {
    const p = getAccurateFix();
    geo.emit(pos(12));
    await expect(p).resolves.toMatchObject({ fix: { accuracy: 12 } });
    clean();
  });
  it("coarse readings then a qualifying one succeed; progress shows real accuracy only", async () => {
    const seen: Array<number | null> = [];
    const p = getAccurateFix({ onProgress: (x) => seen.push(x.bestAccuracyM) });
    geo.emit(pos(117)); geo.emit(pos(80)); geo.emit(pos(30));
    await expect(p).resolves.toMatchObject({ fix: { accuracy: 30 } });
    expect(seen).toEqual([117, 80, 30]);
    clean();
  });
  it("only coarse readings → LOCATION_INACCURATE with the best measured accuracy", async () => {
    const p = reasonOf(getAccurateFix());
    geo.emit(pos(117)); geo.emit(pos(95));
    await vi.advanceTimersByTimeAsync(20_000);
    const e = await p;
    expect(e).toMatchObject({ code: "LOCATION_INACCURATE", saved: "nothing" });
    expect((e as { message: string }).message).toContain("±95 m");
    clean();
  });
  it("no reading → GEO_TIMEOUT; device 'unavailable' stays distinct; denial is immediate", async () => {
    const t = reasonOf(getAccurateFix());
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await t).toMatchObject({ code: "GEO_TIMEOUT", saved: "nothing" });
    const u = reasonOf(getAccurateFix());
    geo.fail(2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await u as { code: string }).code).toBe("GEO_UNAVAILABLE");
    const d = reasonOf(getAccurateFix());
    geo.fail(1);
    expect((await d as { code: string }).code).toBe("GEO_DENIED");
    clean();
  });
  it("stale or invalid readings are never accepted", async () => {
    const p = reasonOf(getAccurateFix());
    geo.emit(pos(5, 60_000)); // accurate but 60 s old
    geo.emit(pos(5, 0, Number.NaN));
    geo.emit({ ...pos(5), timestamp: Number.NaN } as GeolocationPosition);
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await p as { code: string }).code).toBe("GEO_STALE");
    clean();
  });
  it("cancel cleans up; late callbacks change nothing; retry starts clean", async () => {
    const ctl = new AbortController();
    const p = reasonOf(getAccurateFix({ signal: ctl.signal }));
    ctl.abort();
    expect((await p as { code: string }).code).toBe("CANCELLED");
    clean();
    geo.emit(pos(5)); // late reading for the cancelled operation: no watch left, nothing happens
    const retry = getAccurateFix();
    expect(geo.watches.size).toBe(1);
    geo.emit(pos(20));
    await expect(retry).resolves.toMatchObject({ fix: { accuracy: 20 } });
    clean();
  });
  it("settles once: success then error/timeout are ignored", async () => {
    const p = getAccurateFix();
    const w = [...geo.watches.values()][0];
    w.ok(pos(10));
    w.err({ code: 1 } as GeolocationPositionError);
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(p).resolves.toMatchObject({ fix: { accuracy: 10 } });
    clean();
  });
  it("a reading delivered synchronously still clears the watch", async () => {
    geo.sync = pos(10);
    await expect(getAccurateFix()).resolves.toBeTruthy();
    clean();
  });
  it("insecure page → GEO_UNSUPPORTED without starting a watch", async () => {
    vi.stubGlobal("window", { isSecureContext: false });
    expect((await reasonOf(getAccurateFix()) as { code: string }).code).toBe("GEO_UNSUPPORTED");
    clean();
  });
});
