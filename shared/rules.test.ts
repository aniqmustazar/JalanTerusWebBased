// Business-rule tests. Written in Phase A; NOT executed. Run later with `npm run test:shared`.
import { describe, expect, it } from "vitest";
import { MAX_JOIN_DISTANCE_M } from "./constants";
import { decodePolyline, distanceM } from "./geo";
import {
  allVoted, applyRouteChange, canSendWalkie, entryDecision, normalizeRoomCode, normalizeUsername, sosEndDecision,
  sosNavTarget, tallyVotes, validateDuration, validateFirstJoinProximity,
} from "./rules";
import type { MemberLocation, SosIncident } from "./types";

const NOW = 1_800_000_000_000;
const host: MemberLocation = { lat: 3.1579, lng: 101.7116, accuracy: 10, heading: null, ageMs: 1000, ts: NOW - 2000 };
// Point `m` metres due north of the host.
const north = (m: number) => ({ lat: host.lat + m / 111_195, lng: host.lng, accuracy: 10, ageMs: 1000 });

describe("first-join proximity (ROOM-02, ROOM-10, AT-02, AT-31)", () => {
  it("accepts 99 m and denies 101 m", () => {
    expect(validateFirstJoinProximity(north(99), host, NOW).ok).toBe(true);
    expect(validateFirstJoinProximity(north(101), host, NOW)).toEqual({ ok: false, reason: "TOO_FAR" });
  });
  it("boundary is inclusive at 100 m", () => {
    const p = north(MAX_JOIN_DISTANCE_M - 0.01);
    expect(distanceM(p, host)).toBeLessThanOrEqual(100);
    expect(validateFirstJoinProximity(p, host, NOW).ok).toBe(true);
  });
  it("rejects stale or inaccurate entrant fixes", () => {
    expect(validateFirstJoinProximity({ ...north(10), ageMs: 30_001 }, host, NOW)).toEqual({ ok: false, reason: "LOCATION_STALE" });
    expect(validateFirstJoinProximity({ ...north(10), accuracy: 51 }, host, NOW)).toEqual({ ok: false, reason: "LOCATION_INACCURATE" });
  });
  it("rejects a host fix whose server age + GPS age exceeds 30 s", () => {
    expect(validateFirstJoinProximity(north(10), { ...host, ts: NOW - 25_000, ageMs: 6_000 }, NOW)).toEqual({ ok: false, reason: "HOST_LOCATION_UNAVAILABLE" });
    expect(validateFirstJoinProximity(north(10), null, NOW)).toEqual({ ok: false, reason: "HOST_LOCATION_UNAVAILABLE" });
  });
});

describe("entry channels (ROOM-04, U-01 default)", () => {
  it("link disabled rejects links but still requires approval for code", () => {
    expect(entryDecision("linkDisabled", "link")).toEqual({ ok: false, reason: "LINKS_DISABLED" });
    expect(entryDecision("linkDisabled", "code")).toEqual({ ok: true, value: { needsApproval: true } });
    expect(entryDecision("anyoneWithLink", "discovery")).toEqual({ ok: true, value: { needsApproval: false } });
    expect(entryDecision("approvalRequired", "link")).toEqual({ ok: true, value: { needsApproval: true } });
  });
});

describe("tally (VOTE-07, AT-07)", () => {
  const eligible = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g", "h"].map((u) => [u, true as const]));
  const v = (choice: "accept" | "reject") => ({ choice, acceptedAt: NOW });
  it("3 accept / 2 reject / 3 absent approves", () => {
    expect(tallyVotes(eligible, { a: v("accept"), b: v("accept"), c: v("accept"), d: v("reject"), e: v("reject") }).outcome).toBe("approved");
  });
  it("2 accept / 3 reject rejects", () => {
    expect(tallyVotes(eligible, { a: v("accept"), b: v("accept"), c: v("reject"), d: v("reject"), e: v("reject") }).outcome).toBe("rejected");
  });
  it("0–0 and ties go to host", () => {
    expect(tallyVotes(eligible, {}).outcome).toBe("awaitingHost");
    expect(tallyVotes(eligible, { a: v("accept"), b: v("reject") }).outcome).toBe("awaitingHost");
  });
  it("all-voted needs every frozen voter and a non-empty electorate (I2-06)", () => {
    expect(allVoted({ a: true }, { a: v("accept") })).toBe(true); // proposer-only 1/1
    expect(allVoted({ a: true, b: true }, { a: v("accept") })).toBe(false);
    expect(allVoted({ a: true, b: true }, { a: v("accept"), b: v("reject"), zz: v("accept") })).toBe(true);
    expect(allVoted({}, {})).toBe(false);
  });
  it("ignores votes from outside the frozen list", () => {
    expect(tallyVotes({ a: true }, { a: v("reject"), zz: v("accept"), yy: v("accept") }).outcome).toBe("rejected");
  });
  it("validates durations", () => {
    expect(validateDuration(15)).toBe(true);
    expect(validateDuration(120)).toBe(true);
    expect(validateDuration(14)).toBe(false);
    expect(validateDuration(121)).toBe(false);
    expect(validateDuration(30.5)).toBe(false);
  });
});

describe("route changes", () => {
  const p = (id: string) => ({ placeId: id, name: id, lat: 3, lng: 101 });
  it("adds and removes stops", () => {
    const base = { destination: p("D"), stops: [p("S1")] };
    const added = applyRouteChange(base, { type: "addStop", place: p("S2") });
    expect(added.ok && added.value.stops.map((s) => s.placeId)).toEqual(["S1", "S2"]);
    expect(applyRouteChange(base, { type: "removeStop", stopIndex: 3 })).toEqual({ ok: false, reason: "INVALID_CHANGE" });
  });
});

describe("SOS (SOS-05, revised branch)", () => {
  const inc: SosIncident = { senderUid: "s", senderName: "S", category: null, activationLocation: null, status: "active", createdAt: NOW };
  it("enforces sender/host authority", () => {
    expect(sosEndDecision(inc, "s", false, false)).toEqual({ ok: true, value: "sender" });
    expect(sosEndDecision(inc, "h", true, false)).toEqual({ ok: false, reason: "CONFIRMATION_REQUIRED" });
    expect(sosEndDecision(inc, "h", true, true)).toEqual({ ok: true, value: "host" });
    expect(sosEndDecision(inc, "m", false, true)).toEqual({ ok: false, reason: "NOT_SOS_AUTHORITY" });
    expect(sosEndDecision({ ...inc, status: "resolved" }, "s", false, false)).toEqual({ ok: false, reason: "SOS_NOT_ACTIVE" });
  });
  it("prefers fresh live position, then activation, then none", () => {
    const act = { lat: 1, lng: 1, accuracy: 5, capturedAt: NOW - 600_000 };
    expect(sosNavTarget(host, act, NOW).kind).toBe("live");
    expect(sosNavTarget({ ...host, ts: NOW - 120_000 }, act, NOW).kind).toBe("activation");
    expect(sosNavTarget(null, null, NOW).kind).toBe("none");
  });
});

describe("walkie permission", () => {
  it("mute all blocks members unless a voting exception exists", () => {
    expect(canSendWalkie({ enabled: true, muteAll: true, updatedAt: 0 }, false)).toEqual({ ok: false, reason: "MUTED_BY_HOST" });
    expect(canSendWalkie({ enabled: true, muteAll: true, exceptions: { r1: true }, updatedAt: 0 }, false).ok).toBe(true);
    expect(canSendWalkie({ enabled: false, muteAll: false, updatedAt: 0 }, true)).toEqual({ ok: false, reason: "VOICE_DISABLED" });
  });
});

describe("identifiers", () => {
  it("normalizes usernames and codes", () => {
    expect(normalizeUsername(" Ali_99 ")).toBe("ali_99");
    expect(normalizeUsername("a")).toBeNull();
    expect(normalizeUsername("bad name")).toBeNull();
    expect(normalizeRoomCode("ab2cd3")).toBe("AB2CD3");
    expect(normalizeRoomCode("ABC0O1")).toBeNull();
  });
  it("decodes the reference polyline", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 },
    ]);
  });
});
