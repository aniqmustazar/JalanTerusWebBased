// RTDB Security Rules tests (AT-27, AT-28, AT-33).
// Run from firebase/functions: `npm run test:emulator` (local emulators, demo project; needs Java 21+).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { get, ref, serverTimestamp, set, update } from "firebase/database";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;
const R = "room123456";

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-jalanterus",
    database: { rules: readFileSync(resolve(__dirname, "../../database.rules.json"), "utf8"), host: "127.0.0.1", port: 9000 },
  });
});
afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await set(ref(ctx.database(), "/"), {
      rooms: {
        [R]: {
          meta: { name: "Trip", code: "ABC234", hostUid: "host", status: "active" },
          participants: { host: { status: "active", role: "host" }, mem: { status: "active", role: "member" }, left: { status: "left", role: "member" } },
          joinRequests: { pend: { status: "pending" } },
          rounds: { r1: { status: "open", eligibleVoters: { mem: true } } },
        },
      },
      discoveryIndex: { [R]: { geohash: "w283", lat: 3.1, lng: 101.7 } },
      roomCodes: { ABC234: R },
      privateSpotify: { mem: { refreshToken: "x" } },
    });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).database();
const loc = { lat: 3.1, lng: 101.7, accuracy: 10, ageMs: 500, ts: serverTimestamp() };

describe("room reads", () => {
  it("active members read; left members and strangers cannot", async () => {
    await assertSucceeds(get(ref(as("mem"), `rooms/${R}/meta`)));
    await assertFails(get(ref(as("left"), `rooms/${R}/meta`)));
    await assertFails(get(ref(as("stranger"), `rooms/${R}/route`)));
    await assertSucceeds(get(ref(as("left"), `rooms/${R}/participants/left`))); // own status only
  });
  it("only host reads join requests; requester reads own", async () => {
    await assertSucceeds(get(ref(as("host"), `rooms/${R}/joinRequests`)));
    await assertFails(get(ref(as("mem"), `rooms/${R}/joinRequests`)));
    await assertSucceeds(get(ref(as("pend"), `rooms/${R}/joinRequests/pend`)));
  });
  it("private indexes and tokens are unreadable", async () => {
    await assertFails(get(ref(as("mem"), "discoveryIndex")));
    await assertFails(get(ref(as("mem"), "roomCodes/ABC234")));
    await assertFails(get(ref(as("mem"), "privateSpotify/mem")));
    await assertFails(get(ref(env.unauthenticatedContext().database(), `rooms/${R}/meta`)));
  });
});

describe("writes", () => {
  it("own location only, while active, with valid fields", async () => {
    await assertSucceeds(set(ref(as("mem"), `rooms/${R}/locations/mem`), loc));
    await assertFails(set(ref(as("mem"), `rooms/${R}/locations/host`), loc));
    await assertFails(set(ref(as("left"), `rooms/${R}/locations/left`), loc));
    await assertFails(set(ref(as("mem"), `rooms/${R}/locations/mem`), { ...loc, lat: 91 }));
    await assertFails(set(ref(as("mem"), `rooms/${R}/locations/mem`), { ...loc, ts: 1 }));
    await assertFails(set(ref(as("mem"), `rooms/${R}/locations/mem`), { ...loc, mock: false }));
  });
  it("votes, routes, roles, SOS and voice are backend-only — even for the host", async () => {
    await assertFails(set(ref(as("mem"), `rooms/${R}/rounds/r1/votes/mem`), { choice: "accept" }));
    await assertFails(set(ref(as("host"), `rooms/${R}/route`), { version: 9 }));
    await assertFails(update(ref(as("mem"), `rooms/${R}/participants/mem`), { role: "host" }));
    await assertFails(set(ref(as("host"), `rooms/${R}/sos/x`), { status: "resolved" }));
    await assertFails(set(ref(as("host"), `rooms/${R}/voice/muteAll`), true));
    await assertFails(set(ref(as("host"), `rooms/${R}/meta/hostUid`), "mem"));
  });
  it("push tokens are owner-only", async () => {
    const tok = { token: "x".repeat(40), createdAt: serverTimestamp() };
    await assertSucceeds(set(ref(as("mem"), "users/mem/pushTokens/abc"), tok));
    await assertFails(set(ref(as("mem"), "users/host/pushTokens/abc"), tok));
    await assertFails(get(ref(as("mem"), "users/host/pushTokens")));
  });
});

describe("Co-Pilot session paths", () => {
  const S = "sess123456";
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await set(ref(ctx.database(), `copilotSessions/${S}`), {
        meta: { driverUid: "drv", copilotUid: "pax", status: "occupied" },
        joinToken: "t".repeat(40),
        route: { version: 1 },
        proposals: { p1: { status: "pending" } },
      });
      await set(ref(ctx.database(), "copilotSessions/ended12345/meta"), { driverUid: "drv", status: "ended" });
    });
  });
  it("only the driver writes driverFix, valid fields only, never on an ended session; nobody reads it", async () => {
    await assertSucceeds(set(ref(as("drv"), `copilotSessions/${S}/driverFix`), loc));
    await assertFails(set(ref(as("pax"), `copilotSessions/${S}/driverFix`), loc));
    await assertFails(set(ref(as("drv"), `copilotSessions/${S}/driverFix`), { ...loc, ts: 1 }));
    await assertFails(set(ref(as("drv"), "copilotSessions/ended12345/driverFix"), loc));
    await assertFails(get(ref(as("pax"), `copilotSessions/${S}/driverFix`)));
    await assertFails(get(ref(as("drv"), `copilotSessions/${S}/driverFix`)));
  });
  it("driver and passenger read meta/route; route, token and legacy proposals are not client-writable or readable by others", async () => {
    await assertSucceeds(get(ref(as("pax"), `copilotSessions/${S}/route`)));
    await assertSucceeds(get(ref(as("drv"), `copilotSessions/${S}/meta`)));
    await assertFails(get(ref(as("stranger"), `copilotSessions/${S}/route`)));
    await assertFails(set(ref(as("pax"), `copilotSessions/${S}/route`), { version: 9 }));
    await assertFails(get(ref(as("pax"), `copilotSessions/${S}/joinToken`)));
    await assertFails(get(ref(as("pax"), `copilotSessions/${S}/proposals`)));
  });
});

describe("R02 expired rooms", () => {
  it("live data is unreadable and location/presence writes fail once expiresAt has passed; meta and own status stay readable", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await set(ref(ctx.database(), `rooms/${R}/meta/expiresAt`), Date.now() - 1000); });
    await assertFails(get(ref(as("mem"), `rooms/${R}/route`)));
    await assertFails(get(ref(as("mem"), `rooms/${R}/locations`)));
    await assertFails(get(ref(as("mem"), `rooms/${R}/participants`)));
    await assertFails(set(ref(as("mem"), `rooms/${R}/locations/mem`), loc));
    await assertFails(set(ref(as("mem"), `rooms/${R}/presence/mem`), { state: "connected", lastChanged: serverTimestamp() }));
    await assertSucceeds(get(ref(as("mem"), `rooms/${R}/meta`)));
    await assertSucceeds(get(ref(as("mem"), `rooms/${R}/participants/mem`)));
    await assertSucceeds(set(ref(as("mem"), `rooms/${R}/locations/mem`), null)); // removing own location is always allowed
  });
  it("before the deadline the same member reads and writes normally", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await set(ref(ctx.database(), `rooms/${R}/meta/expiresAt`), Date.now() + 3600_000); });
    await assertSucceeds(get(ref(as("mem"), `rooms/${R}/route`)));
    await assertSucceeds(set(ref(as("mem"), `rooms/${R}/locations/mem`), loc));
  });
  it("own room summaries are readable only by their owner", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await set(ref(ctx.database(), "userRooms/mem/r1"), { name: "x", verifiedAt: 1, isHost: false }); });
    await assertSucceeds(get(ref(as("mem"), "userRooms/mem")));
    await assertFails(get(ref(as("host"), "userRooms/mem")));
  });
});
