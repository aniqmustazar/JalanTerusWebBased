// Backend command concurrency/regression tests against the LOCAL Database + Auth emulators (demo project, no cloud).
// Run: npm run test:emulator. Data here is throwaway emulator data, never a real project.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.GCLOUD_PROJECT = "demo-jalanterus";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-jalanterus",
  // Own namespace: the rules test file clears the default one in parallel.
  databaseURL: `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}?ns=demo-jalanterus-commands`,
});

const h = vi.hoisted(() => ({ failRoundWrite: false }));
// Durable task queues are not emulated here; the commands treat enqueue as best effort anyway.
vi.mock("../src/core/tasks", () => ({ enqueue: async () => undefined }));
// Simulates a database failure while a vote round is being written (after the slot was claimed).
vi.mock("../src/core/room", async (orig) => {
  const real = await orig<typeof import("../src/core/room")>();
  return {
    ...real,
    writeIfRoomActive: async (roomId: string, u: Record<string, unknown>) => {
      if (h.failRoundWrite && Object.keys(u).some((k) => k.includes("/rounds/"))) { h.failRoundWrite = false; throw new Error("simulated database failure"); }
      return real.writeIfRoomActive(roomId, u);
    },
  };
});

type Callable = { run: (req: unknown) => Promise<any> };
let rooms: Callable, profile: Callable, voting: Callable;
let db: import("firebase-admin/database").Database;
let auth: import("firebase-admin/auth").Auth;

const req = (uid: string, data: unknown) => ({ auth: { uid, token: { firebase: { sign_in_provider: "google.com" }, email_verified: true } }, data, rawRequest: { headers: {} } });
const fix = (dLat = 0) => ({ lat: 3.139 + dLat, lng: 101.6869, accuracy: 10, ageMs: 500 });
const USERS = ["hostA", "hostB", "rider"];

beforeAll(async () => {
  // The project rules (incl. the discoveryIndex .indexOn the deployed database has) apply to this namespace too.
  const rules = readFileSync(resolve(__dirname, "../../database.rules.json"), "utf8");
  const put = await fetch(`http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/.settings/rules.json?ns=demo-jalanterus-commands`, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: rules });
  expect(put.ok).toBe(true);
  ({ rooms } = (await import("../src/commands/rooms")) as unknown as { rooms: Callable });
  ({ profile } = (await import("../src/commands/profile")) as unknown as { profile: Callable });
  ({ voting } = (await import("../src/commands/voting")) as unknown as { voting: Callable });
  db = (await import("firebase-admin/database")).getDatabase();
  auth = (await import("firebase-admin/auth")).getAuth();
  for (const uid of USERS) await auth.createUser({ uid }).catch(() => undefined);
});
afterAll(async () => { await db.ref().set(null); });
beforeEach(async () => {
  await db.ref().set(null);
  for (const uid of USERS) await db.ref(`profiles/${uid}`).set({ username: uid.toLowerCase(), displayName: uid, createdAt: 1 });
});

describe("createRoom idempotency", () => {
  it("concurrent requests with the same requestId create exactly one room", async () => {
    const data = { action: "createRoom", name: "Trip", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-0123456789abcdef" };
    const out = await Promise.all([1, 2, 3].map(() => rooms.run(req("hostA", data))));
    expect(new Set(out.map((o) => o.roomId)).size).toBe(1);
    expect(Object.keys((await db.ref("rooms").get()).val())).toHaveLength(1);
    expect(Object.keys((await db.ref("roomCodes").get()).val())).toHaveLength(1);
  });
});

describe("findNearby", () => {
  it("returns active nearby rooms with a usable host fix, never coordinates", async () => {
    const a = await rooms.run(req("hostA", { action: "createRoom", name: "Alpha", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-aaaaaaaaaaaaaaaa" }));
    const b = await rooms.run(req("hostB", { action: "createRoom", name: "Bravo", entryMode: "anyoneWithLink", fix: fix(0.0003), requestId: "req-bbbbbbbbbbbbbbbb" }));
    await db.ref(`rooms/${b.roomId}/locations/hostB/ts`).set(Date.now() - 10 * 60_000); // stale host fix → hidden
    const res = await rooms.run(req("rider", { action: "findNearby", fix: fix(0.0001) }));
    expect(res.rooms.map((r: { roomId: string }) => r.roomId)).toEqual([a.roomId]);
    expect(res.rooms[0]).not.toHaveProperty("lat");
  });
});

describe("username claims", () => {
  it("concurrent changes leave exactly one reservation, matching the profile", async () => {
    await db.ref("profiles/rider").remove();
    await Promise.allSettled(["alpha_1", "bravo_2", "charlie_3"].map((u) => profile.run(req("rider", { action: "claimUsername", username: u }))));
    const owned = Object.entries((await db.ref("usernames").get()).val() ?? {}).filter(([, uid]) => uid === "rider").map(([k]) => k);
    const prof = (await db.ref("profiles/rider").get()).val();
    expect(owned).toEqual([prof.username]);
  });
  it("another user cannot take a reserved name", async () => {
    await profile.run(req("hostA", { action: "claimUsername", username: "taken_name" }));
    await expect(profile.run(req("hostB", { action: "claimUsername", username: "Taken_Name" }))).rejects.toMatchObject({ details: { reason: "USERNAME_TAKEN" } });
  });
});

describe("voting slot", () => {
  it("a failure while opening a round frees the slot so the room can vote again", async () => {
    const { roomId } = await rooms.run(req("hostA", { action: "createRoom", name: "Vote", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-vvvvvvvvvvvvvvvv" }));
    const place = { placeId: "P1", name: "Stop", lat: 3.15, lng: 101.7 };
    await db.ref(`rooms/${roomId}/route`).set({ polyline: "_p~iF~ps|U_ulLnnqC", etaSec: 600, distanceM: 5000, version: 1, destination: { ...place, placeId: "D" }, stops: [place], travelMode: "DRIVE" });
    await db.ref(`rooms/${roomId}/meta/routeVersion`).set(1);
    const start = { action: "startVote", roomId, change: { type: "removeStop", stopIndex: 0 }, mode: "timed", durationSec: 60 };
    h.failRoundWrite = true;
    await expect(voting.run(req("hostA", start))).rejects.toBeTruthy();
    expect((await db.ref(`rooms/${roomId}/meta/activeRoundId`).get()).val()).toBeNull();
    const ok = await voting.run(req("hostA", start));
    expect((await db.ref(`rooms/${roomId}/meta/activeRoundId`).get()).val()).toBe(ok.roundId);
  });
});

describe("requestJoin (parallel reads)", () => {
  it("too far is rejected, nearby joins, a verified member rejoins without proximity", async () => {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", name: "Join", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-jjjjjjjjjjjjjjjj" }));
    await expect(rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.01) }))).rejects.toMatchObject({ details: { reason: "TOO_FAR" } });
    expect(await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }))).toEqual({ status: "verified", roomId });
    expect(await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.01) }))).toEqual({ status: "alreadyVerified", roomId });
  });
  it("approval mode: a second request while pending stays pending", async () => {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", name: "Ask", entryMode: "approvalRequired", fix: fix(), requestId: "req-kkkkkkkkkkkkkkkk" }));
    const join = { action: "requestJoin", via: "code", code, fix: fix(0.0002) };
    expect(await rooms.run(req("rider", join))).toEqual({ status: "pending", roomId });
    expect(await rooms.run(req("rider", join))).toEqual({ status: "pending", roomId });
  });
});
