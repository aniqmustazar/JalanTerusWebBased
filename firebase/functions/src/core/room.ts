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
  const before = await db().ref(`rooms/${roomId}/meta/status`).get();
  if (before.val() !== "active") return false;
  await db().ref().update(updates);
  const after = await db().ref(`rooms/${roomId}/meta/status`).get();
  if (after.val() !== "active") {
    await db().ref().update(Object.fromEntries(Object.keys(updates).map((k) => [k, null])));
    return false;
  }
  return true;
}
