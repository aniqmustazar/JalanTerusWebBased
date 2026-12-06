// Bounded maintenance sweeps against the LOCAL Database emulator (demo project, throwaway data). Run: npm run test:emulator.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.GCLOUD_PROJECT = "demo-jalanterus";
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: "demo-jalanterus",
  storageBucket: "demo-jalanterus.appspot.com",
  databaseURL: `http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}?ns=demo-jalanterus-maintenance`,
});
vi.mock("../src/core/tasks", () => ({ enqueue: async () => undefined }));

type Jobs = typeof import("../src/jobs/scheduled");
let jobs: Jobs;
let db: import("firebase-admin/database").Database;
const HOUR = 3600_000;
const T = Date.now();

beforeAll(async () => {
  const rules = readFileSync(resolve(__dirname, "../../database.rules.json"), "utf8");
  const put = await fetch(`http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/.settings/rules.json?ns=demo-jalanterus-maintenance`, { method: "PUT", headers: { Authorization: "Bearer owner" }, body: rules });
  expect(put.ok).toBe(true);
  jobs = await import("../src/jobs/scheduled");
  db = (await import("firebase-admin/database")).getDatabase();
});
beforeEach(async () => { await db.ref().set(null); });

const room = (id: string, lastActivityAt: number, extra: Record<string, unknown> = {}) => ({
  [`rooms/${id}/meta`]: { name: id, code: "ABC123", hostUid: "h", hostDisplayName: "H", entryMode: "anyoneWithLink", status: "active", createdAt: lastActivityAt, lastActivityAt, routeVersion: 0 },
  [`discoveryIndex/${id}`]: { geohash: "w283", lat: 3, lng: 101, updatedAt: lastActivityAt },
  ...extra,
});

describe("sweepRooms", () => {
  it("pages with a saved cursor, eventually covers every room, ends inactive ones and keeps active ones", async () => {
    Object.assign(jobs.LIMITS, { roomBatch: 3, roomMaxPerRun: 5 });
    const u: Record<string, unknown> = {};
    for (let i = 0; i < 10; i++) Object.assign(u, room(`room-a${i}`, T - HOUR)); // active
    Object.assign(u, room("room-b0", T - 25 * HOUR)); // inactive → ended
    // lastActivityAt is old but a member location is recent → stays (member reads still happen when needed)
    Object.assign(u, room("room-b1", T - 25 * HOUR, { ["rooms/room-b1/locations/h"]: { lat: 3, lng: 101, accuracy: 5, ageMs: 0, ts: T - HOUR } }));
    await db.ref().update(u);

    const r1 = await jobs.sweepRooms(T);
    expect(r1).toMatchObject({ checked: 5, batches: 2, completedPass: false });
    expect((await db.ref("maintenanceState/roomCursor").get()).val()).toBe("room-a4");
    // Added mid-pass: one after the cursor (this pass), one before it (next pass).
    await db.ref().update({ ...room("room-c0", T), ...room("room-0early", T) });
    const r2 = await jobs.sweepRooms(T);
    const r3 = await jobs.sweepRooms(T);
    expect(r2.checked).toBe(5);
    expect(r3).toMatchObject({ checked: 3, completedPass: true });
    expect((await db.ref("maintenanceState/roomCursor").get()).exists()).toBe(false);
    const seen = [...r1.live, ...r2.live, ...r3.live];
    expect(new Set(seen).size).toBe(seen.length); // nothing twice in one pass
    expect(seen).toContain("room-c0");
    expect(seen).not.toContain("room-0early");
    expect(r1.ended + r2.ended + r3.ended).toBe(1);
    expect((await db.ref("rooms/room-b0").get()).exists()).toBe(false);
    expect((await db.ref("discoveryIndex/room-b0").get()).exists()).toBe(false);
    expect((await db.ref("rooms/room-b1/meta/status").get()).val()).toBe("active");
    const r4 = await jobs.sweepRooms(T); // next pass starts over and includes the early room
    expect(r4.live).toContain("room-0early");
  });

  it("overlapping runs and retries are safe (idempotent ends, no errors)", async () => {
    Object.assign(jobs.LIMITS, { roomBatch: 2, roomMaxPerRun: 100 });
    const u: Record<string, unknown> = {};
    for (let i = 0; i < 6; i++) Object.assign(u, room(`room-x${i}`, T - 30 * HOUR));
    await db.ref().update(u);
    const out = await Promise.all([jobs.sweepRooms(T), jobs.sweepRooms(T), jobs.sweepRooms(T)]);
    expect(out.every((o) => o.failed === 0 && o.completedPass)).toBe(true);
    expect((await db.ref("rooms").get()).exists()).toBe(false);
    expect((await db.ref("discoveryIndex").get()).exists()).toBe(false);
  });
});

describe("R02 expiry sweep (no client connected)", () => {
  it("physically deletes an expired room and its indexes; an unexpired one stays", async () => {
    await db.ref().update({ ...room("room-exp1", T), ...room("room-exp2", T) });
    await db.ref().update({
      "rooms/room-exp1/meta/expiresAt": T - 1,
      "rooms/room-exp1/verifiedMembers/h": { verifiedAt: 1 },
      "rooms/room-exp2/meta/expiresAt": T + 60_000,
      "userRooms/h/room-exp1": { name: "x", verifiedAt: 1 },
    });
    await jobs.sweepRooms(T);
    expect((await db.ref("rooms/room-exp1").get()).exists()).toBe(false);
    expect((await db.ref("discoveryIndex/room-exp1").get()).exists()).toBe(false);
    expect((await db.ref("userRooms/h/room-exp1").get()).exists()).toBe(false);
    expect((await db.ref("rooms/room-exp2/meta/status").get()).val()).toBe("active");
    await jobs.sweepRooms(T); // duplicate run is harmless
    expect((await db.ref("rooms/room-exp1").get()).exists()).toBe(false);
  });
});

describe("sweepCopilot", () => {
  it("deletes only expired sessions, skips idle-live ones across pages (ties included) and keeps a driver's newer pointer", async () => {
    Object.assign(jobs.LIMITS, { copilotPage: 2, copilotMaxPages: 10 });
    const meta = (driverUid: string, status: string, updatedAt: number) => ({ meta: { driverUid, driverName: "D", copilotUid: null, copilotName: null, status, tokenVersion: 1, createdAt: updatedAt, updatedAt } });
    await db.ref().update({
      "copilotSessions/s-nometa": { joinToken: "x" },
      "copilotSessions/s-abandoned": meta("d1", "occupied", T - 25 * HOUR),
      "copilotSessions/s-idle1": meta("d2", "occupied", T - 3 * HOUR),
      "copilotSessions/s-idle2": meta("d3", "occupied", T - 3 * HOUR),
      "copilotSessions/s-idle3": meta("d4", "openSlot", T - 3 * HOUR),
      "copilotSessions/s-ended1": meta("d5", "ended", T - 2 * HOUR),
      "copilotSessions/s-ended2": meta("d6", "ended", T - 2 * HOUR),
      "copilotSessions/s-endedfresh": meta("d7", "ended", T - 10 * 60_000),
      "copilotSessions/s-live": meta("d8", "occupied", T),
      "copilotByDriver/d1": "s-abandoned",
      "copilotByDriver/d5": "s-new", // driver already started another session
    });
    const r = await jobs.sweepCopilot(T);
    expect(r.deleted).toBe(4);
    const left = Object.keys((await db.ref("copilotSessions").get()).val()).sort();
    expect(left).toEqual(["s-endedfresh", "s-idle1", "s-idle2", "s-idle3", "s-live"]);
    expect((await db.ref("copilotByDriver/d1").get()).exists()).toBe(false);
    expect((await db.ref("copilotByDriver/d5").get()).val()).toBe("s-new");
    expect(r.scanned).toBe(7); // s-endedfresh and s-live are newer than the cutoff and never downloaded
  });
});

describe("sweepRateLimits", () => {
  it("removes every window older than an hour across pages and buckets, keeps current ones", async () => {
    Object.assign(jobs.LIMITS, { ratePage: 3, rateMaxPages: 10 });
    const u: Record<string, unknown> = {};
    for (let i = 0; i < 7; i++) u[`rateLimits/discovery/old${i}`] = { start: T - 2 * HOUR, count: 1 };
    u["rateLimits/discovery/now1"] = { start: T - 60_000, count: 3 };
    u["rateLimits/copilot/old"] = { start: T - 5 * HOUR, count: 1 };
    u["rateLimits/copilot/now"] = { start: T, count: 1 };
    await db.ref().update(u);
    expect((await jobs.sweepRateLimits(T)).deleted).toBe(8);
    expect(Object.keys((await db.ref("rateLimits/discovery").get()).val())).toEqual(["now1"]);
    expect(Object.keys((await db.ref("rateLimits/copilot").get()).val())).toEqual(["now"]);
  });
});
