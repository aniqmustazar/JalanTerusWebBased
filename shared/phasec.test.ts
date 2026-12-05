// Phase C regressions: reroute stop handling, reroute limits, step positions on capped step lists.
import { describe, expect, it } from "vitest";
import { buildTrack, locateOnTrack, rerouteGate, REROUTE_MAX_AUTO, stopsAhead, type NavFix } from "./guidance";
import type { LatLng, RouteStep } from "./types";

const M_PER_DEG = 111_195;
const north = (m: number, eastM = 0): LatLng => ({ lat: 3 + m / M_PER_DEG, lng: 101 + eastM / (M_PER_DEG * Math.cos((3 * Math.PI) / 180)) });
const path = Array.from({ length: 31 }, (_, i) => north(i * 100)); // 3 km straight route
const track = buildTrack({ steps: [] }, path);
const stops = [{ id: "A", ...north(800, 20) }, { id: "B", ...north(1600, 15) }, { id: "C", ...north(2400, 10) }];

describe("stopsAhead (reroute never revisits completed stops)", () => {
  it("keeps every stop before any progress", () => {
    expect(stopsAhead(stops, track, null).map((s) => s.id)).toEqual(["A", "B", "C"]);
  });
  it("drops stops already passed, keeping order", () => {
    expect(stopsAhead(stops, track, 1000).map((s) => s.id)).toEqual(["B", "C"]);
    expect(stopsAhead(stops, track, 2000).map((s) => s.id)).toEqual(["C"]);
    expect(stopsAhead(stops, track, 2900)).toEqual([]);
  });
  it("locates stops in route order on an out-and-back route", () => {
    // Out 1 km north and back south on the same road; stop X is on the way back, near where the trip started.
    const outBack = [...Array.from({ length: 11 }, (_, i) => north(i * 100)), ...Array.from({ length: 10 }, (_, i) => north(900 - i * 100, 5))];
    const t = buildTrack({ steps: [] }, outBack);
    const route = [{ id: "turn", ...north(1000) }, { id: "X", ...north(200, 5) }];
    // Progress 600 m (still going out): both remain; X must not be judged "behind" because the outbound leg passes it.
    expect(stopsAhead(route, t, 600).map((s) => s.id)).toEqual(["turn", "X"]);
    expect(stopsAhead(route, t, 1300).map((s) => s.id)).toEqual(["X"]);
  });
});

describe("rerouteGate (limits)", () => {
  const now = 1_000_000;
  const good: NavFix = { ...north(0), accuracy: 12, capturedAt: now - 1000 };
  const g = (o: Partial<Parameters<typeof rerouteGate>[0]>) =>
    rerouteGate({ now, manual: false, running: false, lastRequestAt: 0, autoAttempts: 0, fix: good, ...o });
  it("weak, stale or missing fixes never start a request (so they cannot use up an attempt)", () => {
    expect(g({ fix: { ...good, accuracy: 117 } })).toBe("needsFix");
    expect(g({ fix: { ...good, capturedAt: now - 60_000 } })).toBe("needsFix");
    expect(g({ fix: { ...good, accuracy: Number.NaN } })).toBe("needsFix");
    expect(g({ fix: null })).toBe("needsFix");
  });
  it("one request at a time, cooldowns, automatic cap; manual stays available after the cap", () => {
    expect(g({})).toBe("go");
    expect(g({ running: true, manual: true })).toBe("busy");
    expect(g({ lastRequestAt: now - 10_000 })).toBe("cooldown");
    expect(g({ lastRequestAt: now - 10_000, manual: true })).toBe("go");
    expect(g({ lastRequestAt: now - 2_000, manual: true })).toBe("cooldown");
    expect(g({ autoAttempts: REROUTE_MAX_AUTO })).toBe("capped");
    expect(g({ autoAttempts: REROUTE_MAX_AUTO, manual: true })).toBe("go");
  });
});

describe("buildTrack with a capped step list", () => {
  it("places kept steps at their real distance, not stretched over the whole route", () => {
    // 3 km route, but only the first two 500 m steps survived the backend cap.
    const steps: RouteStep[] = [
      { instruction: "a", distanceM: 500, start: north(0), end: north(500) },
      { instruction: "b", distanceM: 500, start: north(500), end: north(1000) },
    ];
    const t = buildTrack({ steps, distanceM: 3000 }, path);
    expect(t.stepEnds[0]).toBeCloseTo(500, -1);
    expect(t.stepEnds[1]).toBeCloseTo(1000, -1);
    expect(locateOnTrack(t, north(500), null)?.alongM).toBeCloseTo(500, -1);
  });
});
