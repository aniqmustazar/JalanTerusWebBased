# API / database performance pass (5 December 2026)

Incremental pass after Phase C. Backend only (`firebase/functions`, `firebase/database.rules.json`). No website code, UI, providers, caches or services were added. Not deployed.

## Bottlenecks found

| Area | Problem |
| --- | --- |
| `maintenance` → rooms | Downloaded the whole `discoveryIndex` every 5 min, then checked rooms **one at a time**. For every active room it also downloaded all member `locations` and `presence`. There was no cap on total work and no saved progress, so with enough rooms a run could hit the 300 s timeout and the rooms after that point would never be reached. |
| `maintenance` → Co-Pilot | `orderByKey().limitToFirst(500)` downloaded the first 500 sessions **including full route geometry**, even live ones. Sessions after key #500 were never looked at, so they were never cleaned up. Deletes ran one at a time. The driver-pointer check was a separate read-then-remove, which could race with the driver creating a new session. |
| `maintenance` → rate limits | Downloaded the entire `rateLimits` tree (every user × every bucket) to delete old windows. |
| Walkie sweep | Rooms were processed one at a time. |
| SOS push fan-out | Recipients were notified one at a time, so the last member waited behind all the others. |
| `walkieMedia` POST | The final re-check repeated `verifyIdToken(…, checkRevoked)` (a call to the Auth backend) on every clip, and ran the voice and membership re-checks one after the other. |
| `requestJoin` | Three independent reads ran one after another. |
| `setInitialRoute`, Co-Pilot `setRoute` | The destination was resolved first, and only then the stops. Co-Pilot `setRoute` also downloaded the whole stored route just to read its `version`. |
| Provider calls | A timeout or network failure left no log line at all. |

## Changes

- **`core/pool.ts` `mapLimit`**: bounded concurrency. Every item runs; the first error is rethrown after all items finish.
- **`jobs/scheduled.ts`** split into `sweepRooms`, `sweepCopilot` and `sweepRateLimits`, plus one `maintenance_done` summary log.
  - **Rooms (cursor):** `discoveryIndex` `orderByKey().startAfter(cursor).limitToFirst(100)`, 10 rooms at a time, at most 1000 rooms or 150 s per run. The cursor is saved to `maintenanceState/roomCursor` (a backend-only path) after each page; reaching the end deletes it, so the next run starts from the beginning.
    - Rooms added after the cursor are handled in the same pass; rooms added before it are handled in the next pass. Deleted rooms simply stop appearing.
    - Overlapping runs and retries only repeat work, never skip it: the cursor is only ever set to a key that has been handed out, and ending a room is idempotent.
    - A room whose `lastActivityAt` is under 24 h old cannot be inactive, so its `locations`/`presence` are no longer read. Expiry rules are unchanged.
  - **Co-Pilot:** an indexed query on `meta/updatedAt` with `endAt(now − 1 h)` downloads only sessions old enough to be cleaned (sessions without meta sort first and are removed). Pages of 200, at most 5 per run, with a `(updatedAt, key)` cursor that skips sessions that are idle but still live.
    - The driver pointer is now cleared by a transaction, and only if it still names the deleted session.
    - Worst case: an ended session queued behind more than 1000 idle-but-live sessions is removed once those reach 24 h. It is never left forever.
  - **Rate limits:** per bucket, an indexed `orderByChild("start").endAt(now − 1 h).limitToFirst(500)`, repeated until fewer than 500 come back (at most 10 pages per bucket). Deleted rows drop out of the range, so no cursor is needed.
- **Rules:** added `.indexOn` only for the two new queries: `copilotSessions` → `meta/updatedAt`, and `rateLimits/$bucket` → `start`. No read or write rule changed.
- **Walkie sweep:** rooms in parallel, at most 10 at a time. The per-room query was already indexed and bounded.
- **SOS fan-out:** recipients in parallel, at most 10 at a time. Isolation per recipient and the outbox claim/release are unchanged. `sos_notified` now includes `durationMs`.
- **Walkie upload final check:** fresh room, membership and voice reads, in parallel. The token was already verified with the revocation check at the start of the same request, so the second Auth call was dropped. Nothing is cached.
- **`requestJoin`:** the verified-member, join-request and host-location reads run in parallel.
- **Route commands:** destination and stops are resolved in one parallel step. Co-Pilot `setRoute` reads only `route/version`. The route is still compare-checked in its transaction.
- **Provider calls:** `provider_call_failed` logs `{provider, timeout, durationMs}`. It never logs the URL, the place ID or the key.

## Left unchanged (already adequate)

- **Client subscriptions** (`useRtdbValue`) are already scoped to single paths. The latest round uses an indexed limited query and walkie clips are already queried. No growing list in the UI needs pagination.
- **`findNearby`** was already bounded in Phase C (parallel geohash cells, `limitToFirst(50)` per cell, at most 40 rooms checked).
- **Static caching:** the service worker caches only `/_next/static`, `/brand` and `/icons` from the same origin. It never caches API responses, room data or audio. `sw.js` is `no-store`, and private pages are `private, no-store`. `walkieMedia` sends `private, no-store`.
- **No application-data cache was added.** Every hot read is an authority check (membership, host, round or SOS state) or live state. Those must stay fresh, and an instance-local cache would not be shared across instances anyway. Google Places/Routes caching was not changed, so the provider caching policy was not re-checked.
- **Connection reuse:** the admin SDK is initialized once per instance (`core/admin.ts`, and `getDatabase()` is a singleton). Node 22 `fetch` (undici) already keeps connections alive. No custom pool or dispatcher was added.
- **Compression:** the Next.js `compress` default and Vercel's edge compression are untouched. Firebase callable/`onRequest` responses were not altered or manually gzipped. Whether Cloud Run/GFE compresses callable responses was **not verified** (see the checklist below).
- **Response payloads / field masks:** the Routes field mask already contains only what navigation uses (duration, distance, polyline, step distance/start/end/instruction/maneuver). Places uses `id,displayName,location`. Nothing was trimmed.
- **Orphan Walkie objects:** `getFiles({ maxResults: 500 })` is bounded. Live clips expire within about 15 minutes, so the head of the list keeps moving. Not changed.

## Validation (Node 22.23.5, local emulators, demo project)

| Check | Result |
| --- | --- |
| Functions typecheck + build | pass |
| `npm test` (shared + sign-in + new `pool.test.ts`) | 48/48 pass |
| `npm run test:emulator` (Rules, Storage Rules, commands, new `maintenance.emulator.test.ts`) | 19/19 pass, run 3× before the `requestJoin` test was added and 1× after it |
| New tests | Room cursor: pages, cap, save/resume, completion clears the cursor, room added before/after the cursor, nothing repeated within a pass, inactive room ended, old `lastActivityAt` but fresh location kept. Three overlapping runs end every inactive room with no failures. Co-Pilot: pages with tied `updatedAt`, skips idle-live sessions, never downloads sessions newer than the cutoff, keeps a driver's newer pointer. Rate limits: across pages and buckets, current windows kept. `mapLimit`: concurrency cap, order, error after all items finish. `requestJoin`: too far / verified / already verified / pending. |
| Defect caught by the new tests | The driver-pointer transaction first returned `undefined` on the uncached `null` and aborted. Fixed. |
| Website | Not rebuilt: no website or shared code changed. The Phase C pass result stands. |

**Not tested automatically:** the SOS parallel fan-out (FCM is not emulated; covered by the `mapLimit` tests and code review), and the Walkie upload re-check (needs real Storage plus a token; code review only).

## Before / after (local emulator, deterministic counts)

Fixture: 300 active rooms (5 members each), 300 live Co-Pilot sessions with a 200-step route, 3000 current and 500 stale rate-limit windows. Same outcome in both versions (no room ended, all 500 stale windows removed). 3 runs each.

| Metric | Before | After |
| --- | --- | --- |
| `get()` calls | 903 | 322 |
| Bytes downloaded (JSON size of the results) | 8,573,099 | 101,766 |
| Local wall time (ms) | 1946 / 1321 / 1242 | 118 / 98 / 89 |

The emulator has almost no network round-trip time. Production latency depends on the round-trip time from Functions to RTDB and was **not measured**, so no production speed-up is claimed. The read and byte reductions are deterministic for this fixture shape. Other request-path changes remove one Auth call (Walkie upload) and one to three serial round trips (join, route set, SOS per extra recipient). These are expected benefits, not measured in production.

## Deployment required (owner)

From `firebase/`: `firebase deploy --only database,functions`. Rules must deploy with or before the functions: without the new indexes, the new queries still work but RTDB downloads the whole node and logs an index warning.

## Production verification checklist (after deploy)

1. Functions logs: `maintenance_done` appears every 5 minutes with `roomPassComplete: true` (while there are under 1000 rooms) and no `Using an unspecified index` warnings.
2. `maintenance_done.durationMs` stays far below 300 000.
3. Firebase console → Realtime Database → Usage: download volume drops after deploy.
4. An ended Co-Pilot session disappears after about 1 hour; `rateLimits` entries older than 1 hour disappear.
5. Compression check (not done): `curl -s -D - -o /dev/null -H "Accept-Encoding: gzip" -H "Content-Type: application/json" -d '{"data":{}}' https://<region>-<project>.cloudfunctions.net/routes`. Look for `content-encoding`. The body will be an auth error, which only shows whether the platform compresses. Website: the same header check against the Vercel URL.
6. A real SOS drill and a real Walkie clip (already in `MANUAL-UI-TEST-GUIDE.md`) still behave the same.
