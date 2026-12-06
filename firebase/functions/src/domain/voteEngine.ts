// Server-authoritative round state machine: finalize -> (approve | reject | awaitingHost) -> apply.
// Every step is idempotent: tasks, lazy finalization and the maintenance sweep may all call it.
import { HttpsError } from "firebase-functions/v2/https";
import {
  AWAITING_HOST_MS, ROUTE_APPLY_LEASE_MS, ROUTE_APPLY_MAX_AUTO_ATTEMPTS, ROUTE_ORIGIN_MAX_AGE_MS,
} from "../../../../shared/constants";
import { allVoted, applyRouteChange, hostFixAgeMs, tallyVotes } from "../../../../shared/rules";
import { parseStoredRoute } from "../../../../shared/routeData";
import type { MemberLocation, RoomMeta, Round, SharedRoute } from "../../../../shared/types";
import { db, now } from "../core/admin";
import { logSafe } from "../core/errors";
import { writeIfRoomActive } from "../core/room";
import { enqueue } from "../core/tasks";
import { computeRoute } from "../providers/google";

const roundRef = (roomId: string, roundId: string) => db().ref(`rooms/${roomId}/rounds/${roundId}`);

export type CloseBy = "deadline" | "host" | "allVoted";

/**
 * Closes an open round once: at/after expiresAt (deadline), early by the host, or as soon as every frozen voter has
 * voted (allVoted, I2-06). The transaction re-checks the condition on committed data, so concurrent last votes,
 * the deadline task and a host End converge on exactly one close. Returns the current round.
 */
export async function finalizeRound(roomId: string, roundId: string, by: CloseBy): Promise<Round | null> {
  const t = now();
  const { snapshot } = await roundRef(roomId, roundId).transaction((r: Round | null) => {
    if (r === null) return null;
    if (r.status !== "open") return;
    const due = t >= r.expiresAt;
    if (by === "deadline" && !due) return;
    if (by === "allVoted" && !allVoted(r.eligibleVoters, r.votes)) return;
    const tally = tallyVotes(r.eligibleVoters ?? {}, r.votes);
    const next: Round = {
      ...r,
      status: tally.outcome,
      closedAt: t,
      // A deadline that has already passed is the truthful reason even if another path got here first.
      closedBy: by === "host" && !due ? "host" : by === "allVoted" && !due ? "allVoted" : "deadline",
      tally: { accept: tally.accept, reject: tally.reject, eligible: tally.eligible },
    };
    if (tally.outcome === "awaitingHost") next.awaitingHostExpiresAt = t + AWAITING_HOST_MS;
    return next;
  });
  return snapshot.val() as Round | null;
}

export async function releaseSlot(roomId: string, roundId: string): Promise<void> {
  await db().ref(`rooms/${roomId}/meta/activeRoundId`).transaction((cur: string | null) => {
    if (cur === null) return null;
    if (cur !== roundId) return; // a newer round owns the slot
    return null;
  });
}

async function removeVoiceException(roomId: string, roundId: string) {
  // Setting null never creates data, so this is safe for ended rooms.
  await db().ref(`rooms/${roomId}/voice/exceptions/${roundId}`).remove();
}

/** Drives a round to its next stable state. Safe to call any number of times. */
export async function reconcileRound(roomId: string, roundId: string): Promise<Round | null> {
  let round = (await roundRef(roomId, roundId).get()).val() as Round | null;
  if (!round) return null;
  const t = now();

  if (round.status === "open") {
    const by: CloseBy | null = t >= round.expiresAt ? "deadline" : allVoted(round.eligibleVoters, round.votes) ? "allVoted" : null;
    if (!by) return round;
    round = await finalizeRound(roomId, roundId, by);
    if (!round) return null;
  }

  if (round.status === "awaitingHost") {
    if (t < (round.awaitingHostExpiresAt ?? 0)) {
      await enqueue("expireAwaitingHostTask", { roomId, roundId }, round.awaitingHostExpiresAt!, `expire-${roomId}-${roundId}`);
      return round;
    }
    // VOTE-12: 2 minutes without a host decision -> Kept.
    const { snapshot } = await roundRef(roomId, roundId).transaction((r: Round | null) => {
      if (r === null) return null;
      if (r.status !== "awaitingHost" || now() < (r.awaitingHostExpiresAt ?? 0)) return;
      return { ...r, status: "kept", closedAt: now() };
    });
    round = snapshot.val() as Round | null;
    if (!round) return null;
  }

  if (round.status === "approved") {
    const leaseExpired = round.applyStatus === "applying" && (round.applyLeaseUntil ?? 0) < t;
    if (!round.applyStatus || leaseExpired) return applyRound(roomId, roundId, "auto");
    if (round.applyStatus === "applying") return round; // another worker holds the lease
  }

  // Terminal (rejected, kept, applied, applyFailed): free the slot and the voice exception.
  await releaseSlot(roomId, roundId);
  await removeVoiceException(roomId, roundId);
  return round;
}

/**
 * VOTE-13: Applying -> Applied | Apply Failed. The provider call happens outside any transaction;
 * a lease prevents parallel workers and a version check on meta.routeVersion prevents obsolete publication.
 */
export async function applyRound(roomId: string, roundId: string, trigger: "auto" | "host" | "task"): Promise<Round | null> {
  const t = now();
  let leased = false;
  const lease = await roundRef(roomId, roundId).transaction((r: Round | null) => {
    if (r === null) return null;
    if (r.status !== "approved" || r.applyStatus === "applied" || r.applyObsolete) return;
    if (r.applyStatus === "applying" && (r.applyLeaseUntil ?? 0) >= t) return;
    if (trigger === "task" && (r.applyAttempts ?? 0) >= ROUTE_APPLY_MAX_AUTO_ATTEMPTS) return;
    leased = true;
    return { ...r, applyStatus: "applying", applyLeaseUntil: t + ROUTE_APPLY_LEASE_MS, applyAttempts: (r.applyAttempts ?? 0) + 1, applyError: null };
  });
  const round = lease.snapshot.val() as Round | null;
  if (!round || !leased || !lease.committed) return round;

  const markFailed = async (reason: string, obsolete: boolean) => {
    await writeIfRoomActive(roomId, {
      [`rooms/${roomId}/rounds/${roundId}/applyStatus`]: "applyFailed",
      [`rooms/${roomId}/rounds/${roundId}/applyError`]: reason,
      [`rooms/${roomId}/rounds/${roundId}/applyObsolete`]: obsolete,
      [`rooms/${roomId}/rounds/${roundId}/applyLeaseUntil`]: null,
    });
    await releaseSlot(roomId, roundId);
    await removeVoiceException(roomId, roundId);
    const attempts = round.applyAttempts ?? 1;
    if (!obsolete && attempts < ROUTE_APPLY_MAX_AUTO_ATTEMPTS) {
      await enqueue("retryRouteTask", { roomId, roundId }, now() + 30_000 * attempts, `retry-${roomId}-${roundId}-${attempts}`);
    }
    logSafe("route_apply_failed", { roomId, roundId, reason, obsolete, attempts });
    return (await roundRef(roomId, roundId).get()).val() as Round | null;
  };

  const [metaSnap, routeSnap] = await Promise.all([db().ref(`rooms/${roomId}/meta`).get(), db().ref(`rooms/${roomId}/route`).get()]);
  const meta = metaSnap.val() as RoomMeta | null;
  if (!meta || meta.status !== "active") return null;
  const rawRoute = routeSnap.val();
  if (rawRoute === null || (meta.routeVersion ?? 0) !== round.baseRouteVersion) return markFailed("ROUTE_OBSOLETE", true);
  // RTDB omits empty stops/steps; restore them, but never repair a malformed route.
  const parsed = parseStoredRoute<SharedRoute>(rawRoute);
  if (!parsed.ok) return markFailed("ROUTE_DATA_INVALID", true);
  const route = parsed.route;

  const next = applyRouteChange(route, round.change);
  if (!next.ok) return markFailed(next.reason, true);

  const hostLoc = (await db().ref(`rooms/${roomId}/locations/${meta.hostUid}`).get()).val() as MemberLocation | null;
  if (!hostLoc || hostFixAgeMs(hostLoc, now()) > ROUTE_ORIGIN_MAX_AGE_MS) return markFailed("HOST_LOCATION_UNAVAILABLE", false);
  const origin = { lat: hostLoc.lat, lng: hostLoc.lng };

  let geometry;
  try {
    geometry = await computeRoute(origin, { placeId: next.value.destination.placeId }, next.value.stops.map((s) => ({ placeId: s.placeId })), route.travelMode);
  } catch (err) {
    const reason = err instanceof HttpsError ? String((err.details as { reason?: string })?.reason ?? "PROVIDER_UNAVAILABLE") : "PROVIDER_UNAVAILABLE";
    return markFailed(reason, false);
  }

  // Claim the next version atomically; losing means another publication happened first.
  const base = round.baseRouteVersion;
  const claim = await db().ref(`rooms/${roomId}/meta`).transaction((m: RoomMeta | null) => {
    if (m === null) return null;
    if (m.status !== "active" || (m.routeVersion ?? 0) !== base) return;
    return { ...m, routeVersion: base + 1, lastActivityAt: now() };
  });
  if (!claim.committed || !claim.snapshot.exists()) return markFailed("ROUTE_OBSOLETE", true);

  const published: SharedRoute = {
    ...geometry,
    version: base + 1,
    routeId: `${roomId}-v${base + 1}`,
    destination: next.value.destination,
    stops: next.value.stops,
    origin,
    travelMode: route.travelMode,
    computedAt: now(),
    sourceRoundId: roundId,
  };
  await writeIfRoomActive(roomId, {
    [`rooms/${roomId}/route`]: published,
    [`rooms/${roomId}/rounds/${roundId}/applyStatus`]: "applied",
    [`rooms/${roomId}/rounds/${roundId}/appliedRouteVersion`]: base + 1,
    [`rooms/${roomId}/rounds/${roundId}/applyLeaseUntil`]: null,
  });
  await releaseSlot(roomId, roundId);
  await removeVoiceException(roomId, roundId);
  logSafe("route_applied", { roomId, roundId, version: base + 1 });
  return (await roundRef(roomId, roundId).get()).val() as Round | null;
}

/** Lazy backstop used by every voting command: reconciles the room's active round first. */
export async function reconcileActiveRound(roomId: string): Promise<void> {
  const active = (await db().ref(`rooms/${roomId}/meta/activeRoundId`).get()).val() as string | null;
  if (active) await reconcileRound(roomId, active);
}
