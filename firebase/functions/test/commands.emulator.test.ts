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
/** A valid expiry three days ahead (R02), computed the same way the app does. */
const EXP = new Date(Date.now() + 3 * 86_400_000 + 8 * 3600_000).toISOString().slice(0, 10);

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
    const data = { action: "createRoom", expiryDate: EXP, name: "Trip", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-0123456789abcdef" };
    const out = await Promise.all([1, 2, 3].map(() => rooms.run(req("hostA", data))));
    expect(new Set(out.map((o) => o.roomId)).size).toBe(1);
    expect(Object.keys((await db.ref("rooms").get()).val())).toHaveLength(1);
    expect(Object.keys((await db.ref("roomCodes").get()).val())).toHaveLength(1);
  });
});

describe("findNearby", () => {
  it("returns active nearby rooms with a usable host fix, never coordinates", async () => {
    const a = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Alpha", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-aaaaaaaaaaaaaaaa" }));
    const b = await rooms.run(req("hostB", { action: "createRoom", expiryDate: EXP, name: "Bravo", entryMode: "anyoneWithLink", fix: fix(0.0003), requestId: "req-bbbbbbbbbbbbbbbb" }));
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
    const { roomId } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Vote", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-vvvvvvvvvvvvvvvv" }));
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
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Join", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-jjjjjjjjjjjjjjjj" }));
    await expect(rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.01) }))).rejects.toMatchObject({ details: { reason: "TOO_FAR" } });
    expect(await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }))).toEqual({ status: "verified", roomId });
    expect(await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.01) }))).toEqual({ status: "alreadyVerified", roomId });
  });
  it("approval mode: a second request while pending stays pending", async () => {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Ask", entryMode: "approvalRequired", fix: fix(), requestId: "req-kkkkkkkkkkkkkkkk" }));
    const join = { action: "requestJoin", via: "code", code, fix: fix(0.0002) };
    expect(await rooms.run(req("rider", join))).toEqual({ status: "pending", roomId });
    expect(await rooms.run(req("rider", join))).toEqual({ status: "pending", roomId });
  });
});

describe("R02 room expiry", () => {
  it("rejects a missing, malformed or already-passed expiry date", async () => {
    const base = { action: "createRoom", name: "Exp", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-eeeeeeeeeeeeeeee" };
    await expect(rooms.run(req("hostA", base))).rejects.toMatchObject({ details: { reason: "INVALID_INPUT" } });
    await expect(rooms.run(req("hostA", { ...base, expiryDate: "07/12/2026" }))).rejects.toMatchObject({ details: { reason: "INVALID_INPUT" } });
    await expect(rooms.run(req("hostA", { ...base, expiryDate: "2020-01-01" }))).rejects.toMatchObject({ details: { reason: "INVALID_EXPIRY" } });
    await expect(rooms.run(req("hostA", { ...base, expiryDate: "2026-02-30" }))).rejects.toMatchObject({ details: { reason: "INVALID_EXPIRY" } });
  });
  it("stores the MYT-midnight deadline and host/expiry summaries; members get the same expiry", async () => {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Exp", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-ffffffffffffffff" }));
    const meta = (await db.ref(`rooms/${roomId}/meta`).get()).val();
    const [y, m, d] = EXP.split("-").map(Number);
    expect(meta.expiresAt).toBe(Date.UTC(y, m - 1, d) - 8 * 3600_000);
    expect((await db.ref(`userRooms/hostA/${roomId}`).get()).val()).toMatchObject({ isHost: true, expiryDate: EXP, expiresAt: meta.expiresAt });
    await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }));
    expect((await db.ref(`userRooms/rider/${roomId}`).get()).val()).toMatchObject({ isHost: false, expiryDate: EXP, expiresAt: meta.expiresAt });
  });
  it("after the deadline joins, rejoins and room commands fail even before cleanup runs", async () => {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "Exp", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-gggggggggggggggg" }));
    await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }));
    await rooms.run(req("rider", { action: "leave", roomId }));
    await db.ref(`rooms/${roomId}/meta/expiresAt`).set(Date.now() - 1);
    await expect(rooms.run(req("rider", { action: "rejoin", roomId }))).rejects.toMatchObject({ details: { reason: "ROOM_EXPIRED" } });
    await expect(rooms.run(req("hostB", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }))).rejects.toMatchObject({ details: { reason: "ROOM_EXPIRED" } });
    await expect(rooms.run(req("hostA", { action: "getInvite", roomId }))).rejects.toMatchObject({ details: { reason: "ROOM_EXPIRED" } });
    // A late worker write is refused for an expired room.
    const { writeIfRoomActive } = await import("../src/core/room");
    expect(await writeIfRoomActive(roomId, { [`rooms/${roomId}/route`]: { x: 1 } })).toBe(false);
    expect((await db.ref(`rooms/${roomId}/route`).get()).exists()).toBe(false);
  });
});

describe("R01 host delete", () => {
  it("non-hosts cannot delete; the host can after leaving; purge is complete and repeat-safe; a create retry cannot revive it", async () => {
    const create = { action: "createRoom", expiryDate: EXP, name: "Del", entryMode: "anyoneWithLink", fix: fix(), requestId: "req-dddddddddddddddd" };
    const { roomId, code } = await rooms.run(req("hostA", create));
    await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }));
    await expect(rooms.run(req("rider", { action: "delete", roomId }))).rejects.toMatchObject({ details: { reason: "NOT_HOST" } });
    await expect(rooms.run(req("hostB", { action: "delete", roomId }))).rejects.toMatchObject({ details: { reason: "NOT_HOST" } });
    expect((await db.ref(`rooms/${roomId}/meta/status`).get()).val()).toBe("active");
    await rooms.run(req("hostA", { action: "leave", roomId }));
    expect(await rooms.run(req("hostA", { action: "delete", roomId }))).toEqual({ ok: true });
    for (const path of [`rooms/${roomId}`, `roomCodes/${code}`, `discoveryIndex/${roomId}`, `roomPrivate/${roomId}`, `userRooms/hostA/${roomId}`, `userRooms/rider/${roomId}`]) {
      expect((await db.ref(path).get()).exists(), path).toBe(false);
    }
    expect(await rooms.run(req("hostA", { action: "delete", roomId }))).toEqual({ ok: true });
    await expect(rooms.run(req("hostA", create))).rejects.toMatchObject({ details: { reason: "ROOM_ENDED" } });
    expect((await db.ref("rooms").get()).exists()).toBe(false);
  });
});

describe("C05 timed voting with host early end", () => {
  async function roomWithRoute() {
    const { roomId, code } = await rooms.run(req("hostA", { action: "createRoom", expiryDate: EXP, name: "V", entryMode: "anyoneWithLink", fix: fix(), requestId: `req-${Math.random().toString(36).slice(2, 18).padEnd(16, "x")}` }));
    await rooms.run(req("rider", { action: "requestJoin", via: "code", code, fix: fix(0.0002) }));
    const place = { placeId: "P1", name: "Stop", lat: 3.15, lng: 101.7 };
    await db.ref(`rooms/${roomId}/route`).set({ polyline: "_p~iF~ps|U_ulLnnqC", etaSec: 600, distanceM: 5000, version: 1, destination: { ...place, placeId: "D" }, stops: [place], travelMode: "DRIVE" });
    await db.ref(`rooms/${roomId}/meta/routeVersion`).set(1);
    return roomId;
  }
  it("Free Control cannot be opened any more", async () => {
    const roomId = await roomWithRoute();
    await expect(voting.run(req("rider", { action: "startVote", roomId, change: { type: "removeStop", stopIndex: 0 }, mode: "free", durationSec: 60 })))
      .rejects.toMatchObject({ details: { reason: "INVALID_INPUT" } });
  });
  it("the host ends a TIMED round early before everyone voted; valid votes decide", async () => {
    const roomId = await roomWithRoute();
    await rooms.run(req("hostB", { action: "requestJoin", via: "code", code: (await db.ref(`rooms/${roomId}/meta/code`).get()).val(), fix: fix(0.0001) }));
    const { roundId } = await voting.run(req("rider", { action: "startVote", roomId, change: { type: "removeStop", stopIndex: 0 }, durationSec: 120 }));
    await voting.run(req("hostA", { action: "castVote", roomId, roundId, choice: "reject" }));
    await expect(voting.run(req("rider", { action: "endVote", roomId, roundId }))).rejects.toMatchObject({ details: { reason: "NOT_HOST" } });
    const r = await voting.run(req("hostA", { action: "endVote", roomId, roundId }));
    expect(r.status).toBe("awaitingHost"); // 1 accept (proposer) vs 1 reject: never forced to approval
    const round = (await db.ref(`rooms/${roomId}/rounds/${roundId}`).get()).val();
    expect(round).toMatchObject({ mode: "timed", closedBy: "host", tally: { accept: 1, reject: 1, eligible: 3 } });
  });
  it("I2-06: the last frozen vote closes the round immediately (2/2, tie -> awaiting host)", async () => {
    const roomId = await roomWithRoute();
    const { roundId } = await voting.run(req("rider", { action: "startVote", roomId, change: { type: "removeStop", stopIndex: 0 }, durationSec: 120 }));
    const r = await voting.run(req("hostA", { action: "castVote", roomId, roundId, choice: "reject" }));
    expect(r.status).toBe("awaitingHost");
    const round = (await db.ref(`rooms/${roomId}/rounds/${roundId}`).get()).val();
    expect(round).toMatchObject({ closedBy: "allVoted", tally: { accept: 1, reject: 1, eligible: 2 } });
  });
  it("the host can propose too, and its own proposal counts as Accept", async () => {
    const roomId = await roomWithRoute();
    const { roundId } = await voting.run(req("hostA", { action: "startVote", roomId, change: { type: "removeStop", stopIndex: 0 }, durationSec: 30 }));
    const round = (await db.ref(`rooms/${roomId}/rounds/${roundId}`).get()).val();
    expect(round.votes.hostA.choice).toBe("accept");
    expect(round.eligibleVoters).toEqual({ hostA: true, rider: true });
  });
});
