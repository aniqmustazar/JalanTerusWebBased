// Pure business rules used by the backend (authoritative) and by the UI (display only).
import {
  MAX_ACCURACY_M, MAX_FIX_AGE_MS, MAX_JOIN_DISTANCE_M, MAX_STOPS, SOS_LIVE_POSITION_FRESH_MS,
  USERNAME_MAX, USERNAME_MIN, VOTE_MAX_SEC, VOTE_MIN_SEC,
} from "./constants";
import type { Reason } from "./errors";
import { distanceM, isValidLatLng } from "./geo";
import type {
  EntryMode, Fix, JoinVia, LatLng, MemberLocation, Place, RouteChange, SosActivationLocation,
  SosIncident, Vote, VoiceState,
} from "./types";

export type RuleResult<T = true> = { ok: true; value: T } | { ok: false; reason: Reason };
const ok = <T>(value: T): RuleResult<T> => ({ ok: true, value });
const fail = (reason: Reason): RuleResult<never> => ({ ok: false, reason });

// ---------- Location / proximity (ROOM-02, ROOM-10) ----------

export function validateFix(fix: Fix): RuleResult {
  if (!isValidLatLng(fix) || !Number.isFinite(fix.accuracy) || fix.accuracy < 0 || !Number.isFinite(fix.ageMs) || fix.ageMs < 0) {
    return fail("INVALID_FIX");
  }
  if (fix.ageMs > MAX_FIX_AGE_MS) return fail("LOCATION_STALE");
  if (fix.accuracy > MAX_ACCURACY_M) return fail("LOCATION_INACCURATE");
  return ok(true);
}

/**
 * Host fix age = server time since the backend stored it + GPS age the host reported at write time.
 * Server receive time alone does not prove the GPS capture was fresh.
 */
export function hostFixAgeMs(loc: MemberLocation, nowMs: number): number {
  return Math.max(0, nowMs - loc.ts) + Math.max(0, loc.ageMs);
}

export function isHostFixUsable(loc: MemberLocation | null | undefined, nowMs: number): loc is MemberLocation {
  return !!loc && isValidLatLng(loc) && loc.accuracy <= MAX_ACCURACY_M && hostFixAgeMs(loc, nowMs) <= MAX_FIX_AGE_MS;
}

export function validateFirstJoinProximity(entrant: Fix, host: MemberLocation | null | undefined, nowMs: number): RuleResult<number> {
  const e = validateFix(entrant);
  if (!e.ok) return e;
  if (!isHostFixUsable(host, nowMs)) return fail("HOST_LOCATION_UNAVAILABLE");
  const d = distanceM(entrant, host);
  return d <= MAX_JOIN_DISTANCE_M ? ok(d) : fail("TOO_FAR");
}

/**
 * Entry-channel semantics (U-01, adopted engineering default — see docs/DECISIONS.md):
 * - approvalRequired: every channel needs host approval.
 * - anyoneWithLink: no approval on any channel (proximity still required).
 * - linkDisabled: link entry rejected; code and discovery need approval (never weaker than approvalRequired).
 */
export function entryDecision(mode: EntryMode, via: JoinVia): RuleResult<{ needsApproval: boolean }> {
  if (mode === "linkDisabled" && via === "link") return fail("LINKS_DISABLED");
  return ok({ needsApproval: mode !== "anyoneWithLink" });
}

// ---------- Voting (VOTE-02, VOTE-07) ----------

export function validateDuration(sec: number): boolean {
  return Number.isInteger(sec) && sec >= VOTE_MIN_SEC && sec <= VOTE_MAX_SEC;
}

export interface Tally {
  accept: number;
  reject: number;
  eligible: number;
  outcome: "approved" | "rejected" | "awaitingHost";
}

/** Most valid votes wins; only frozen voters count; abstentions count for neither; ties (incl. 0–0) go to the host. */
export function tallyVotes(eligibleVoters: Record<string, true>, votes: Record<string, Vote> | undefined): Tally {
  let accept = 0, reject = 0;
  const uids = Object.keys(eligibleVoters);
  for (const uid of uids) {
    const v = votes?.[uid];
    if (v?.choice === "accept") accept++;
    else if (v?.choice === "reject") reject++;
  }
  const outcome = accept > reject ? "approved" : reject > accept ? "rejected" : "awaitingHost";
  return { accept, reject, eligible: uids.length, outcome };
}

/** I2-06: every frozen voter has one valid vote (never true for an empty electorate). */
export function allVoted(eligibleVoters: Record<string, true> | undefined, votes: Record<string, Vote> | undefined): boolean {
  const uids = Object.keys(eligibleVoters ?? {});
  return uids.length > 0 && uids.every((u) => !!votes?.[u]);
}

/** Applies an approved change to the current destination/stops. */
export function applyRouteChange(
  current: { destination: Place; stops: Place[] },
  change: RouteChange,
): RuleResult<{ destination: Place; stops: Place[] }> {
  const stops = [...current.stops];
  switch (change.type) {
    case "setDestination":
      if (!change.place) return fail("INVALID_CHANGE");
      return ok({ destination: change.place, stops });
    case "addStop": {
      if (!change.place || stops.length >= MAX_STOPS) return fail("INVALID_CHANGE");
      const at = change.stopIndex ?? stops.length;
      if (!Number.isInteger(at) || at < 0 || at > stops.length) return fail("INVALID_CHANGE");
      stops.splice(at, 0, change.place);
      return ok({ destination: current.destination, stops });
    }
    case "removeStop": {
      const at = change.stopIndex;
      if (at === undefined || !Number.isInteger(at) || at < 0 || at >= stops.length) return fail("INVALID_CHANGE");
      stops.splice(at, 1);
      return ok({ destination: current.destination, stops });
    }
  }
}

export function describeChange(change: RouteChange, stops: Place[] = []): string {
  switch (change.type) {
    case "setDestination": return `Change destination to ${change.place?.name ?? "a new place"}`;
    case "addStop": return `Add a stop at ${change.place?.name ?? "a new place"}`;
    case "removeStop": return `Remove stop ${stops[change.stopIndex ?? -1]?.name ?? `#${(change.stopIndex ?? 0) + 1}`}`;
  }
}

// ---------- SOS (SOS-05, revised branch) ----------

export function sosEndDecision(incident: SosIncident, actorUid: string, actorIsHost: boolean, hostConfirmed: boolean): RuleResult<"sender" | "host"> {
  if (incident.status !== "active") return fail("SOS_NOT_ACTIVE");
  if (actorUid === incident.senderUid) return ok("sender");
  if (actorIsHost && hostConfirmed) return ok("host");
  if (actorIsHost) return fail("CONFIRMATION_REQUIRED");
  return fail("NOT_SOS_AUTHORITY");
}

export type SosNavTarget =
  | { kind: "live"; point: LatLng; ageMs: number }
  | { kind: "activation"; point: LatLng; ageMs: number }
  | { kind: "none" };

/** Prefer the sender's fresh live room position, else the activation point (age shown), else none. */
export function sosNavTarget(
  live: MemberLocation | null | undefined,
  activation: SosActivationLocation | null,
  nowMs: number,
  freshMs = SOS_LIVE_POSITION_FRESH_MS,
): SosNavTarget {
  if (live && isValidLatLng(live)) {
    const age = hostFixAgeMs(live, nowMs);
    if (age <= freshMs) return { kind: "live", point: { lat: live.lat, lng: live.lng }, ageMs: age };
  }
  if (activation) return { kind: "activation", point: { lat: activation.lat, lng: activation.lng }, ageMs: Math.max(0, nowMs - activation.capturedAt) };
  return { kind: "none" };
}

// ---------- Walkie Talkie permission (VOICE-02..04 adaptation) ----------

/**
 * Effective permission to SEND a clip. Host Mute All restricts members; any active voting
 * exception temporarily lifts it. This is eligibility only — it never starts a microphone.
 */
export function canSendWalkie(voice: VoiceState | null | undefined, isHost: boolean): RuleResult {
  if (!voice?.enabled) return fail("VOICE_DISABLED");
  const hasException = !!voice.exceptions && Object.keys(voice.exceptions).length > 0;
  if (voice.muteAll && !hasException && !isHost) return fail("MUTED_BY_HOST");
  return ok(true);
}

// ---------- Usernames (ROOM-11 adaptation) ----------

const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/;

/** Returns the normalized (lowercase) username key, or null if invalid. */
export function normalizeUsername(raw: string): string | null {
  const v = raw.trim().toLowerCase();
  if (v.length < USERNAME_MIN || v.length > USERNAME_MAX) return null;
  if (!USERNAME_RE.test(v) || v.includes("..")) return null;
  return v;
}

/** RTDB key for usernames/{key}: keys cannot contain ".", so dots are stored as "," (not a username character). */
export const usernameKey = (normalized: string) => normalized.replace(/\./g, ",");

/** Sign-in identifier: an email (contains "@") or a username. Returns null when it is neither. */
export function parseSignInIdentifier(raw: string): { kind: "email"; email: string } | { kind: "username"; username: string } | null {
  const v = raw.trim();
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? { kind: "email", email: v } : null;
  const u = normalizeUsername(v);
  return u ? { kind: "username", username: u } : null;
}

// ---------- Codes ----------

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function normalizeRoomCode(raw: string): string | null {
  const v = raw.trim().toUpperCase();
  return /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(v) ? v : null;
}
