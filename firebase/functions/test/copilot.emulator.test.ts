// Co-Pilot handoff + direct passenger edits against the LOCAL Database emulator (demo project, throwaway data).
// Google Places/Routes are mocked (never called). Run: npm run test:emulator.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.GCLOUD_PROJECT = "demo-jalanterus";
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: "demo-jalanterus", databaseURL: `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}?ns=demo-jalanterus-copilot` });

const h = vi.hoisted(() => ({ origins: [] as Array<{ lat: number; lng: number }>, gate: null as Promise<void> | null }));
vi.mock("../src/providers/google", () => ({
  resolvePlace: async (placeId: string) => ({ placeId, name: `Place ${placeId}`, lat: 3, lng: 101.7 }),
  computeRoute: async (origin: { lat: number; lng: number }, dest: { placeId: string }, stops: Array<{ placeId: string }>) => {
    h.origins.push(origin);
    if (h.gate) await h.gate; // lets a test change authority while the "provider" is calculating
    return { polyline: `poly-${dest.placeId}-${stops.map((s) => s.placeId).join(".")}`, etaSec: 600, distanceM: 5000, steps: [] };
  },
}));

type Callable = { run: (req: unknown) => Promise<any> };
let copilot: Callable;
let db: import("firebase-admin/database").Database;
const req = (uid: string, data: unknown) => ({ auth: { uid, token: { firebase: { sign_in_provider: "google.com" }, email_verified: true } }, data, rawRequest: { headers: {} } });
const call = (uid: string, data: Record<string, unknown>) => copilot.run(req(uid, data));
const reason = (p: Promise<unknown>) => p.then(() => "OK", (e) => (e as { details?: { reason?: string } }).details?.reason ?? String(e));
const DRIVER_AT = { lat: 2.93, lng: 101.78 }; // driver's real position (e.g. near UKM)
const driverFix = (sid: string, ageMs = 0) => db.ref(`copilotSessions/${sid}/driverFix`).set({ ...DRIVER_AT, accuracy: 8, ageMs, ts: Date.now() });

beforeAll(async () => {
  const rules = readFileSync(resolve(__dirname, "../../database.rules.json"), "utf8");
  const put = await fetch(`http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/.settings/rules.json?ns=demo-jalanterus-copilot`, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: rules });
  expect(put.ok).toBe(true);
  ({ copilot } = (await import("../src/commands/copilot")) as unknown as { copilot: Callable });
  db = (await import("firebase-admin/database")).getDatabase();
});
beforeEach(async () => {
  await db.ref().set(null);
  h.origins = []; h.gate = null;
  for (const uid of ["drv", "pax", "pax2", "stranger"]) await db.ref(`profiles/${uid}`).set({ username: uid, displayName: uid, createdAt: 1 });
});

/** Solo handoff: driver creates the session and publishes the remaining journey (destination, stops still ahead, mode). */
async function handoff() {
  const { sessionId } = await call("drv", { action: "create" });
  await call("drv", { action: "setRoute", sessionId, origin: DRIVER_AT, destinationPlaceId: "UKM_SPORTS", stopPlaceIds: ["STOP_B"], travelMode: "TWO_WHEELER", baseVersion: 0 });
  await driverFix(sessionId);
  return sessionId as string;
}
async function joinAs(uid: string, sessionId: string) {
  const { joinToken } = await call("drv", { action: "getToken", sessionId });
  return call(uid, { action: "join", sessionId, joinToken });
}
const route = async (sid: string) => (await db.ref(`copilotSessions/${sid}/route`).get()).val();

describe("Solo → Co-Pilot handoff", () => {
  it("publishes the remaining journey: destination, mode and stops ahead (completed stops are not sent back)", async () => {
    const sid = await handoff();
    const r = await route(sid);
    expect(r).toMatchObject({ version: 1, travelMode: "TWO_WHEELER", destination: { placeId: "UKM_SPORTS" }, stops: [{ placeId: "STOP_B" }] });
    expect(h.origins[0]).toEqual(DRIVER_AT);
  });
  it("duplicate/concurrent creates converge on one live session", async () => {
    const out = await Promise.all([1, 2, 3, 4].map(() => call("drv", { action: "create" })));
    expect(new Set(out.map((o) => o.sessionId)).size).toBe(1);
    expect(out.filter((o) => !o.existing)).toHaveLength(1);
    expect(Object.keys((await db.ref("copilotSessions").get()).val())).toHaveLength(1);
    expect((await db.ref("copilotByDriver/drv").get()).val()).toBe(out[0].sessionId);
  });
  it("an existing live session is reported, never overwritten by create", async () => {
    const sid = await handoff();
    const again = await call("drv", { action: "create" });
    expect(again).toEqual({ sessionId: sid, existing: true });
    expect((await route(sid)).version).toBe(1);
    // A handoff that replaces it must name the version it saw.
    expect(await reason(call("drv", { action: "setRoute", sessionId: sid, origin: DRIVER_AT, destinationPlaceId: "OTHER", stopPlaceIds: [], travelMode: "DRIVE", baseVersion: 0 }))).toBe("ROUTE_CHANGED");
    expect((await route(sid)).destination.placeId).toBe("UKM_SPORTS");
  });
  it("after an ended session a new one is created (stale pointer taken over)", async () => {
    const sid = await handoff();
    await call("drv", { action: "end", sessionId: sid });
    const next = await call("drv", { action: "create" });
    expect(next.existing).toBe(false);
    expect(next.sessionId).not.toBe(sid);
  });
});

describe("direct edits (no driver approval)", () => {
  it("the current passenger changes destination, adds and removes stops; each applies at once from the driver's position", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    expect(await call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "addStop", placeId: "STOP_C" } })).toEqual({ version: 2 });
    expect((await route(sid)).stops.map((s: { placeId: string }) => s.placeId)).toEqual(["STOP_B", "STOP_C"]);
    await call("pax", { action: "edit", sessionId: sid, baseVersion: 2, change: { type: "removeStop", stopIndex: 0 } });
    await call("pax", { action: "edit", sessionId: sid, baseVersion: 3, change: { type: "setDestination", placeId: "NEW_DEST" } });
    const r = await route(sid);
    expect(r).toMatchObject({ version: 4, travelMode: "TWO_WHEELER", destination: { placeId: "NEW_DEST" }, stops: [{ placeId: "STOP_C" }] });
    expect(h.origins.slice(1).every((o) => o.lat === DRIVER_AT.lat && o.lng === DRIVER_AT.lng)).toBe(true);
  });
  it("the driver can still edit", async () => {
    const sid = await handoff();
    expect(await call("drv", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "removeStop", stopIndex: 0 } })).toEqual({ version: 2 });
  });
  it("strangers, a removed passenger and a passenger who left cannot edit", async () => {
    const sid = await handoff();
    expect(await reason(call("stranger", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "removeStop", stopIndex: 0 } }))).toBe("NOT_COPILOT");
    await joinAs("pax", sid);
    await call("drv", { action: "remove", sessionId: sid });
    expect(await reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "removeStop", stopIndex: 0 } }))).toBe("NOT_COPILOT");
    await joinAs("pax2", sid);
    await call("pax2", { action: "leave", sessionId: sid });
    expect(await reason(call("pax2", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "removeStop", stopIndex: 0 } }))).toBe("NOT_COPILOT");
    expect((await route(sid)).version).toBe(1);
  });
  it("a passenger removed while the route is being calculated cannot publish it", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    let release!: () => void;
    h.gate = new Promise<void>((r) => { release = r; });
    const pending = reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "setDestination", placeId: "HIJACK" } }));
    await vi.waitFor(() => expect(h.origins.length).toBe(2));
    await call("drv", { action: "remove", sessionId: sid });
    release();
    expect(await pending).toBe("NOT_COPILOT");
    expect((await route(sid))).toMatchObject({ version: 1, destination: { placeId: "UKM_SPORTS" } });
  });
  it("concurrent edits on the same version: exactly one wins; a stale driver reroute cannot revert it", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    const out = await Promise.all([
      reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "setDestination", placeId: "A_DEST" } })),
      reason(call("drv", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "setDestination", placeId: "B_DEST" } })),
    ]);
    expect(out.sort()).toEqual(["OK", "ROUTE_CHANGED"]);
    const winner = (await route(sid)).destination.placeId;
    // Driver's automatic reroute still based on v1 (old destination) is rejected instead of overwriting v2.
    expect(await reason(call("drv", { action: "setRoute", sessionId: sid, origin: DRIVER_AT, destinationPlaceId: "UKM_SPORTS", stopPlaceIds: [], travelMode: "TWO_WHEELER", baseVersion: 1 }))).toBe("ROUTE_CHANGED");
    expect((await route(sid))).toMatchObject({ version: 2, destination: { placeId: winner } });
  });
  it("without a fresh driver position the current route is kept with a clear error", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    await driverFix(sid, 10 * 60_000);
    expect(await reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "setDestination", placeId: "X_DEST" } }))).toBe("DRIVER_LOCATION_UNAVAILABLE");
    await db.ref(`copilotSessions/${sid}/driverFix`).remove();
    expect(await reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "setDestination", placeId: "X_DEST" } }))).toBe("DRIVER_LOCATION_UNAVAILABLE");
    expect((await route(sid)).version).toBe(1);
  });
  it("old pending proposals stay inert and are not applied by edits", async () => {
    const sid = await handoff();
    await db.ref(`copilotSessions/${sid}/proposals/old1`).set({ proposerUid: "pax", change: { type: "setDestination", place: { placeId: "OLD", name: "Old", lat: 3, lng: 101 } }, status: "pending", createdAt: 1 });
    await joinAs("pax", sid);
    await call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "addStop", placeId: "STOP_C" } });
    expect((await route(sid)).destination.placeId).toBe("UKM_SPORTS");
    expect(await reason(call("drv", { action: "decide", sessionId: sid, proposalId: "old1", decision: "approve", origin: DRIVER_AT }))).toBe("INVALID_INPUT");
  });
});

describe("slot, token and end", () => {
  it("single passenger, single-use token, renewed after leave", async () => {
    const sid = await handoff();
    const { joinToken } = await call("drv", { action: "getToken", sessionId: sid });
    await call("pax", { action: "join", sessionId: sid, joinToken });
    expect(await reason(call("pax2", { action: "join", sessionId: sid, joinToken }))).toBe("SLOT_OCCUPIED");
    await call("pax", { action: "leave", sessionId: sid });
    expect(await reason(call("pax2", { action: "join", sessionId: sid, joinToken }))).toBe("TOKEN_INVALID");
    expect((await joinAs("pax2", sid)).sessionId).toBe(sid);
  });
  it("ending keeps the latest route for the driver to continue Solo, drops the driver's position and the passenger's access", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    await call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "addStop", placeId: "STOP_C" } });
    await call("drv", { action: "end", sessionId: sid });
    const node = (await db.ref(`copilotSessions/${sid}`).get()).val();
    expect(node.route).toMatchObject({ version: 2, destination: { placeId: "UKM_SPORTS" }, travelMode: "TWO_WHEELER" });
    expect(node.route.stops.map((s: { placeId: string }) => s.placeId)).toEqual(["STOP_B", "STOP_C"]);
    expect(node.driverFix).toBeUndefined();
    expect(node.meta.status).toBe("ended");
    expect(node.meta.copilotUid ?? null).toBeNull(); // RTDB omits nulls
    expect(await reason(call("pax", { action: "edit", sessionId: sid, baseVersion: 2, change: { type: "removeStop", stopIndex: 0 } }))).toBe("SESSION_ENDED");
  });
});

describe("N01–N03 leg target, bypass and driver-only stop arrival", () => {
  it("routes one leg to the first stop; bypass to the destination keeps the stop; only the driver completes the ACTIVE stop", async () => {
    const sid = await handoff();
    let r = await route(sid);
    const b = r.stops[0].sid as string;
    expect(b).toBeTruthy();
    expect(r.target).toBe(b);
    expect(r.polyline).toBe("poly-STOP_B-"); // leg to the stop only, no waypoints

    await joinAs("pax", sid);
    // Passenger swipes straight to the main destination: real new leg, stop B stays unfinished and selectable.
    expect(await call("pax", { action: "selectTarget", sessionId: sid, target: null, baseVersion: 1 })).toEqual({ version: 2 });
    r = await route(sid);
    expect(r.polyline).toBe("poly-UKM_SPORTS-");
    expect(r.stops.map((s: { sid: string }) => s.sid)).toEqual([b]);
    expect(r.target ?? null).toBeNull();

    // A bypassed stop cannot be "arrived" (stale/wrong screen); passenger GPS can never complete a stop.
    expect(await reason(call("drv", { action: "arrive", sessionId: sid, sid: b, origin: DRIVER_AT, baseVersion: 2 }))).toBe("ROUTE_CHANGED");
    expect(await reason(call("pax", { action: "arrive", sessionId: sid, sid: b, origin: DRIVER_AT, baseVersion: 2 }))).toBe("NOT_DRIVER");

    // Back to B, then the driver arrives: B is gone for good, guidance continues to the destination.
    await call("drv", { action: "selectTarget", sessionId: sid, target: b, baseVersion: 2 });
    expect(await call("drv", { action: "arrive", sessionId: sid, sid: b, origin: DRIVER_AT, baseVersion: 3 })).toEqual({ version: 4 });
    r = await route(sid);
    expect(r.stops ?? []).toEqual([]);
    expect(r.polyline).toBe("poly-UKM_SPORTS-");
    // A stale reroute based on the pre-arrival version cannot bring B back.
    expect(await reason(call("drv", { action: "setRoute", sessionId: sid, origin: DRIVER_AT, destinationPlaceId: "UKM_SPORTS", stopPlaceIds: ["STOP_B"], stopIds: [b], target: b, travelMode: "TWO_WHEELER", baseVersion: 3 }))).toBe("ROUTE_CHANGED");
  });
  it("adding the same place again is a new occurrence and is guided to first", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    await call("pax", { action: "edit", sessionId: sid, baseVersion: 1, change: { type: "addStop", placeId: "STOP_B", stopIndex: 0 } });
    const r = await route(sid);
    expect(r.stops).toHaveLength(2);
    expect(r.stops[0].sid).not.toBe(r.stops[1].sid);
    expect(r.target).toBe(r.stops[0].sid);
  });
  it("a removed passenger cannot change the leg", async () => {
    const sid = await handoff();
    await joinAs("pax", sid);
    await call("drv", { action: "remove", sessionId: sid });
    expect(await reason(call("pax", { action: "selectTarget", sessionId: sid, target: null, baseVersion: 1 }))).toBe("NOT_COPILOT");
  });
});
