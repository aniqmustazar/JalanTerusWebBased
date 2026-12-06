import { getMessaging } from "firebase-admin/messaging";
import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { sosEndDecision } from "../../../../shared/rules";
import type { Participant, SosIncident, SosResponseKind } from "../../../../shared/types";
import { callableOpts, db, EMULATOR, now } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { requireActiveMember, requireUser } from "../core/guards";
import { mapLimit } from "../core/pool";
import { rateLimit } from "../core/rateLimit";
import { touchRoom, writeIfRoomActive } from "../core/room";
import { Id, parse, SosCategorySchema } from "../core/schemas";

const ClientIncidentId = z.string().regex(/^[A-Za-z0-9-]{16,64}$/);

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"), roomId: Id, clientIncidentId: ClientIncidentId,
    // Activation location captured once by the sender's browser; null = unavailable. Immutable after create.
    location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).nullable(), ageMs: z.number().min(0).max(3_600_000) }).nullable(),
  }),
  z.object({ action: z.literal("updateDetails"), roomId: Id, incidentId: ClientIncidentId, category: SosCategorySchema.nullable() }),
  z.object({ action: z.literal("respond"), roomId: Id, incidentId: ClientIncidentId, response: z.enum(["seen", "helping", "navigating"]) }),
  z.object({ action: z.literal("end"), roomId: Id, incidentId: ClientIncidentId, outcome: z.enum(["resolved", "cancelled"]), hostConfirmed: z.boolean().default(false) }),
]);

const FIELD: Record<SosResponseKind, "seenAt" | "helpingAt" | "navigatingAt"> = { seen: "seenAt", helping: "helpingAt", navigating: "navigatingAt" };

/**
 * One notification attempt per eligible recipient per incident (SOS-08). The outbox claim is a
 * transaction per recipient, so retries of create and detail edits never resend. Best effort only:
 * FCM acceptance is not proof the person saw the alert.
 */
async function notifyRoom(roomId: string, incidentId: string, senderUid: string, senderName: string, roomName: string) {
  const parts = ((await db().ref(`rooms/${roomId}/participants`).get()).val() ?? {}) as Record<string, Participant>;
  const recipients = Object.entries(parts).filter(([u, p]) => u !== senderUid && p.status === "active").map(([u]) => u);
  const started = Date.now();
  // Recipients in parallel (bounded) so later members are not delayed behind earlier ones; each stays isolated.
  await mapLimit(recipients, 10, async (rUid) => {
    try { await notifyOne(roomId, incidentId, rUid, senderName, roomName); } catch (err) {
      // Release the claim so a retry of create can still reach this person; never stop the remaining recipients.
      await db().ref(`roomPrivate/${roomId}/sosOutbox/${incidentId}/${rUid}`).remove().catch(() => undefined);
      logSafe("sos_notify_failed", { roomId, incidentId, message: err instanceof Error ? err.message : "unknown" });
    }
  });
  logSafe("sos_notified", { roomId, incidentId, recipients: recipients.length, durationMs: Date.now() - started });
}

async function notifyOne(roomId: string, incidentId: string, rUid: string, senderName: string, roomName: string) {
  let claimed = false;
  await db().ref(`roomPrivate/${roomId}/sosOutbox/${incidentId}/${rUid}`).transaction((cur: unknown) => {
    if (cur !== null) { claimed = false; return; }
    claimed = true;
    return { state: "claimed", at: now() };
  });
  if (!claimed) return;
  const tokens = ((await db().ref(`users/${rUid}/pushTokens`).get()).val() ?? {}) as Record<string, { token: string }>;
  const entries = Object.entries(tokens);
  let accepted = 0;
  if (EMULATOR) { // local emulator: never send a real notification
    await db().ref(`roomPrivate/${roomId}/sosOutbox/${incidentId}/${rUid}`).set({ state: "emulatorSkipped", accepted: 0, at: now() });
    return;
  }
  for (const [key, { token }] of entries) {
    try {
      await getMessaging().send({
        token,
        // Data-only: the single service worker renders it. No coordinates or private tokens in the payload.
        data: { type: "sos", roomId, incidentId, title: `SOS in ${roomName}`.slice(0, 80), body: `${senderName} needs help. Tap to open.`.slice(0, 120) },
        webpush: { headers: { Urgency: "high", TTL: "3600" } },
      });
      accepted++;
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (code.includes("registration-token-not-registered") || code.includes("invalid-registration-token") || code.includes("invalid-argument")) {
        await db().ref(`users/${rUid}/pushTokens/${key}`).remove(); // stale token cleanup
      }
    }
  }
  await db().ref(`roomPrivate/${roomId}/sosOutbox/${incidentId}/${rUid}`).set({ state: entries.length ? "attempted" : "noToken", accepted, at: now() });
}

export const sos = onCall(callableOpts, async (req) => {
  try {
    const { uid, profile } = await requireUser(req);
    const input = parse(Input, req.data);
    const { meta, isHost } = await requireActiveMember(input.roomId, uid);
    const ref = db().ref(`rooms/${input.roomId}/sos/${"clientIncidentId" in input ? input.clientIncidentId : input.incidentId}`);

    switch (input.action) {
      case "create": {
        // Idempotent create-if-absent keyed by the client incident id; no category required (revised SOS-01).
        let result = "conflict" as "created" | "existing" | "conflict";
        await rateLimit("sosCreate", uid).catch(async (e) => {
          // A retry of an already-accepted incident must still reconcile even when rate limited.
          if ((await ref.get()).val()?.senderUid === uid) return;
          throw e;
        });
        const t = now();
        const res = await ref.transaction((cur: SosIncident | null) => {
          if (cur === null) {
            result = "created";
            const incident: SosIncident = {
              senderUid: uid, senderName: profile.displayName, category: null, status: "active", createdAt: t,
              activationLocation: input.location
                ? { lat: input.location.lat, lng: input.location.lng, accuracy: input.location.accuracy, capturedAt: t - input.location.ageMs }
                : null,
            };
            return incident;
          }
          result = cur.senderUid === uid ? "existing" : "conflict";
          return;
        });
        if (result === "conflict") fail("NOT_SOS_AUTHORITY");
        // Guard against resurrecting an ended room's data.
        if ((await db().ref(`rooms/${input.roomId}/meta/status`).get()).val() !== "active") { await ref.remove(); fail("ROOM_ENDED"); }
        if (result === "created") {
          await touchRoom(input.roomId);
          logSafe("sos_created", { roomId: input.roomId, incidentId: input.clientIncidentId });
        }
        await notifyRoom(input.roomId, input.clientIncidentId, uid, profile.displayName, meta.name); // outbox makes this a no-op on retry
        return { incidentId: input.clientIncidentId, status: (res.snapshot.val() as SosIncident).status };
      }

      case "updateDetails": {
        let outcome = "missing" as "ok" | "missing" | "notSender" | "notActive";
        await ref.transaction((cur: SosIncident | null) => {
          if (cur === null) { outcome = "missing"; return null; }
          if (cur.senderUid !== uid) { outcome = "notSender"; return; }
          if (cur.status !== "active") { outcome = "notActive"; return; }
          outcome = "ok";
          return { ...cur, category: input.category }; // no new incident, no new notification
        });
        if (outcome === "missing") fail("INCIDENT_NOT_FOUND");
        if (outcome === "notSender") fail("NOT_SOS_AUTHORITY");
        if (outcome === "notActive") fail("SOS_NOT_ACTIVE");
        return { ok: true };
      }

      case "respond": {
        const incident = (await ref.get()).val() as SosIncident | null;
        if (!incident) fail("INCIDENT_NOT_FOUND");
        if (incident.status !== "active") fail("SOS_NOT_ACTIVE");
        const rRef = db().ref(`rooms/${input.roomId}/sosResponses/${input.incidentId}/${uid}`);
        const field = FIELD[input.response];
        const existing = (await rRef.child(field).get()).val();
        if (!existing) {
          await writeIfRoomActive(input.roomId, {
            [`rooms/${input.roomId}/sosResponses/${input.incidentId}/${uid}/${field}`]: now(),
            [`rooms/${input.roomId}/sosResponses/${input.incidentId}/${uid}/displayName`]: profile.displayName,
          });
        }
        return { ok: true }; // responses never change incident status (SOS-03)
      }

      case "end": {
        let decision: ReturnType<typeof sosEndDecision> | null = null;
        const t = now();
        const res = await ref.transaction((cur: SosIncident | null) => {
          if (cur === null) return null;
          decision = sosEndDecision(cur, uid, isHost, input.hostConfirmed);
          if (!decision.ok) return;
          return { ...cur, status: input.outcome, endedAt: t, endedByUid: uid, endedByRole: decision.value };
        });
        if (!res.snapshot.exists()) fail("INCIDENT_NOT_FOUND");
        const d = decision as ReturnType<typeof sosEndDecision> | null;
        if (d && !d.ok) fail(d.reason, { status: (res.snapshot.val() as SosIncident).status });
        logSafe("sos_ended", { roomId: input.roomId, incidentId: input.incidentId, outcome: input.outcome });
        return { status: (res.snapshot.val() as SosIncident).status };
      }
    }
  } catch (e) { wrapUnexpected(e); }
});
