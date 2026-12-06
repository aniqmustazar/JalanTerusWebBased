// R02 expiry semantics and N01–N03 stop occurrence / leg-target rules.
import { describe, expect, it } from "vitest";
import { addDays, formatExpiry, isExpired, mytDateOf, mytMidnightUtc, validateExpiryDate } from "./expiry";
import { addStopTo, completeStop, firstTarget, legKeys, normalizeTarget, removeStopFrom, STOP_ARRIVAL_FIXES, stopArrivalStep, withIds, type Leg, type Stop } from "./journey";

describe("expiry: chosen date = 00:00 at the START of that date in Malaysia", () => {
  it("07/12/2026 means 2026-12-06T16:00:00Z", () => {
    expect(new Date(mytMidnightUtc("2026-12-07")!).toISOString()).toBe("2026-12-06T16:00:00.000Z");
    expect(formatExpiry("2026-12-07")).toBe("7 Dec 2026, 12:00 AM (MYT)");
  });
  it("rejects non-dates and locale text instead of guessing", () => {
    expect(mytMidnightUtc("07/12/2026")).toBeNull();
    expect(mytMidnightUtc("2026-02-30")).toBeNull();
    expect(mytMidnightUtc("2026-13-01")).toBeNull();
  });
  it("month and year rollover", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
  });
  it("today in MYT differs from UTC around midnight (device timezone never matters)", () => {
    expect(mytDateOf(Date.parse("2026-12-06T16:30:00Z"))).toBe("2026-12-07");
    expect(mytDateOf(Date.parse("2026-12-06T15:59:59Z"))).toBe("2026-12-06");
  });
  it("deadline: one ms before is valid, at and after is expired", () => {
    const t = mytMidnightUtc("2026-12-07")!;
    expect(validateExpiryDate("2026-12-07", t - 1).ok).toBe(true);
    expect(validateExpiryDate("2026-12-07", t).ok).toBe(false);
    expect(isExpired({ expiresAt: t }, t - 1)).toBe(false);
    expect(isExpired({ expiresAt: t }, t)).toBe(true);
    expect(isExpired({}, t)).toBe(false); // legacy room without a date
    expect(validateExpiryDate("2028-12-07", t - 1).ok).toBe(false); // beyond one year
  });
});

const s = (sid: string, placeId = sid): Stop => ({ sid, placeId, name: placeId, lat: 3, lng: 101 });
const leg = (ids: string[], target: string | null): Leg => ({ stops: ids.map((i) => s(i)), target });
const ids = (j: Leg) => j.stops.map((x) => x.sid);

describe("stop occurrences and leg target", () => {
  it("first target is the first stop; legs list every stop then the destination", () => {
    const j = leg(["a", "b"], firstTarget([s("a"), s("b")]));
    expect(j.target).toBe("a");
    expect(legKeys(j)).toEqual(["a", "b", null]);
  });
  it("completing the target advances to the next stop AFTER it, never back to a bypassed one", () => {
    // bypass A, drive to B, arrive at B
    const j = completeStop(leg(["a", "b", "c"], "b"), "b");
    expect(ids(j)).toEqual(["a", "c"]);
    expect(j.target).toBe("c");
    const end = completeStop(leg(["a", "b"], "b"), "b");
    expect(end.target).toBeNull(); // destination; A stays as a manual alternative
    expect(ids(end)).toEqual(["a"]);
  });
  it("same place twice = two occurrences; completing one keeps the other", () => {
    const j = completeStop({ stops: [s("x1", "P"), s("x2", "P")], target: "x1" }, "x1");
    expect(ids(j)).toEqual(["x2"]);
    expect(j.target).toBe("x2");
  });
  it("completing a stop twice (late duplicate) is a no-op", () => {
    const once = completeStop(leg(["a", "b"], "a"), "a");
    expect(completeStop(once, "a")).toBe(once);
  });
  it("a new stop at or before the target is guided to first; after it, the target stays", () => {
    expect(addStopTo(leg(["a"], null), s("n")).target).toBe("n");
    expect(addStopTo(leg(["a", "b"], "b"), s("n"), 1).target).toBe("n");
    expect(addStopTo(leg(["a", "b"], "a"), s("n")).target).toBe("a");
  });
  it("removing the target moves to the stop that followed it", () => {
    expect(removeStopFrom(leg(["a", "b"], "a"), "a").target).toBe("b");
    expect(removeStopFrom(leg(["a", "b"], "b"), "b").target).toBeNull();
    expect(normalizeTarget(leg(["a"], "gone"))).toBeNull();
  });
  it("legacy stops get stable fallback ids", () => {
    expect(withIds([{ placeId: "P", name: "P", lat: 1, lng: 1 }])[0].sid).toBe("P#0");
  });
});

describe("stop arrival confirmation", () => {
  const good = { status: "tracking" as const, accuracyM: 10, fixAgeMs: 1000, legRemainingM: 20, distToStopM: 80 };
  it("needs consecutive qualifying fixes", () => {
    let c = stopArrivalStep(0, good);
    expect(c).toBe(1);
    c = stopArrivalStep(c, good);
    expect(c).toBeGreaterThanOrEqual(STOP_ARRIVAL_FIXES);
  });
  it("weak, stale, off-route or far fixes reset the count", () => {
    expect(stopArrivalStep(1, { ...good, accuracyM: 80 })).toBe(0);
    expect(stopArrivalStep(1, { ...good, fixAgeMs: 60_000 })).toBe(0);
    expect(stopArrivalStep(1, { ...good, status: "offRoute" })).toBe(0);
    expect(stopArrivalStep(1, { ...good, legRemainingM: 400, distToStopM: 200 })).toBe(0);
  });
  it("straight-line proximity also counts (stop set back from the road end)", () => {
    expect(stopArrivalStep(0, { ...good, legRemainingM: null, distToStopM: 25 })).toBe(1);
  });
});
