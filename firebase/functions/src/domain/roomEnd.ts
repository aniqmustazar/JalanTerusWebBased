import { getStorage } from "firebase-admin/storage";
import type { RoomMeta } from "../../../../shared/types";
import { db, now } from "../core/admin";
import { logSafe } from "../core/errors";

/**
 * Two-phase, idempotent room end (ROOM-08, ADR-08).
 * Phase 1: status = ended (clients observe the end). Phase 2: one atomic multi-path delete of the room
 * subtree, indexes and members' userRooms entries; then private bookkeeping and Walkie Talkie media.
 * A re-run completes a partial cleanup. Late workers use writeIfRoomActive / transactions on null and
 * therefore cannot recreate deleted data.
 */
export type EndReason = "host" | "inactivity" | "expired" | "deleted";

export async function endRoomData(roomId: string, reason: EndReason): Promise<void> {
  await db().ref(`rooms/${roomId}/meta`).transaction((m: RoomMeta | null) => {
    if (m === null) return null;
    if (m.status === "ended") return; // already ended: abort, keep going with cleanup
    return { ...m, status: "ended", endedAt: now(), activeRoundId: null };
  });

  const priv = (await db().ref(`roomPrivate/${roomId}`).get()).val() as { code?: string; inviteToken?: string; createdBy?: { uid: string; requestId: string } } | null;
  const verified = (await db().ref(`rooms/${roomId}/verifiedMembers`).get()).val() as Record<string, unknown> | null;

  const updates: Record<string, null> = {
    [`rooms/${roomId}`]: null,
    [`discoveryIndex/${roomId}`]: null,
  };
  if (priv?.code) updates[`roomCodes/${priv.code}`] = null;
  if (priv?.inviteToken) updates[`roomInvites/${priv.inviteToken}`] = null;
  for (const uid of Object.keys(verified ?? {})) updates[`userRooms/${uid}/${roomId}`] = null;
  const tomb: Record<string, unknown> = { ...updates };
  // Minimal tombstone: a late retry of the same create request must not make a new room (rooms created before R02 lack createdBy).
  if (priv?.createdBy) tomb[`createRequests/${priv.createdBy.uid}/${priv.createdBy.requestId}`] = `ended-${roomId}`;
  await db().ref().update(tomb);
  await db().ref(`roomPrivate/${roomId}`).remove();

  try {
    await getStorage().bucket().deleteFiles({ prefix: `walkie/${roomId}/` });
  } catch (err) {
    // The 10-minute walkie sweep removes leftovers; recorded for monitoring without sensitive data.
    logSafe("room_media_cleanup_failed", { roomId, message: err instanceof Error ? err.message : "unknown" });
  }
  logSafe("room_ended", { roomId, reason });
}
