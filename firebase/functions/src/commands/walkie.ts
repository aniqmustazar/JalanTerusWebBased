// Room audio. I2-07: live tap-to-talk uses browser WebRTC; this backend only issues ICE (STUN/TURN) settings and host
// moderation. Audio never passes through Firebase. The older clip adapter below (walkieMedia + sweep) stays for
// backward compatibility with clients that still send clips; new UI no longer records clips.
import { randomBytes } from "node:crypto";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { onCall, onRequest } from "firebase-functions/v2/https";
import { z } from "zod";
import { WALKIE_CLIP_TTL_MS, WALKIE_MAX_BYTES, WALKIE_MIN_BYTES } from "../../../../shared/constants";
import { canSendWalkie } from "../../../../shared/rules";
import type { Participant, Profile, RoomMeta, VoiceState, WalkieClipMeta } from "../../../../shared/types";
import { ALLOWED_ORIGINS, callableOpts, db, EMULATOR, now, VOICE_TURN } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { requireActiveMember, requireHost, requireUser } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { mapLimit } from "../core/pool";
import { touchRoom, writeIfRoomActive } from "../core/room";
import { Id, parse } from "../core/schemas";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("admit"), roomId: Id }),
  z.object({ action: z.literal("setVoice"), roomId: Id, enabled: z.boolean().optional(), muteAll: z.boolean().optional() }),
  z.object({ action: z.literal("ice"), roomId: Id }),
]);

const STUN: RTCIceServerLike[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
interface RTCIceServerLike { urls: string[]; username?: string; credential?: string }

/**
 * Short-lived TURN credentials from Cloudflare Realtime TURN (secret VOICE_TURN = "<TURN key ID>:<TURN key secret>", or "none").
 * The TURN key secret is the per-TURN-key bearer token Cloudflare shows once at key creation — not an account API token.
 * The TURN key secret never leaves the backend and is never logged; browsers get only credentials that expire after `ttl` seconds.
 */
async function iceServers(uid: string): Promise<{ iceServers: RTCIceServerLike[]; relay: boolean }> {
  if (EMULATOR) return { iceServers: STUN, relay: false }; // local emulator: no provider request
  const raw = VOICE_TURN.value().trim();
  const cut = raw.indexOf(":"); // split at the FIRST colon only: the secret part is passed through unchanged
  const keyId = cut > 0 ? raw.slice(0, cut).trim() : "";
  const token = cut > 0 ? raw.slice(cut + 1).trim() : "";
  if (!keyId || !token || raw === "none") return { iceServers: STUN, relay: false };
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: 6 * 3600, customIdentifier: uid.slice(0, 32) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`turn ${res.status}`);
    const body = (await res.json()) as { iceServers?: RTCIceServerLike | RTCIceServerLike[] };
    const list = (Array.isArray(body.iceServers) ? body.iceServers : body.iceServers ? [body.iceServers] : [])
      // Browsers block port 53; Cloudflare documents filtering those URLs out.
      .map((x) => ({ ...x, urls: (Array.isArray(x.urls) ? x.urls : [x.urls]).filter((u) => !/:53(\?|$)/.test(u)) }))
      .filter((x) => x.urls.length);
    const relay = list.some((x) => x.urls.some((u) => u.startsWith("turn")));
    return { iceServers: relay ? list : STUN, relay };
  } catch (err) {
    logSafe("turn_credentials_failed", { message: err instanceof Error ? err.message : "unknown" });
    return { iceServers: STUN, relay: false }; // honest: the UI says mobile-data voice may fail without relay
  }
}

/** Admission check before capture (UX only â€” upload and delivery re-check authority). Host moderation. */
export const walkie = onCall({ ...callableOpts, secrets: [VOICE_TURN] }, async (req) => {
  try {
    const { uid } = await requireUser(req);
    const input = parse(Input, req.data);
    if (input.action === "ice") {
      await requireActiveMember(input.roomId, uid);
      await rateLimit("voiceIce", uid);
      return iceServers(uid);
    }
    if (input.action === "admit") {
      const { isHost } = await requireActiveMember(input.roomId, uid);
      const voice = (await db().ref(`rooms/${input.roomId}/voice`).get()).val() as VoiceState | null;
      const c = canSendWalkie(voice, isHost);
      if (!c.ok) fail(c.reason);
      return { allowed: true };
    }
    await requireHost(input.roomId, uid);
    const updates: Record<string, unknown> = { [`rooms/${input.roomId}/voice/updatedAt`]: now() };
    if (input.enabled !== undefined) updates[`rooms/${input.roomId}/voice/enabled`] = input.enabled;
    if (input.muteAll !== undefined) updates[`rooms/${input.roomId}/voice/muteAll`] = input.muteAll;
    await writeIfRoomActive(input.roomId, updates);
    await touchRoom(input.roomId);
    return { ok: true };
  } catch (e) { wrapUnexpected(e); }
});

// ---------- Media adapter (authenticated HTTP; no public or bearer download URLs) ----------

const MIME_ALLOW = ["audio/webm", "audio/ogg", "audio/mp4"] as const;
type Mime = (typeof MIME_ALLOW)[number];

/** Validates actual bytes, not the client-declared type alone. */
function sniff(buf: Buffer): Mime | null {
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return "audio/webm"; // EBML (WebM/Matroska)
  if (buf.length >= 4 && buf.toString("latin1", 0, 4) === "OggS") return "audio/ogg";
  if (buf.length >= 12 && buf.toString("latin1", 4, 8) === "ftyp") return "audio/mp4"; // ISO BMFF (Safari)
  return null;
}

class HttpFail extends Error { constructor(public status: number, public reason: string) { super(reason); } }

async function authorize(header: string | undefined, roomId: string) {
  const m = /^Bearer (.+)$/.exec(header ?? "");
  if (!m) throw new HttpFail(401, "AUTH_REQUIRED");
  let decoded: DecodedIdToken;
  try { decoded = await getAuth().verifyIdToken(m[1], true); } catch { throw new HttpFail(401, "AUTH_REQUIRED"); }
  if (decoded.firebase?.sign_in_provider === "password" && decoded.email_verified !== true) throw new HttpFail(403, "EMAIL_NOT_VERIFIED");
  return requireMembership(roomId, decoded.uid);
}

/** Fresh room + membership read (no cache): nonmember, Left member or ended room is refused. */
async function requireMembership(roomId: string, uid: string) {
  const [meta, part] = await Promise.all([
    db().ref(`rooms/${roomId}/meta`).get().then((s) => s.val() as RoomMeta | null),
    db().ref(`rooms/${roomId}/participants/${uid}`).get().then((s) => s.val() as Participant | null),
  ]);
  if (!meta || meta.status !== "active") throw new HttpFail(404, "ROOM_NOT_FOUND");
  if (!part || part.status !== "active") throw new HttpFail(403, "NOT_ACTIVE_MEMBER"); // nonmember / Left
  return { uid, meta, isHost: meta.hostUid === uid };
}

async function sendPermission(roomId: string, isHost: boolean) {
  const voice = (await db().ref(`rooms/${roomId}/voice`).get()).val() as VoiceState | null;
  const c = canSendWalkie(voice, isHost);
  if (!c.ok) throw new HttpFail(403, c.reason);
}

const objectPath = (roomId: string, clipId: string) => `walkie/${roomId}/${clipId}`;

export const walkieMedia = onRequest({ cors: false, memory: "256MiB", timeoutSeconds: 30, maxInstances: 10 }, async (req, res) => {
  const origin = req.get("origin") ?? "";
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, POST");
    res.set("Access-Control-Max-Age", "600");
  } else if (origin) {
    res.status(403).json({ reason: "ORIGIN_NOT_ALLOWED" });
    return;
  }
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  res.set("Cache-Control", "private, no-store");

  try {
    const roomId = String(req.query.roomId ?? "");
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(roomId)) throw new HttpFail(400, "INVALID_INPUT");
    const who = await authorize(req.get("authorization"), roomId);

    if (req.method === "POST") {
      await rateLimit("walkieUpload", who.uid).catch(() => { throw new HttpFail(429, "RATE_LIMITED"); });
      await sendPermission(roomId, who.isHost); // admission re-check
      const body: Buffer = req.rawBody ?? Buffer.alloc(0);
      if (body.length < WALKIE_MIN_BYTES || body.length > WALKIE_MAX_BYTES) throw new HttpFail(413, "CLIP_INVALID");
      const declared = (req.get("content-type") ?? "").split(";")[0].trim();
      const actual = sniff(body);
      if (!actual || (declared && !declared.startsWith(actual.split("/")[0]) )) throw new HttpFail(415, "CLIP_INVALID");

      const clipId = `${Date.now().toString(36)}${randomBytes(8).toString("hex")}`;
      const file = getStorage().bucket().file(objectPath(roomId, clipId));
      await file.save(body, { contentType: actual, resumable: false, metadata: { cacheControl: "private, no-store" } });

      // Finalization re-check: host may have muted/disabled during upload, or the room may have ended.
      // The token was verified with revocation check at the start of this request; re-read room, membership and voice state.
      try { await Promise.all([sendPermission(roomId, who.isHost), requireMembership(roomId, who.uid)]); }
      catch (e) { await file.delete({ ignoreNotFound: true }); throw e; }

      const profile = (await db().ref(`profiles/${who.uid}`).get()).val() as Profile | null;
      const t = now();
      const meta: WalkieClipMeta = { senderUid: who.uid, senderName: profile?.displayName ?? "Member", mimeType: actual, bytes: body.length, createdAt: t, expiresAt: t + WALKIE_CLIP_TTL_MS };
      const ok = await writeIfRoomActive(roomId, { [`rooms/${roomId}/walkie/${clipId}`]: meta });
      if (!ok) { await file.delete({ ignoreNotFound: true }); throw new HttpFail(404, "ROOM_NOT_FOUND"); }
      logSafe("walkie_clip", { roomId, bytes: body.length });
      res.status(201).json({ clipId, expiresAt: meta.expiresAt });
      return;
    }

    if (req.method === "GET") {
      await rateLimit("walkieDownload", who.uid).catch(() => { throw new HttpFail(429, "RATE_LIMITED"); });
      const clipId = String(req.query.clipId ?? "");
      if (!/^[a-z0-9]{10,40}$/.test(clipId)) throw new HttpFail(400, "INVALID_INPUT");
      const clip = (await db().ref(`rooms/${roomId}/walkie/${clipId}`).get()).val() as WalkieClipMeta | null;
      if (!clip) throw new HttpFail(404, "CLIP_EXPIRED");
      if (clip.expiresAt <= now()) throw new HttpFail(410, "CLIP_EXPIRED");
      const [buf] = await getStorage().bucket().file(objectPath(roomId, clipId)).download().catch(() => { throw new HttpFail(410, "CLIP_EXPIRED"); });
      res.set("Content-Type", clip.mimeType);
      res.status(200).send(buf);
      return;
    }
    throw new HttpFail(405, "INVALID_INPUT");
  } catch (e) {
    if (e instanceof HttpFail) { res.status(e.status).json({ reason: e.reason }); return; }
    logSafe("walkie_media_error", { message: e instanceof Error ? e.message : "unknown" });
    res.status(500).json({ reason: "INTERNAL" });
  }
});

/** Removes expired clips and their metadata (also orphans). Called by the scheduled sweep. */
export async function sweepWalkie(roomIds: string[]): Promise<void> {
  const t = now();
  await mapLimit(roomIds, 10, async (roomId) => {
    const snap = await db().ref(`rooms/${roomId}/walkie`).orderByChild("expiresAt").endAt(t).limitToFirst(200).get();
    const updates: Record<string, null> = {};
    const deletions: Promise<unknown>[] = [];
    snap.forEach((c) => {
      updates[`rooms/${roomId}/walkie/${c.key}`] = null;
      deletions.push(getStorage().bucket().file(objectPath(roomId, c.key!)).delete({ ignoreNotFound: true }));
    });
    await Promise.allSettled(deletions);
    if (Object.keys(updates).length) await db().ref().update(updates);
  });
  // Orphans: objects older than TTL+grace with no metadata, or from deleted rooms.
  const [files] = await getStorage().bucket().getFiles({ prefix: "walkie/", maxResults: 500 });
  await Promise.allSettled(files.map(async (f) => {
    const created = Date.parse(String(f.metadata.timeCreated ?? ""));
    if (Number.isFinite(created) && t - created > WALKIE_CLIP_TTL_MS + 10 * 60_000) await f.delete({ ignoreNotFound: true });
  }));
}
