import { isExpired } from "../../../../shared/expiry";
import { db, now } from "./admin";

/** Updates lastActivityAt for room inactivity tracking (ROOM-08). Best effort. */
export async function touchRoom(roomId: string): Promise<void> {
  await db().ref(`rooms/${roomId}/meta`).transaction((m: { status?: string; lastActivityAt?: number } | null) => {
    if (m === null) return null;
    if (m.status !== "active") return; // abort
    return { ...m, lastActivityAt: now() };
  });
}

/**
 * Writes `updates` (multi-path, relative to root) only for an active room, then re-checks.
 * If the room ended meanwhile, the written paths are removed so late workers cannot resurrect data.
 */
export async function writeIfRoomActive(roomId: string, updates: Record<string, unknown>): Promise<boolean> {
  // Active = status active and not past its expiry deadline (R02), so a late worker cannot write into an expired room.
  const usable = async () => {
    const [status, expiresAt] = await Promise.all([db().ref(`rooms/${roomId}/meta/status`).get(), db().ref(`rooms/${roomId}/meta/expiresAt`).get()]);
    return status.val() === "active" && !isExpired({ expiresAt: expiresAt.val() as number | null }, now());
  };
  if (!(await usable())) return false;
  await db().ref().update(updates);
  if (!(await usable())) {
    await db().ref().update(Object.fromEntries(Object.keys(updates).map((k) => [k, null])));
    return false;
  }
  return true;
}
