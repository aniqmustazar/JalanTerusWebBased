// Fixp1 regressions: stored-route boundary (RTDB omits empty arrays), route progress tracking, sign-in identifiers.
import { describe, expect, it } from "vitest";
import { advanceTracker, buildTrack, estimateRemainingSec, initialTracker, type NavFix, type TrackerState } from "./guidance";
import { applyRouteChange, normalizeUsername, parseSignInIdentifier, usernameKey } from "./rules";
import { parseStoredRoute } from "./routeData";
import type { CopilotRoute, LatLng, Place, RouteStep } from "./types";

const dest: Place = { placeId: "D", name: "Destination", lat: 3.16, lng: 101.72 };
const stop = (id: string, i: number): Place => ({ placeId: id, name: `Stop ${id}`, lat: 3.15 + i / 1000, lng: 101.71 });
const base = { polyline: "_p~iF~ps|U_ulLnnqC", etaSec: 600, distanceM: 5000, version: 3, destination: dest, travelMode: "DRIVE", updatedAt: 1 };

describe("parseStoredRoute (Co-Pilot / convoy route boundary)", () => {
  it("restores omitted stops and steps (how RTDB returns a route saved with [])", () => {
    const r = parseStoredRoute<CopilotRoute>({ ...base });
    expect(r.ok && r.route.stops).toEqual([]);
    expect(r.ok && r.route.steps).toEqual([]);
    expect(r.ok && r.route.version).toBe(3);
  });
  it("treats null stops as empty", () => {
    const r = parseStoredRoute<CopilotRoute>({ ...base, stops: null, steps: null });
    expect(r.ok && r.route.stops).toEqual([]);
  });
  it("keeps an explicit empty array", () => {
    const r = parseStoredRoute<CopilotRoute>({ ...base, stops: [], steps: [] });
    expect(r.ok && r.route.stops).toEqual([]);
  });
  it("preserves multiple real stops, their order and fields", () => {
    const stops = [stop("B", 2), stop("A", 1), stop("C", 3)];
    const r = parseStoredRoute<CopilotRoute>({ ...base, stops });
    expect(r.ok && r.route.stops).toEqual(stops);
  });
  it("reports malformed data instead of fabricating a valid route", () => {
    expect(parseStoredRoute({ ...base, stops: { 0: stop("A", 1) } })).toEqual({ ok: false, problem: "stops is not a list" });
    expect(parseStoredRoute({ ...base, stops: [{ name: "no coords" }] })).toEqual({ ok: false, problem: "stops contains an invalid entry" });
    expect(parseStoredRoute({ ...base, destination: null }).ok).toBe(false);
    expect(parseStoredRoute({ ...base, destination: { ...dest, lat: 999 } }).ok).toBe(false);
    expect(parseStoredRoute({ ...base, polyline: "" }).ok).toBe(false);
    expect(parseStoredRoute({ ...base, steps: "turn left" }).ok).toBe(false);
    expect(parseStoredRoute("nonsense").ok).toBe(false);
  });
  it("lets a normalized no-stop route accept route changes (previously threw on undefined stops)", () => {
    const r = parseStoredRoute<CopilotRoute>({ ...base });
    if (!r.ok) throw new Error("expected ok");
    const added = applyRouteChange(r.route, { type: "addStop", place: stop("S", 1) });
    expect(added.ok && added.value.stops.map((s) => s.placeId)).toEqual(["S"]);
    expect(applyRouteChange(r.route, { type: "removeStop", stopIndex: 0 })).toEqual({ ok: false, reason: "INVALID_CHANGE" });
  });
});

// A straight 1 km route due north with a turn half-way (two steps of 500 m).
const M_PER_DEG = 111_195;
const origin: LatLng = { lat: 3.0, lng: 101.0 };
const north = (m: number, eastM = 0): LatLng => ({ lat: origin.lat + m / M_PER_DEG, lng: origin.lng + eastM / (M_PER_DEG * Math.cos((origin.lat * Math.PI) / 180)) });
const path = Array.from({ length: 11 }, (_, i) => north(i * 100));
const steps: RouteStep[] = [
  { instruction: "Head north", maneuver: "DEPART", distanceM: 500, start: north(0), end: north(500) },
  { instruction: "Continue onto Jalan Dua", maneuver: "STRAIGHT", distanceM: 500, start: north(500), end: north(1000) },
];
const route = { steps, etaSec: 120 };
const track = buildTrack(route, path);
const fix = (m: number, t: number, accuracy = 10, eastM = 0): NavFix => ({ ...north(m, eastM), accuracy, capturedAt: t });
function run(fixes: NavFix[]) {
  let s: TrackerState = initialTracker();
  let view = null as ReturnType<typeof advanceTracker>["view"] | null;
  for (const f of fixes) ({ state: s, view } = advanceTracker(route, track, s, f));
  return { state: s, view: view! };
}

describe("route progress tracking", () => {
  it("advances by real progress and reports distance to the next manoeuvre", () => {
    const { view } = run([fix(0, 1000), fix(200, 5000)]);
    expect(view.status).toBe("tracking");
    expect(view.stepIndex).toBe(0);
    expect(view.next?.maneuver).toBe("STRAIGHT");
    expect(view.next?.distanceM).toBeGreaterThan(290);
    expect(view.next?.distanceM).toBeLessThan(310);
    expect(Math.abs(view.remainingM - 800)).toBeLessThan(10);
    expect(estimateRemainingSec(route, track, view.remainingM)).toBe(96);
  });
  it("ignores small backward GPS jitter", () => {
    const { view } = run([fix(300, 1000), fix(292, 2000)]);
    expect(Math.round(view.alongM)).toBe(300);
  });
  it("ignores duplicate/older fixes", () => {
    const { view } = run([fix(300, 2000), fix(600, 1500)]);
    expect(Math.round(view.alongM)).toBe(300);
  });
  it("does not move progress on weak accuracy (laptop-style 117 m fix)", () => {
    const { view } = run([fix(100, 1000), fix(700, 2000, 117)]);
    expect(view.status).toBe("weakSignal");
    expect(Math.round(view.alongM)).toBe(100);
  });
  it("needs consecutive off-route fixes over time before reporting off-route", () => {
    expect(run([fix(100, 1000), fix(200, 2000, 10, 300)]).view.status).toBe("tracking");
    expect(run([fix(100, 1000), fix(200, 2000, 10, 300), fix(210, 7000, 10, 300)]).view.status).toBe("offRoute");
  });
  it("prefers the window near previous progress over a far part of the route that overlaps", () => {
    // Out-and-back route: the return leg lies on top of the outbound leg.
    const loopPath = [...path, ...path.slice(0, -1).reverse()];
    const loopSteps: RouteStep[] = [
      { instruction: "Out", distanceM: 1000, start: north(0), end: north(1000) },
      { instruction: "Back", maneuver: "UTURN_LEFT", distanceM: 1000, start: north(1000), end: north(0) },
    ];
    const t = buildTrack({ steps: loopSteps }, loopPath);
    let s = initialTracker();
    ({ state: s } = advanceTracker({ steps: loopSteps }, t, s, fix(100, 1000)));
    const { view } = advanceTracker({ steps: loopSteps }, t, s, fix(200, 2000));
    expect(Math.round(view.alongM)).toBe(200); // not ~1800 on the return leg
  });
  it("reports arrival near the end", () => {
    expect(run([fix(950, 1000), fix(985, 2000)]).view.status).toBe("arrived");
  });
  it("handles a route without steps (stored before steps existed, or omitted by RTDB)", () => {
    const t = buildTrack({ steps: [] }, path);
    const { view } = advanceTracker({ steps: [] }, t, initialTracker(), fix(100, 1000));
    expect(view.next).toBeNull();
    expect(Math.abs(view.remainingM - 900)).toBeLessThan(10);
  });
});

describe("sign-in identifiers and username keys", () => {
  it("accepts an email or a normalized username", () => {
    expect(parseSignInIdentifier(" Me@Example.com ")).toEqual({ kind: "email", email: "Me@Example.com" });
    expect(parseSignInIdentifier("  Ali_Rider ")).toEqual({ kind: "username", username: "ali_rider" });
    expect(parseSignInIdentifier("bad@")).toBeNull();
    expect(parseSignInIdentifier("a")).toBeNull();
  });
  it("stores dotted usernames under an RTDB-safe key", () => {
    expect(usernameKey(normalizeUsername("John.Doe")!)).toBe("john,doe");
    expect(usernameKey("plain_name")).toBe("plain_name");
  });
});
