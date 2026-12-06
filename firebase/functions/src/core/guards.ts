import type { CopilotMeta, Participant, Profile, RoomMeta } from "../../../../shared/types";
import { isExpired } from "../../../../shared/expiry";
import { db, now } from "./admin";
import { fail } from "./errors";

/** Identity comes only from the verified Firebase ID token — never from the payload. */
export function requireAuth(req: { auth?: { uid: string; token: Record<string, unknown> } }): { uid: string; token: Record<string, unknown> } {
  if (!req.auth?.uid) fail("AUTH_REQUIRED");
  return req.auth;
}

/** Password accounts must verify email before room / Co-Pilot / SOS / voice actions. Google accounts are verified by Google. */
export function requireVerifiedEmail(auth: { token: Record<string, unknown> }) {
  const provider = (auth.token.firebase as { sign_in_provider?: string } | undefined)?.sign_in_provider;
  if (provider === "password" && auth.token.email_verified !== true) fail("EMAIL_NOT_VERIFIED");
}

export async function requireProfile(uid: string): Promise<Profile> {
  const snap = await db().ref(`profiles/${uid}`).get();
  if (!snap.exists()) fail("PROFILE_REQUIRED");
  return snap.val() as Profile;
}

/** Full gate for room/Co-Pilot commands: signed in, verified email, has username profile. */
export async function requireUser(req: { auth?: { uid: string; token: Record<string, unknown> } }) {
  const auth = requireAuth(req);
  requireVerifiedEmail(auth);
  const profile = await requireProfile(auth.uid);
  return { uid: auth.uid, profile };
}

export async function getRoomMeta(roomId: string): Promise<RoomMeta> {
  const snap = await db().ref(`rooms/${roomId}/meta`).get();
  if (!snap.exists()) fail("ROOM_NOT_FOUND");
  const meta = snap.val() as RoomMeta;
  if (meta.status !== "active") fail("ROOM_ENDED");
  // R02: access ends at the stored deadline even if the cleanup worker has not run yet.
  if (isExpired(meta, now())) fail("ROOM_EXPIRED");
  return meta;
}

export async function requireActiveMember(roomId: string, uid: string) {
  const [meta, part] = await Promise.all([
    getRoomMeta(roomId),
    db().ref(`rooms/${roomId}/participants/${uid}`).get(),
  ]);
  const p = part.val() as Participant | null;
  if (!p || p.status !== "active") fail("NOT_ACTIVE_MEMBER");
  return { meta, participant: p, isHost: meta.hostUid === uid };
}

export async function requireVerifiedMember(roomId: string, uid: string) {
  const [meta, ver] = await Promise.all([getRoomMeta(roomId), db().ref(`rooms/${roomId}/verifiedMembers/${uid}`).get()]);
  if (!ver.exists()) fail("NOT_VERIFIED");
  return { meta, isHost: meta.hostUid === uid };
}

/** Hosts also use trusted commands; host authority additionally requires active participation. */
export async function requireHost(roomId: string, uid: string) {
  const r = await requireActiveMember(roomId, uid);
  if (!r.isHost) fail("NOT_HOST");
  return r;
}

export async function getCopilotMeta(sessionId: string): Promise<CopilotMeta> {
  const snap = await db().ref(`copilotSessions/${sessionId}/meta`).get();
  if (!snap.exists()) fail("SESSION_NOT_FOUND");
  return snap.val() as CopilotMeta;
}
