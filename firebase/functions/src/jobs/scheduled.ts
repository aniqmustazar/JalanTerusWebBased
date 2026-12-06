// Scheduled maintenance: deadline backstop, room expiry (R02) and 24-hour inactivity end, media expiry, Co-Pilot and bookkeeping cleanup.
// Every sweep reads bounded, indexed pages and every per-record step is idempotent, so retries and overlapping runs are safe.
import { onSchedule } from "firebase-functions/v2/scheduler";
import { COPILOT_ENDED_RETENTION_MS, COPILOT_INACTIVE_MS, RATE_LIMITS, ROOM_INACTIVITY_MS } from "../../../../shared/constants";
import type { CopilotMeta, MemberLocation, Presence, RoomMeta } from "../../../../shared/types";
import { isExpired } from "../../../../shared/expiry";
import { db, now, ROUTES_KEY } from "../core/admin";
import { logSafe } from "../core/errors";
import { mapLimit } from "../core/pool";
import { sweepWalkie } from "../commands/walkie";
import { endRoomData } from "../domain/roomEnd";
import { reconcileRound } from "../domain/voteEngine";

export const LIMITS = {
  roomBatch: 100, roomMaxPerRun: 1000, roomBudgetMs: 150_000, concurrency: 10,
  copilotPage: 200, copilotMaxPages: 5,
  ratePage: 500, rateMaxPages: 10,
};
/** Last discoveryIndex key fully handed out to a batch; the next run continues after it. */
const ROOM_CURSOR = "maintenanceState/roomCursor";
const RATE_WINDOW_KEEP_MS = 3600_000;

const msg = (err: unknown) => (err instanceof Error ? err.message : "unknown");

/** One room: end it if it is gone/ended (finishes partial cleanup) or inactive; otherwise reconcile its vote round. */
async function checkRoom(roomId: string, t: number): Promise<"ended" | "live"> {
  const meta = (await db().ref(`rooms/${roomId}/meta`).get()).val() as RoomMeta | null;
  if (!meta || meta.status !== "active") { await endRoomData(roomId, "inactivity"); return "ended"; }
  // R02 backstop: access already ended at the deadline (guards + Rules); this physically deletes it.
  if (isExpired(meta, t)) { await endRoomData(roomId, "expired"); return "ended"; }
  // U-03: inactivity = latest of lastActivityAt, newest location ts, newest presence change.
  // latest >= lastActivityAt, so member reads are only needed once lastActivityAt alone is 24 h old.
  let latest = meta.lastActivityAt ?? meta.createdAt;
  if (t - latest >= ROOM_INACTIVITY_MS) {
    const [locs, pres] = await Promise.all([db().ref(`rooms/${roomId}/locations`).get(), db().ref(`rooms/${roomId}/presence`).get()]);
    for (const l of Object.values((locs.val() ?? {}) as Record<string, MemberLocation>)) latest = Math.max(latest, l.ts ?? 0);
    for (const p of Object.values((pres.val() ?? {}) as Record<string, Presence>)) latest = Math.max(latest, p.lastChanged ?? 0);
    if (t - latest >= ROOM_INACTIVITY_MS) { await endRoomData(roomId, "inactivity"); return "ended"; }
  }
  if (meta.activeRoundId) await reconcileRound(roomId, meta.activeRoundId);
  return "live";
}

/**
 * Active rooms are enumerated through discoveryIndex keys (one per active room) in key order, in pages of
 * roomBatch, at most roomMaxPerRun per run. The cursor is saved after each page, so a timeout or the cap resumes
 * there next run; reaching the end clears it (next run starts over). Rooms added later sort after the cursor
 * or are picked up on the next pass; deleted ones simply stop appearing.
 */
export async function sweepRooms(t: number) {
  const started = Date.now();
  let cursor = (await db().ref(ROOM_CURSOR).get()).val() as string | null;
  const live: string[] = [];
  const s = { checked: 0, ended: 0, failed: 0, batches: 0, completedPass: false };
  while (s.checked < LIMITS.roomMaxPerRun && Date.now() - started < LIMITS.roomBudgetMs) {
    const size = Math.min(LIMITS.roomBatch, LIMITS.roomMaxPerRun - s.checked);
    const base = db().ref("discoveryIndex").orderByKey();
    const snap = await (cursor ? base.startAfter(cursor) : base).limitToFirst(size).get();
    const ids: string[] = [];
    snap.forEach((c) => { ids.push(c.key!); });
    s.batches++;
    await mapLimit(ids, LIMITS.concurrency, async (roomId) => {
      try {
        if ((await checkRoom(roomId, t)) === "ended") s.ended++; else live.push(roomId);
      } catch (err) {
        s.failed++; // retried on the next pass; one room never blocks the others
        logSafe("maintenance_room_failed", { roomId, message: msg(err) });
      }
    });
    s.checked += ids.length;
    if (ids.length < size) { s.completedPass = true; break; }
    cursor = ids[ids.length - 1];
    await db().ref(ROOM_CURSOR).set(cursor);
  }
  if (s.completedPass) await db().ref(ROOM_CURSOR).remove();
  return { ...s, live };
}

/**
 * Deletes ended sessions after retention and abandoned ones after 24 h. Only sessions whose meta.updatedAt is old
 * enough for either rule are fetched (indexed, oldest first; sessions without meta sort first and are removed).
 * Live-but-idle sessions in that range are skipped with a (value, key) cursor; they become deletable at 24 h.
 */
export async function sweepCopilot(t: number) {
  const cutoff = t - Math.min(COPILOT_ENDED_RETENTION_MS, COPILOT_INACTIVE_MS);
  let after: { v: number | null; k: string } | null = null;
  const s = { scanned: 0, deleted: 0, pages: 0 };
  while (s.pages < LIMITS.copilotMaxPages) {
    const base = db().ref("copilotSessions").orderByChild("meta/updatedAt");
    const snap = await (after ? base.startAfter(after.v, after.k) : base).endAt(cutoff).limitToFirst(LIMITS.copilotPage).get();
    s.pages++;
    const page: Array<{ sid: string; m: CopilotMeta | undefined }> = [];
    snap.forEach((c) => { page.push({ sid: c.key!, m: (c.val() as { meta?: CopilotMeta }).meta }); });
    await mapLimit(page, LIMITS.concurrency, async ({ sid, m }) => {
      if (m && !((m.status === "ended" && t - m.updatedAt > COPILOT_ENDED_RETENTION_MS) || t - m.updatedAt > COPILOT_INACTIVE_MS)) return;
      await db().ref(`copilotSessions/${sid}`).remove();
      // Only clear the driver pointer if it still names this session (the driver may have created a new one).
      // (null must not abort: the first transaction run sees an uncached null, and writing null retries with the real value.)
      if (m) await db().ref(`copilotByDriver/${m.driverUid}`).transaction((cur: string | null) => (cur === sid || cur === null ? null : undefined));
      s.deleted++;
    });
    s.scanned += page.length;
    if (page.length < LIMITS.copilotPage) break;
    const last = page[page.length - 1];
    after = { v: last.m?.updatedAt ?? null, k: last.sid };
  }
  return s;
}

/** Removes rate-limit windows older than one hour, per bucket, through an indexed range query. Deleted rows leave the range, so re-querying continues. */
export async function sweepRateLimits(t: number) {
  const s = { deleted: 0 };
  await mapLimit(Object.keys(RATE_LIMITS), 5, async (bucket) => {
    for (let page = 0; page < LIMITS.rateMaxPages; page++) {
      const snap = await db().ref(`rateLimits/${bucket}`).orderByChild("start").endAt(t - RATE_WINDOW_KEEP_MS).limitToFirst(LIMITS.ratePage).get();
      const stale: Record<string, null> = {};
      snap.forEach((c) => { stale[`rateLimits/${bucket}/${c.key}`] = null; });
      const n = Object.keys(stale).length;
      if (n) await db().ref().update(stale);
      s.deleted += n;
      if (n < LIMITS.ratePage) break;
    }
  });
  return s;
}

/** Every 5 minutes. */
export const maintenance = onSchedule({ schedule: "every 5 minutes", timeZone: "Asia/Kuala_Lumpur", secrets: [ROUTES_KEY], timeoutSeconds: 300 }, async () => {
  const t = now();
  const rooms = await sweepRooms(t);
  await sweepWalkie(rooms.live).catch((err) => logSafe("walkie_sweep_failed", { message: msg(err) }));
  const cp = await sweepCopilot(t).catch((err) => { logSafe("copilot_sweep_failed", { message: msg(err) }); return null; });
  const rl = await sweepRateLimits(t).catch((err) => { logSafe("ratelimit_sweep_failed", { message: msg(err) }); return null; });
  logSafe("maintenance_done", {
    durationMs: now() - t, roomsChecked: rooms.checked, roomsEnded: rooms.ended, roomsFailed: rooms.failed,
    roomBatches: rooms.batches, roomPassComplete: rooms.completedPass,
    copilotScanned: cp?.scanned, copilotDeleted: cp?.deleted, rateLimitsDeleted: rl?.deleted,
  });
});
