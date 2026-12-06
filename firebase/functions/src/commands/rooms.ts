import { randomBytes, randomInt } from "node:crypto";
import { onCall } from "firebase-functions/v2/https";
import { distanceBetween, geohashForLocation, geohashQueryBounds } from "geofire-common";
import { z } from "zod";
import { DISCOVERY_RADIUS_M } from "../../../../shared/constants";
import { isExpired, validateExpiryDate } from "../../../../shared/expiry";
import {
  entryDecision, isHostFixUsable, normalizeRoomCode, ROOM_CODE_ALPHABET, validateFirstJoinProximity, validateFix,
} from "../../../../shared/rules";
import type { EntryMode, Fix, JoinRequest, JoinVia, MemberLocation, Participant, RoomMeta, UserRoomEntry } from "../../../../shared/types";
import { callableOpts, db, now, SERVER_TS } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { getRoomMeta, requireActiveMember, requireHost, requireUser, requireVerifiedMember } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { touchRoom, writeIfRoomActive } from "../core/room";
import { EntryModeSchema, FixSchema, Id, IsoDate, parse } from "../core/schemas";
import { endRoomData } from "../domain/roomEnd";

const Token = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);

const Input = z.discriminatedUnion("action", [
  // R02: new rooms must choose an expiry date (ISO date, meaning 00:00 Asia/Kuala_Lumpur at its start).
  z.object({ action: z.literal("createRoom"), name: z.string().trim().min(1).max(60), entryMode: EntryModeSchema, fix: FixSchema, requestId: Id, expiryDate: IsoDate }),
  z.object({ action: z.literal("updateSettings"), roomId: Id, entryMode: EntryModeSchema.optional(), fix: FixSchema.optional() }),
  z.object({ action: z.literal("getInvite"), roomId: Id }),
  z.object({ action: z.literal("findNearby"), fix: FixSchema }),
  z.object({
    action: z.literal("requestJoin"),
    via: z.enum(["discovery", "code", "link"]),
    roomId: Id.optional(),
    code: z.string().max(12).optional(),
    inviteToken: Token.optional(),
    fix: FixSchema,
  }),
  z.object({ action: z.literal("approveJoin"), roomId: Id, uid: z.string().min(1).max(128) }),
  z.object({ action: z.literal("declineJoin"), roomId: Id, uid: z.string().min(1).max(128) }),
  z.object({ action: z.literal("acceptAll"), roomId: Id }),
  z.object({ action: z.literal("leave"), roomId: Id }),
  z.object({ action: z.literal("rejoin"), roomId: Id }),
  z.object({ action: z.literal("end"), roomId: Id }),
  z.object({ action: z.literal("delete"), roomId: Id }),
]);

const newToken = () => randomBytes(32).toString("base64url");
/** Upper bound on rooms verified per discovery call (each costs two reads). */
const DISCOVERY_MAX_CHECKS = 40;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newCode = () => Array.from({ length: 6 }, () => ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)]).join("");

async function reserveCode(roomId: string): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = newCode();
    let mine = false;
    await db().ref(`roomCodes/${code}`).transaction((cur: string | null) => {
      if (cur === null) { mine = true; return roomId; }
      mine = cur === roomId;
      return;
    });
    if (mine) return code;
  }
  fail("INTERNAL");
}

/** Own-user room summary: what the Rejoin list needs without reading the room itself (R01). */
export function roomSummary(meta: Pick<RoomMeta, "name" | "expiresAt" | "expiryDate">, isHost: boolean, t: number): UserRoomEntry {
  return { name: meta.name, verifiedAt: t, isHost, ...(meta.expiresAt ? { expiresAt: meta.expiresAt, expiryDate: meta.expiryDate } : {}) };
}

function verifyUpdates(roomId: string, uid: string, displayName: string, meta: RoomMeta, via: JoinVia, hadRequest: boolean) {
  const t = now();
  const u: Record<string, unknown> = {
    [`rooms/${roomId}/verifiedMembers/${uid}`]: { verifiedAt: t, via },
    [`rooms/${roomId}/participants/${uid}`]: { status: "active", role: "member", displayName, updatedAt: t } satisfies Participant,
    [`userRooms/${uid}/${roomId}`]: roomSummary(meta, false, t),
  };
  if (hadRequest) u[`rooms/${roomId}/joinRequests/${uid}/status`] = "approved";
  return u;
}

async function reactivate(roomId: string, uid: string) {
  const ref = db().ref(`rooms/${roomId}/participants/${uid}`);
  const p = (await ref.get()).val() as Participant | null;
  if (!p) fail("NOT_VERIFIED");
  if (p.status !== "active") {
    await writeIfRoomActive(roomId, {
      [`rooms/${roomId}/participants/${uid}/status`]: "active",
      [`rooms/${roomId}/participants/${uid}/updatedAt`]: now(),
    });
  }
}

async function resolveRoomId(input: { via: JoinVia; roomId?: string; code?: string; inviteToken?: string }): Promise<string> {
  if (input.via === "discovery") {
    if (!input.roomId) fail("INVALID_INPUT");
    return input.roomId;
  }
  if (input.via === "code") {
    const code = normalizeRoomCode(input.code ?? "");
    if (!code) fail("ROOM_NOT_FOUND");
    const id = (await db().ref(`roomCodes/${code}`).get()).val() as string | null;
    if (!id) fail("ROOM_NOT_FOUND");
    return id;
  }
  // Link: the backend-validated invite token is what distinguishes link entry from code entry (ADR-02).
  if (input.inviteToken) {
    const id = (await db().ref(`roomInvites/${input.inviteToken}`).get()).val() as string | null;
    if (id) return id;
  }
  const code = normalizeRoomCode(input.code ?? "");
  const byCode = code ? ((await db().ref(`roomCodes/${code}`).get()).val() as string | null) : null;
  if (byCode) {
    const meta = (await db().ref(`rooms/${byCode}/meta`).get()).val() as RoomMeta | null;
    if (meta?.entryMode === "linkDisabled") fail("LINKS_DISABLED");
  }
  fail("ROOM_NOT_FOUND"); // stale or rotated link
}

export const rooms = onCall(callableOpts, async (req) => {
  try {
    const { uid, profile } = await requireUser(req);
    const input = parse(Input, req.data);
    const t = now();

    switch (input.action) {
      case "createRoom": {
        await rateLimit("createRoom", uid);
        const fixCheck = validateFix(input.fix);
        if (!fixCheck.ok) fail(fixCheck.reason);
        const expiry = validateExpiryDate(input.expiryDate, t);
        if (!expiry.ok) fail("INVALID_EXPIRY");
        // Idempotency: the requestId is claimed atomically, so concurrent duplicates cannot create two rooms.
        const reqRef = db().ref(`createRequests/${uid}/${input.requestId}`);
        const roomId = db().ref("rooms").push().key!;
        let owner = null as string | null;
        await reqRef.transaction((cur: string | null) => { owner = cur; return cur === null ? roomId : undefined; });
        // Tombstone left by endRoomData: that room was ended/deleted/expired; never recreate it from a late retry.
        if (owner !== null && String(owner).startsWith("ended-")) fail("ROOM_ENDED");
        if (owner !== null) {
          // Another attempt with this id exists: return its room, waiting briefly if it is still being created.
          for (let i = 0; i < 6; i++) {
            const meta = (await db().ref(`rooms/${owner}/meta`).get()).val() as RoomMeta | null;
            if (meta) return { roomId: owner, code: meta.code };
            await sleep(500);
          }
          // That attempt never finished (crashed before writing): take over the request id, only if unchanged.
          const prev = owner;
          const take = await reqRef.transaction((cur: string | null) => (cur === null ? null : cur === prev ? roomId : undefined));
          if (!take.committed) fail("INTERNAL");
        }
        const code = await reserveCode(roomId);
        const inviteToken = input.entryMode === "linkDisabled" ? null : newToken();
        const meta: RoomMeta = {
          name: input.name, code, hostUid: uid, hostDisplayName: profile.displayName, entryMode: input.entryMode,
          status: "active", createdAt: t, lastActivityAt: t, activeRoundId: null, routeVersion: 0,
          expiresAt: expiry.expiresAt, expiryDate: input.expiryDate,
        };
        const updates: Record<string, unknown> = {
          [`rooms/${roomId}/meta`]: meta,
          [`rooms/${roomId}/verifiedMembers/${uid}`]: { verifiedAt: t, via: "code" },
          [`rooms/${roomId}/participants/${uid}`]: { status: "active", role: "host", displayName: profile.displayName, updatedAt: t } satisfies Participant,
          [`rooms/${roomId}/locations/${uid}`]: { lat: input.fix.lat, lng: input.fix.lng, accuracy: input.fix.accuracy, ageMs: input.fix.ageMs, ts: SERVER_TS },
          [`rooms/${roomId}/voice`]: { enabled: true, muteAll: false, updatedAt: t },
          [`userRooms/${uid}/${roomId}`]: roomSummary(meta, true, t),
          [`discoveryIndex/${roomId}`]: { geohash: geohashForLocation([input.fix.lat, input.fix.lng]), lat: input.fix.lat, lng: input.fix.lng, updatedAt: t },
          [`roomPrivate/${roomId}`]: { code, inviteToken, createdBy: { uid, requestId: input.requestId } },
          [`createRequests/${uid}/${input.requestId}`]: roomId,
        };
        if (inviteToken) updates[`roomInvites/${inviteToken}`] = roomId;
        await db().ref().update(updates);
        logSafe("room_created", { roomId });
        return { roomId, code };
      }

      case "updateSettings": {
        await requireHost(input.roomId, uid);
        const updates: Record<string, unknown> = {};
        if (input.entryMode) {
          const priv = (await db().ref(`roomPrivate/${input.roomId}`).get()).val() as { inviteToken?: string | null } | null;
          updates[`rooms/${input.roomId}/meta/entryMode`] = input.entryMode;
          if (input.entryMode === "linkDisabled" && priv?.inviteToken) {
            updates[`roomInvites/${priv.inviteToken}`] = null;
            updates[`roomPrivate/${input.roomId}/inviteToken`] = null;
          } else if (input.entryMode !== "linkDisabled" && !priv?.inviteToken) {
            const token = newToken(); // re-enabling issues a fresh link; old links stay invalid
            updates[`roomInvites/${token}`] = input.roomId;
            updates[`roomPrivate/${input.roomId}/inviteToken`] = token;
          }
        }
        if (input.fix) {
          const c = validateFix(input.fix);
          if (!c.ok) fail(c.reason);
          updates[`discoveryIndex/${input.roomId}`] = { geohash: geohashForLocation([input.fix.lat, input.fix.lng]), lat: input.fix.lat, lng: input.fix.lng, updatedAt: t };
        }
        if (Object.keys(updates).length) await writeIfRoomActive(input.roomId, updates);
        await touchRoom(input.roomId);
        return { ok: true };
      }

      case "getInvite": {
        // U-01 default: any active member may share the link.
        const { meta } = await requireActiveMember(input.roomId, uid);
        const priv = (await db().ref(`roomPrivate/${input.roomId}`).get()).val() as { inviteToken?: string | null } | null;
        return { code: meta.code, inviteToken: meta.entryMode === "linkDisabled" ? null : priv?.inviteToken ?? null };
      }

      case "findNearby": {
        await rateLimit("discovery", uid);
        const c = validateFix(input.fix);
        if (!c.ok) fail(c.reason);
        const center: [number, number] = [input.fix.lat, input.fix.lng];
        const bounds = geohashQueryBounds(center, DISCOVERY_RADIUS_M);
        // Bounded work: geohash cells read in parallel, nearest candidates first, at most DISCOVERY_MAX_CHECKS rooms verified (in parallel).
        const snaps = await Promise.all(bounds.map(([start, end]) => db().ref("discoveryIndex").orderByChild("geohash").startAt(start).endAt(end).limitToFirst(50).get()));
        const near = new Map<string, number>();
        for (const snap of snaps) snap.forEach((child) => {
          const v = child.val() as { lat: number; lng: number };
          const d = distanceBetween([v.lat, v.lng], center) * 1000;
          if (d <= DISCOVERY_RADIUS_M) near.set(child.key!, d);
        });
        const candidates = [...near].sort((a, b) => a[1] - b[1]).slice(0, DISCOVERY_MAX_CHECKS).map(([id]) => id);
        const checked = await Promise.all(candidates.map(async (roomId) => {
          const meta = (await db().ref(`rooms/${roomId}/meta`).get()).val() as RoomMeta | null;
          if (!meta || meta.status !== "active" || isExpired(meta, now())) return null;
          // U-13: exclude rooms whose host fix is stale/inaccurate or no longer nearby.
          const host = (await db().ref(`rooms/${roomId}/locations/${meta.hostUid}`).get()).val() as MemberLocation | null;
          if (!isHostFixUsable(host, now()) || distanceBetween([host.lat, host.lng], center) * 1000 > DISCOVERY_RADIUS_M) return null;
          return { roomId, name: meta.name, code: meta.code, hostDisplayName: meta.hostDisplayName }; // never coordinates
        }));
        return { rooms: checked.filter((r) => r !== null).slice(0, 20) };
      }

      case "requestJoin": {
        await rateLimit("joinRequest", uid);
        const roomId = await resolveRoomId(input);
        const meta = await getRoomMeta(roomId);

        // Independent reads in parallel; the host fix is used only on the first-join path.
        const [verified, existingSnap, hostSnap] = await Promise.all([
          db().ref(`rooms/${roomId}/verifiedMembers/${uid}`).get(),
          db().ref(`rooms/${roomId}/joinRequests/${uid}`).get(),
          db().ref(`rooms/${roomId}/locations/${meta.hostUid}`).get(),
        ]);
        // ROOM-05: verified members rejoin without proximity or approval.
        if (verified.exists()) {
          await reactivate(roomId, uid);
          await touchRoom(roomId);
          return { status: "alreadyVerified", roomId };
        }

        const entry = entryDecision(meta.entryMode as EntryMode, input.via);
        if (!entry.ok) fail(entry.reason);

        const existing = existingSnap.val() as JoinRequest | null;
        if (existing?.status === "pending") return { status: "pending", roomId };

        const host = hostSnap.val() as MemberLocation | null;
        const prox = validateFirstJoinProximity(input.fix as Fix, host, now());
        if (!prox.ok) {
          logSafe("join_rejected", { roomId, reason: prox.reason, via: input.via });
          fail(prox.reason);
        }

        if (entry.value.needsApproval) {
          const request: JoinRequest = { status: "pending", requestedAt: t, displayName: profile.displayName, via: input.via, distanceM: Math.round(prox.value) };
          await writeIfRoomActive(roomId, { [`rooms/${roomId}/joinRequests/${uid}`]: request });
          await touchRoom(roomId);
          return { status: "pending", roomId };
        }
        await writeIfRoomActive(roomId, verifyUpdates(roomId, uid, profile.displayName, meta, input.via, false));
        await touchRoom(roomId);
        return { status: "verified", roomId };
      }

      case "approveJoin":
      case "acceptAll": {
        const { meta } = await requireHost(input.roomId, uid);
        const all = (await db().ref(`rooms/${input.roomId}/joinRequests`).get()).val() as Record<string, JoinRequest> | null;
        const targets = Object.entries(all ?? {}).filter(([u, r]) => r.status === "pending" && (input.action === "acceptAll" || u === input.uid));
        let updates: Record<string, unknown> = {};
        for (const [u, r] of targets) updates = { ...updates, ...verifyUpdates(input.roomId, u, r.displayName, meta, r.via, true) };
        if (targets.length) await writeIfRoomActive(input.roomId, updates);
        await touchRoom(input.roomId);
        return { approved: targets.length };
      }

      case "declineJoin": {
        // U-20 engineering choice: host may decline a pending request; the user may request again later.
        await requireHost(input.roomId, uid);
        const r = (await db().ref(`rooms/${input.roomId}/joinRequests/${input.uid}`).get()).val() as JoinRequest | null;
        if (r?.status === "pending") await db().ref(`rooms/${input.roomId}/joinRequests/${input.uid}`).remove();
        return { ok: true };
      }

      case "leave": {
        // Verification, votes, eligibility and own SOS incidents are untouched (VOTE-03, SOS-10). Host leaving does not end the room.
        const part = (await db().ref(`rooms/${input.roomId}/participants/${uid}`).get()).val() as Participant | null;
        if (!part) fail("NOT_VERIFIED");
        await writeIfRoomActive(input.roomId, {
          [`rooms/${input.roomId}/participants/${uid}/status`]: "left",
          [`rooms/${input.roomId}/participants/${uid}/updatedAt`]: t,
          [`rooms/${input.roomId}/locations/${uid}`]: null,
          [`rooms/${input.roomId}/presence/${uid}`]: null,
          // I2-07: leaving drops out of live room audio; peers close their connections when this entry disappears.
          [`rooms/${input.roomId}/rtc/peers/${uid}`]: null,
          [`rooms/${input.roomId}/rtc/inbox/${uid}`]: null,
        });
        return { ok: true };
      }

      case "rejoin": {
        await requireVerifiedMember(input.roomId, uid);
        await reactivate(input.roomId, uid);
        await touchRoom(input.roomId);
        return { ok: true };
      }

      case "end": {
        await requireHost(input.roomId, uid);
        await endRoomData(input.roomId, "host");
        return { ok: true };
      }

      case "delete": {
        // R01: permanent purge by the room's stored host, even after the host left or the room expired
        // (so not requireHost, which also needs active participation and an unexpired room).
        const meta = (await db().ref(`rooms/${input.roomId}/meta`).get()).val() as RoomMeta | null;
        if (!meta) {
          // Already gone (repeat tap, or cleanup finished): only the caller's own stale summary row is removed.
          await db().ref(`userRooms/${uid}/${input.roomId}`).remove();
          return { ok: true };
        }
        if (meta.hostUid !== uid) fail("NOT_HOST");
        await endRoomData(input.roomId, "deleted");
        return { ok: true };
      }
    }
  } catch (e) { wrapUnexpected(e); }
});
