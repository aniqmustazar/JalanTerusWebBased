import { RATE_LIMITS, type RateBucket } from "../../../../shared/constants";
import { db, now } from "./admin";
import { fail } from "./errors";

/** Fixed-window per-user counter in RTDB (backend-only path). Throws RATE_LIMITED when exceeded. */
export async function rateLimit(bucket: RateBucket, uid: string): Promise<void> {
  const [max, windowMs] = RATE_LIMITS[bucket];
  const t = now();
  let allowed = false;
  await db().ref(`rateLimits/${bucket}/${uid}`).transaction((cur: { start: number; count: number } | null) => {
    if (!cur || t - cur.start >= windowMs) { allowed = true; return { start: t, count: 1 }; }
    if (cur.count >= max) { allowed = false; return; } // abort: keep current value
    allowed = true;
    return { start: cur.start, count: cur.count + 1 };
  });
  if (!allowed) fail("RATE_LIMITED", { retryAfterMs: windowMs });
}
