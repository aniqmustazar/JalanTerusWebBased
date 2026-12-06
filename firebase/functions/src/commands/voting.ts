import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { VOTE_DEFAULT_SEC } from "../../../../shared/constants";
import { newStopId } from "../../../../shared/journey";
import { allVoted, validateDuration } from "../../../../shared/rules";
import type { Participant, Place, Proposal, RoomMeta, Round, RouteChange, SharedRoute, Vote } from "../../../../shared/types";
import { callableOpts, db, now, ROUTES_KEY } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { getRoomMeta, requireActiveMember, requireHost, requireUser, requireVerifiedMember } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { readStoredRoute } from "../core/routeStore";
import { touchRoom, writeIfRoomActive } from "../core/room";
import { ChangeInput, Id, parse } from "../core/schemas";
import { enqueue } from "../core/tasks";
import { applyRound, finalizeRound, reconcileActiveRound, reconcileRound, releaseSlot } from "../domain/voteEngine";
import { resolvePlace } from "../providers/google";

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("startVote"), roomId: Id, change: ChangeInput,
    // C05: every new round is timed (Free Control removed). Rounds already stored as "free" still finish normally.
    mode: z.literal("timed").default("timed"), durationSec: z.number().int().default(VOTE_DEFAULT_SEC),
  }),
  z.object({ action: z.literal("castVote"), roomId: Id, roundId: Id, choice: z.enum(["accept", "reject"]) }),
  z.object({ action: z.literal("endVote"), roomId: Id, roundId: Id }),
  z.object({ action: z.literal("resolveInconclusive"), roomId: Id, roundId: Id, decision: z.enum(["approve", "keep"]) }),
  z.object({ action: z.literal("retryApply"), roomId: Id, roundId: Id }),
]);

const getRound = async (roomId: string, roundId: string) => {
  const r = (await db().ref(`rooms/${roomId}/rounds/${roundId}`).get()).val() as Round | null;
  if (!r) fail("ROUND_NOT_FOUND");
  return r;
};

export const voting = onCall({ ...callableOpts, secrets: [ROUTES_KEY] }, async (req) => {
  try {
    const { uid, profile } = await requireUser(req);
    const input = parse(Input, req.data);
    await reconcileActiveRound(input.roomId); // lazy finalization backstop

    switch (input.action) {
      case "startVote": {
        await requireActiveMember(input.roomId, uid);
        await rateLimit("startVote", uid);
        if (!validateDuration(input.durationSec)) fail("INVALID_DURATION");
        const route = await readStoredRoute<SharedRoute>(`rooms/${input.roomId}/route`);
        if (!route) fail("ROUTE_NOT_SET");

        // Early busy check avoids a paid Places call; the transaction below is the real guard.
        const metaNow = await getRoomMeta(input.roomId);
        if (metaNow.activeRoundId) fail("ROUND_BUSY", { currentRoundId: metaNow.activeRoundId });

        let change: RouteChange;
        if (input.change.type === "removeStop") {
          if (input.change.stopIndex >= route.stops.length) fail("INVALID_CHANGE");
          change = { type: "removeStop", stopIndex: input.change.stopIndex };
        } else {
          await rateLimit("placeLookup", uid);
          const place: Place = await resolvePlace(input.change.placeId);
          change = input.change.type === "addStop"
            ? { type: "addStop", place: { ...place, sid: newStopId() }, ...(input.change.stopIndex !== undefined ? { stopIndex: input.change.stopIndex } : {}) }
            : { type: "setDestination", place };
        }

        const roundId = db().ref(`rooms/${input.roomId}/rounds`).push().key!;
        let busyWith = null as string | null;
        const claim = await db().ref(`rooms/${input.roomId}/meta`).transaction((m: RoomMeta | null) => {
          if (m === null) return null;
          if (m.status !== "active") return;
          if (m.activeRoundId) { busyWith = m.activeRoundId; return; }
          busyWith = null;
          return { ...m, activeRoundId: roundId, lastActivityAt: now() };
        });
        if (!claim.snapshot.exists()) fail("ROOM_NOT_FOUND");
        if (!claim.committed) fail(busyWith ? "ROUND_BUSY" : "ROOM_ENDED", busyWith ? { currentRoundId: busyWith } : undefined);
        const meta = claim.snapshot.val() as RoomMeta;

        // Anything failing between claiming the slot and writing the round must free the slot, or the room could never vote again.
        const round = await (async () => {
          // VOTE-02: freeze verified members with active participation at open time.
          const [verifiedSnap, partsSnap] = await Promise.all([
            db().ref(`rooms/${input.roomId}/verifiedMembers`).get(),
            db().ref(`rooms/${input.roomId}/participants`).get(),
          ]);
          const parts = (partsSnap.val() ?? {}) as Record<string, Participant>;
          const eligibleVoters: Record<string, true> = {};
          for (const u of Object.keys(verifiedSnap.val() ?? {})) if (parts[u]?.status === "active") eligibleVoters[u] = true;
          eligibleVoters[uid] = true; // proposer is an active verified member (checked above)

          const t = now();
          const proposal: Proposal = { source: "member", proposerUid: uid, proposerName: profile.displayName, change, createdAt: t, roundId };
          const round: Round = {
            proposalId: roundId, proposerUid: uid, proposerName: profile.displayName, change, status: "open",
            mode: input.mode, durationSec: input.durationSec, openedAt: t, expiresAt: t + input.durationSec * 1000,
            baseRouteVersion: meta.routeVersion ?? 0, eligibleVoters,
            votes: { [uid]: { choice: "accept", acceptedAt: t } }, // VOTE-01: proposer's Accept counts once
          };
          const written = await writeIfRoomActive(input.roomId, {
            [`rooms/${input.roomId}/proposals/${roundId}`]: proposal,
            [`rooms/${input.roomId}/rounds/${roundId}`]: round,
            [`rooms/${input.roomId}/voice/exceptions/${roundId}`]: true, // VOICE-04 temporary speaking eligibility
          });
          if (!written) fail("ROOM_ENDED");
          return round;
        })().catch(async (e) => { await releaseSlot(input.roomId, roundId); throw e; });
        logSafe("vote_opened", { roomId: input.roomId, roundId, mode: input.mode, durationSec: input.durationSec });
        // I2-06: a proposer-only electorate (1/1) is already complete — close and apply now, no deadline task needed.
        if (allVoted(round.eligibleVoters, round.votes)) {
          const after = await reconcileRound(input.roomId, roundId);
          return { roundId, expiresAt: round.expiresAt, status: after?.status ?? null };
        }
        await enqueue("finalizeVoteTask", { roomId: input.roomId, roundId }, round.expiresAt, `finalize-${input.roomId}-${roundId}`);
        return { roundId, expiresAt: round.expiresAt, status: round.status };
      }

      case "castVote": {
        // U-06: frozen list + verified membership; active participation is not required to vote.
        await requireVerifiedMember(input.roomId, uid);
        // `as` keeps the full union: TS does not track assignments made inside the transaction callback.
        let outcome = "missing" as "ok" | "closed" | "notEligible" | "final" | "missing";
        const t = now();
        await db().ref(`rooms/${input.roomId}/rounds/${input.roundId}`).transaction((r: Round | null) => {
          if (r === null) { outcome = "missing"; return null; }
          if (r.status !== "open" || t >= r.expiresAt) { outcome = "closed"; return; }
          if (!r.eligibleVoters?.[uid]) { outcome = "notEligible"; return; }
          const prev = r.votes?.[uid];
          if (prev) { outcome = prev.choice === input.choice ? "ok" : "final"; return; }
          outcome = "ok";
          const vote: Vote = { choice: input.choice, acceptedAt: t };
          return { ...r, votes: { ...(r.votes ?? {}), [uid]: vote } };
        });
        if (outcome === "missing") fail("ROUND_NOT_FOUND");
        if (outcome === "notEligible") fail("NOT_ELIGIBLE");
        if (outcome === "final") fail("VOTE_FINAL"); // VOTE-03: first accepted vote is final
        if (outcome === "closed") {
          const r = await reconcileRound(input.roomId, input.roundId);
          fail("ROUND_CLOSED", { status: r?.status ?? null });
        }
        await touchRoom(input.roomId);
        // I2-06: the last frozen vote closes the round immediately (idempotent; a no-op while votes are missing).
        const after = await reconcileRound(input.roomId, input.roundId);
        return { ok: true, status: after?.status ?? null };
      }

      case "endVote": {
        await requireHost(input.roomId, uid);
        const r = await getRound(input.roomId, input.roundId);
        if (r.status !== "open") fail("ROUND_CLOSED");
        // C05: the host may end ANY open round early. It closes voting and counts the valid votes as at the deadline
        // (majority / tie -> awaiting host); it never forces an approval.
        await finalizeRound(input.roomId, input.roundId, "host");
        const after = await reconcileRound(input.roomId, input.roundId);
        return { status: after?.status ?? null };
      }

      case "resolveInconclusive": {
        await requireHost(input.roomId, uid);
        const t = now();
        let ok = false;
        const res = await db().ref(`rooms/${input.roomId}/rounds/${input.roundId}`).transaction((r: Round | null) => {
          if (r === null) return null;
          // VOTE-08/09: only an inconclusive round, before its 2-minute expiry. A clear rejection never comes here.
          if (r.status !== "awaitingHost" || t >= (r.awaitingHostExpiresAt ?? 0)) { ok = false; return; }
          ok = true;
          return { ...r, status: input.decision === "approve" ? "approved" : "kept", hostDecision: { decision: input.decision, decidedAt: t, decidedBy: uid } };
        });
        if (!res.snapshot.exists()) fail("ROUND_NOT_FOUND");
        if (!ok || !res.committed) { await reconcileRound(input.roomId, input.roundId); fail("NOT_AWAITING_HOST"); }
        const after = await reconcileRound(input.roomId, input.roundId);
        return { status: after?.status ?? null, applyStatus: after?.applyStatus ?? null };
      }

      case "retryApply": {
        await requireHost(input.roomId, uid);
        const r = await getRound(input.roomId, input.roundId);
        if (r.status !== "approved" || r.applyStatus !== "applyFailed") fail("APPLY_NOT_RETRYABLE");
        if (r.applyObsolete) fail("ROUTE_OBSOLETE");
        const meta = await getRoomMeta(input.roomId);
        if ((meta.routeVersion ?? 0) !== r.baseRouteVersion) fail("ROUTE_OBSOLETE"); // D-05
        const after = await applyRound(input.roomId, input.roundId, "host");
        await touchRoom(input.roomId);
        return { applyStatus: after?.applyStatus ?? null, applyError: after?.applyError ?? null };
      }
    }
  } catch (e) { wrapUnexpected(e); }
});
