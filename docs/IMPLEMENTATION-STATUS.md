# Implementation status

**Phases A–E completed by the owner** (first UI round committed as `c8391ca` and merged remotely per the owner). The original Phase C line is history.

## Immersive map + smoothness fix (6 December 2026, frontend only) — local, NOT released

- **Cause (confirmed in source):** `MapShell` rendered `<FloatingNav docked />` as its own layout row under every map, so Solo, Co-Pilot and Convoy maps lost a dock-height strip at the bottom. It is now removed (the `docked` variant was deleted). The room's post-leave receipt also hides the nav (`plain(…, false)`), because its own Rejoin / Back to Home buttons are the exits. Ordinary pages and setup screens keep the floating nav.
- **Lag (confirmed in source, not measured):** `heading_changed` fires every frame of each 650 ms follow glide and of rotate gestures. Each event set React state and re-rendered `MapView` and every marker. The heading is now rounded to whole degrees, so React skips identical updates. Checked with no issue found: preview/overview `fitBounds` runs only on mode or route change (`path` is memoized), the follow glide cancels a stale rAF, sheet drag writes `style.transform` directly with no state per move, and the sheet keyframes animate transform only.
- **Not changed:** when the Co-Pilot passenger has no route (after arrival, or no destination yet), the screen is still an `AppShell` page with the nav. It shows no map.
- **Checks (Node v26.14.0 on this machine, not 22.23.5):** root `npm run typecheck` ✓, `npm run build` ✓, `vitest run src/features/navigation shared/copilot.test.ts` ✓ (3 files, 12 tests).
- **NOT RUN:** browser/device layout checks for Solo and Co-Pilot (no isolated signed-in Maps fixture was set up), before/after frame traces, two-phone Co-Pilot. Convoy runtime/business-flow/phone validation: NOT RUN (owner excluded it this round); the shared layout and integration were reviewed in source only.

## UI Improve 2 (6 December 2026) — implemented locally, NOT released

Branch: `ui-upgrade-2026-12-06` (local checkout; the remote PR was merged by the owner). Nothing was committed, pushed or deployed by Claude.

| Req | State | Source-level cause / notes |
| --- | --- | --- |
| I2-01 passenger guidance | Implemented | The passenger page rendered only the planned summary and had no access to driver progress (`driverFix` is deliberately unreadable). Added the driver-written `guide` node (Rules: driver write; driver and current passenger read) and reused the shared guidance code. |
| I2-02 spoken guidance | Implemented | `voiceGuidance.ts`: one owner per guidance banner, distance bands, cancelled on route change, preview and unmount. |
| I2-03 flat map | Implemented (code) + owner style option | Tilt fixed at 0 with tilt gestures off. Turning 3D buildings off at every zoom is a Map ID style setting. |
| I2-04 floating nav | Implemented; map part superseded 6 Dec | Single "Main" landmark on ordinary pages; chip for the active room. Map screens have no app navigation (see below). |
| I2-05 voting reliability | Implemented | **Cause:** `useLatestRound` subscribed before membership was active. The Rules denied it, RTDB cancelled the listener permanently, and the error was shown as "No vote yet" until reload (also after Leave → Rejoin). It now subscribes only while active and separates loading, error and none. The countdown shows "closing…" at 0 instead of live buttons. **Deadline:** `expiresAt = openedAt + durationSec × 1000` is unchanged and correct. The "≈100 s" report most likely matches either the 120 s tie window (Awaiting host) or a late Cloud Task with buttons still showing; this is not reproduced. |
| I2-06 all-voted closure | Implemented | Closed inside the backend `finalizeRound` transaction on start, cast and reconcile (`closedBy: "allVoted"`). |
| I2-07 live room audio | Implemented; **needs `VOICE_TURN` secret** | WebRTC mesh ≤ 6 peers, RTDB signalling (`rtc`), Cloudflare TURN. Clip backend kept for compatibility. |
| I2-08 Back | Implemented | `BackButton` (48 px) in host settings and sheets. |
| I2-09 invite copy | Implemented | **Cause:** the clipboard was written inside an effect after an awaited callable, so the user gesture was lost (Safari). The link is now prepared before the tap and copied inside the tap, with a `ClipboardItem` promise fallback; "Copied" only after success. |
| I2-10 location intent | Implemented | Stop control removed; app-wide owner `ActiveRoomProvider`. |
| I2-11 arrival | Implemented | Solo, Co-Pilot (`arrive` with `sid: null` → route cleared, `meta.arrived` keeps unfinished bypassed stops with their sids and the travel mode, monotonic versions; pre-release fix: those stops were previously dropped), Convoy personal view, personal and SOS routes. |
| I2-12 phone fit | Partial (source only) | 48 px map controls on phones, compact header, capped sheet height, nav padding. No visual device check. |
| I2-13 docs | Implemented | README, DECISIONS §8, setup 04, this file, CLAUDE.md, MANUAL-UI-TEST-GUIDE §17. |

**Checks this round (Node 22.23.5):**
- Run: backend `npm run typecheck` ✓ and `npm run build` ✓; `lib/` contains the new code.
- **NOT RUN** (owner instruction): website typecheck and build, all unit, shared, emulator and Rules tests, browser/E2E, and real-phone GPS, microphone, TURN, speech and push.
- Updated but not executed: `shared/rules.test.ts`, `src/features/navigation/voiceGuidance.test.ts`, and the vote test in `firebase/functions/test/commands.emulator.test.ts` (the old host-End test relied on waiting for the deadline).

## Navigation camera + guidance banner fix (5 December 2026, frontend only)

**Root causes (from code and the compiled CSS):**
1. **Empty dark banner (confirmed):** the banner text used `text-driver`. Because the theme defines both `--color-driver` and `--text-driver`, Tailwind compiles that class to `color: var(--color-driver)`, the banner's own background. "Waiting for GPS…" and every instruction line were invisible. This is also why the screenshots show distance but no instruction text.
2. **Fitted whole route + Recenter (code-level; not reproduced in a browser):**
   - The map decided "the user moved the map" from `zoom_changed`, guarded by a flag that any `idle` event cleared.
   - A route fit issued before the map is ready is applied later, after the first `idle`, so the app's own zoom was taken for a user zoom and switched the camera to free (Recenter).
   - The Co-Pilot follow mode handed over from Solo was a single-use value, so any remount of the Co-Pilot screen started in route preview. That preview fit can then hit the race above.
   - The follow glide was also not cancelled when the mode changed.

**Fixes:**
- Manual mode is entered only on real gestures: drag, wheel, double-click, pinch, or keyboard pan/zoom (`src/features/navigation/cameraGestures.ts`). The follow glide stops when follow ends or a newer fix arrives.
- Co-Pilot re-stashes its current camera mode so a remount keeps it. A session started from the Co-Pilot screen begins in preview.
- The banner text is readable, and "Waiting for your location to start guidance…" shows until the first fix.
- Shared by Solo, Co-Pilot and all Convoy navigation maps.
- Overview, Recenter, Stop, reroute and route versions are unchanged. Backend, Rules and provider calls are untouched.

**Checks (Node 22):** website typecheck ✓, build ✓, `npm run test:web` 25/25 ✓ (4 new gesture/ownership tests with a fake map). There is no DOM test library, so the React/Maps wiring was not exercised automatically. No browser/E2E run.
**Requires:** restart `npm run dev` only. Manual: `docs/MANUAL-UI-TEST-GUIDE.md` §16.
**Not changed (same CSS clash, outside this fix):** `Button` size `lg`/`driver` and the Walkie button also use `text-driver`, so they never got the intended 18 px size, and red outline `lg` buttons may show dark text.

## Create Room location + error normalization fix (5 December 2026, frontend only)

**Root cause (confirmed):** `toAppError()` had no branch for errors the app had already normalized. `getAccurateFix()` rejects with app errors (`inaccurateError(117)`, `GEO_TIMEOUT`, `GEO_UNSUPPORTED`), so `useCommand()` re-normalized them to `UNKNOWN` / "could not confirm whether it was saved", losing the measured accuracy and wrongly suggesting the request might have reached Firebase.
**Fixes:**
- App-built errors are registered in a `WeakSet` and pass through `toAppError` unchanged. Look-alike objects are not trusted, and native geolocation, Firebase, Auth, reason, config and network mappings are unchanged.
- `getAccurateFix` now judges each reading with the backend's own `validateFix` (valid, ≤ 30 s old, ≤ 50 m), so stale or invalid readings are never accepted. It settles once, always clears its watch and timer, can be cancelled, and reports real best accuracy as progress.
- Its errors now say what actually happened: denied (immediate), unavailable, no reading, coarse readings only (with the best ±N m), or stale only (`GEO_STALE`).
- New `useLocatedCommand` / `locatedRunner`: one operation at a time, nothing sent before a qualifying fix, Cancel, cancelled when the screen is left, and no late navigation.
- Convoy Create/Join/Nearby use it and show "Getting your location… best ±N m" and then the sending state. Location notices now depend on the selected tab: Create explains the host position; Join explains ±50 m accuracy and the 100 m distance.
- Recovery text separates site/OS permission, laptop Wi-Fi, and phone precise location.
- No limits changed (50 m, 30 s, 100 m, 20 s wait); the backend is untouched.
**Checks (Node 22.23.5):** website typecheck ✓, build ✓, new `npm run test:web` 21/21 ✓ (normalization, mocked-geolocation lifecycle, runner), `npm run test:shared` 43/43 ✓. Backend/Rules unchanged, so not rerun. No browser/E2E or real-device test.
**Requires:** restart `npm run dev` only (no Firebase deploy). Manual: `docs/MANUAL-UI-TEST-GUIDE.md` §15.

## Solo → Co-Pilot handoff + direct passenger edits (5 December 2026, owner-approved change X-08)

**Owner decision:** in Co-Pilot the current passenger changes the destination and adds/removes stops **directly — no driver approval**. This replaces CP-04 / UX-03 / "Driver approves every change" (`docs/DECISIONS.md` X-08). Convoy voting, host authority and SOS are unchanged. **Not deployed.**
- Backend `copilot`: `propose`/`decide` removed; new `edit` (driver or current passenger). It plans from the driver's `driverFix` (≤ 5 min old, else `DRIVER_LOCATION_UNAVAILABLE` and the route is kept) and publishes in one transaction that re-checks authority and the base version, so a removed passenger or a stale calculation cannot publish (`ROUTE_CHANGED`). `setRoute` takes `baseVersion`, so a driver reroute based on an older route cannot revert a passenger change. `create` is race-safe and reports `existing`.
- Rules: `copilotSessions/$id/driverFix` (driver writes own validated fix; nobody reads); the legacy `proposals` read was removed. Old pending proposals are never applied.
- Website: a **Co-Pilot** button on the Solo navigation screen hands over the remaining journey (destination, mode, stops still ahead). The backend re-plans it once from the driver's position, because client geometry is not trusted. Solo guidance stays visible until the backend accepts it; failure leaves Solo unchanged; a different existing session asks before replacing. The driver and passenger share one route editor. **End and continue in Solo** keeps the latest route and the remaining stops.
- Checks (Node 22.23.5): website typecheck ✓, build ✓ (15 routes), functions typecheck/build ✓, `npm test` 53/53 ✓ (new `shared/copilot.test.ts`), `npm run test:emulator` 34/34 ✓ (new `test/copilot.emulator.test.ts` with mocked Google provider, plus Co-Pilot Rules tests). Passed in 7 of 8 full runs; the one failing run was a load-time error in the unchanged `commands.emulator.test.ts` that did not reproduce in 6 further runs. No browser/E2E or real-device test.
- **Requires:** `firebase deploy --only database,functions` (from `firebase/`), then restart the website. An older running website still calls the removed `propose`/`decide`. Manual: `docs/MANUAL-UI-TEST-GUIDE.md` §14 (two phones, HTTPS origin).

## API performance pass (5 December 2026, incremental, after Phase C)

Details: `docs/API-PERFORMANCE.md`. Backend only, **not deployed**. The maintenance job now reads rooms, Co-Pilot sessions and rate limits in bounded, indexed pages (room cursor at `maintenanceState/roomCursor`, at most 1000 rooms or 150 s per run), with bounded concurrency. SOS push fan-out, the Walkie sweep, `requestJoin` reads and route place lookups run in parallel. The Walkie upload re-check no longer repeats the Auth token call. Two new RTDB indexes (`copilotSessions` `meta/updatedAt`, `rateLimits/$bucket` `start`); no access rule changed. No caches added.
Checks (Node 22.23.5): functions typecheck/build ✓, `npm test` 48/48 ✓, `npm run test:emulator` 19/19 ✓. Website not rebuilt (unchanged). Local emulator fixture: maintenance reads went from 903 to 322 `get()` calls and from 8.6 MB to 0.1 MB; production latency was not measured.
**Requires:** `firebase deploy --only database,functions` (from `firebase/`), which replaces the functions-only deploy below. Manual device tests are still pending and are not covered by this pass.

## Phase C (5 December 2026) — validation and fixes

**Cloud state recorded (done by the owner, not by Claude):** all 14 Functions deployed to `jalanterus-dev-66396`, region `asia-southeast1`, including `signin`. The password-check key is `AUTH_WEB_API_KEY` in functions config (`FIREBASE_*` names are reserved by Firebase). **The Phase C fixes below are not deployed yet** — see "Requires".

**Fixes (each with a regression test):**
- Reroute used all original stops → sent drivers back to stops already passed (Solo, Co-Pilot, convoy own route). Now only stops still ahead on the route being driven (`stopsAhead`); Co-Pilot's session route drops completed stops when the driver reroutes. Test: `shared/phasec.test.ts`.
- Weak/stale GPS used up the 3 automatic reroute attempts without sending a request. Attempts now count only when a request starts; limits live in pure `rerouteGate` (busy / capped / cooldown / needsFix / go). Test: `shared/phasec.test.ts`.
- Routes with > 250 steps (backend cap) placed turns kilometres too late (capped steps stretched over the whole route). `buildTrack` now scales by the full route distance. Test: `shared/phasec.test.ts` (fails on the old code).
- Vote start: a failure after claiming the room's vote slot left it claimed forever ("ROUND_BUSY" until the room ended). Slot is released on failure. Test: `test/commands.emulator.test.ts` (fails without the fix — checked).
- SOS push: one recipient's unexpected database error stopped notifications to everyone after them and left that recipient permanently "claimed". Now isolated per recipient; the claim is released so a create retry can reach them. *Code review only — no automated test (FCM not emulated).*
- Nearby discovery: serial reads (up to ~900 round trips). Now parallel cell reads, nearest-first, at most 40 rooms verified in parallel. Test: emulator.
- Username change: concurrent claims leaked reservations. Profile switch is now a transaction and the old name is released only if still owned. Test: emulator — it also caught a defect in the first version of this fix (a transaction aborting on its first, uncached run).
- Duplicate `createRoom` with the same requestId could create two rooms. The requestId is claimed atomically; a duplicate returns the same room (bounded 3 s wait if still being created; a crashed attempt is taken over). Test: emulator.

**Validation evidence (Node 22.23.5; emulators with Android Studio's bundled Java 21):**

| Check | Result |
| --- | --- |
| Website typecheck (`npx tsc --noEmit`) | pass |
| Website production build (`npm run build`) | pass (15 routes) |
| Shared domain tests (`npm run test:shared`) | 38/38 pass |
| Functions typecheck + build | pass |
| Functions tests (`npm test`: shared + sign-in logic) | 45/45 pass |
| Emulator tests (`npm run test:emulator`: Database Rules, Storage Rules, backend commands) | 13/13 pass (run 3×) — first time the Rules tests ran |
| No "All steps" / "Open in Google Maps" / Google Maps links in `src` | confirmed by search |

**Not run / not verified:** browser or E2E UI, real Google sign-in and Link Google, real username sign-in against the deployed backend, Cloud Tasks delivery, real FCM push, real phones/GPS/camera/microphone, Walkie Talkie upload/download through the deployed function, Spotify and App Check (deferred by owner). Automated success is not a substitute for the manual checklist (`docs/MANUAL-UI-TEST-GUIDE.md` §11–13).

**Requires:** `firebase deploy --only functions` (from `firebase/`) to ship the backend fixes above. Rules unchanged. Website: restart `npm run dev`.

## Fixp1 (5 December 2026) — navigation, authentication, loading, Co-Pilot stability

Owner-requested fix round (`JalanTerus_beforeCombineFixp1.md`). Checks run with **Node 22.23.5**: website typecheck ✓, production build ✓, shared tests ✓ (32), functions typecheck/build ✓, functions tests ✓ (39 incl. username sign-in logic). RTDB Rules tests not run (no Java for the emulator; Rules unchanged). No browser/E2E, emulator, real-account or real-device tests were run.

- Co-Pilot `route.stops` crash: RTDB omits empty arrays. Routes are now parsed at every read boundary (`shared/routeData.ts`, `useStoredRoute`, `core/routeStore.ts`): missing/null stops/steps → [], malformed → explicit invalid state. Also fixed the same latent backend crash in Co-Pilot approve/propose and convoy vote apply.
- Auth: per-operation pending state, bounded waits with honest late-result handling, popup blocked/closed/timeout outcomes, explicit redirect fallback; Link Google uses `linkWithPopup`/`linkWithRedirect` on the current user with conflict / recent-login handling; email-or-username sign-in via new `signin` callable (needs `AUTH_WEB_API_KEY` in functions `.env`); usernames with dots now storable (`usernames/{key}` encodes "." as ","); profile state tied to uid with retry; no forced reloads.
- Navigation: in-app map-first guidance (`GuidanceOverlay`, `useNavigation`, `ManeuverIcon`), Routes `maneuver` field added to the field mask; "All steps" list and all external Google Maps links removed; room-page navigation for convoy/personal/SOS routes.
- Location: room actions wait up to 20 s for a ≤50 m fix and report the real accuracy vs the 50 m requirement; limits unchanged.
- **Requires**: `firebase deploy --only functions` (new `signin` function, route parsing, manoeuvre field). Rules unchanged. Website restart (local) / rebuild (Vercel).
- **Unverified**: real Google sign-in and linking (console/key settings — see setup 02 "The requested action is invalid"), real username sign-in against the deployed backend, map camera/rotation on real devices, real GPS progress/off-route.

## Done in source (not executed)

- Shared domain: constants, types, reason codes, geo/polyline, business rules (proximity, entry channels, tally, route changes, SOS authority + nav target, Walkie permission, usernames) + `shared/rules.test.ts`.
- Firebase: `database.rules.json` (deny-by-default, active-member reads, validated own writes), `storage.rules` (deny all), `firebase.json`, functions config templates, `SECRETS.example.md`.
- Functions: callables `profile, rooms, routes, voting, copilot, sos, walkie, spotify`; HTTP `walkieMedia`; tasks `finalizeVoteTask, expireAwaitingHostTask, retryRouteTask`; scheduled `maintenance`; vote engine (finalize/awaiting-host/apply with lease + version check + retries); two-phase room end; Places/Routes adapters; FCM outbox; rate limits; Rules tests (`test/database.rules.test.ts`).
- Web: auth (Google, email/password, verification, reset, username onboarding, linking), Solo, Convoy create/join (code, nearby, link), room page (map, members, location sharing, presence, host controls, invite, initial route, convoy guidance, recovery routes, voting + voice commands, SOS, Walkie Talkie, push enable, music link, leave/rejoin, wake lock), Co-Pilot driver/passenger/QR scan, personal Spotify (PKCE + backend tokens), settings, service worker, error/not-found pages.
- Docs: README, CLAUDE.md, setup 01–04, decisions, source map, traceability (75 IDs), architecture/contracts/security, data & state, manual UI test guide, reference copies + adaptation register.

## Text review performed (no compiler)

- All 78 TS/TSX source files: every relative/alias import resolves to an existing file (scripted path check, not a type check).
- Manual review of secrets boundary (only `NEXT_PUBLIC_*` in browser; Routes key only via `defineSecret`), Rules vs. schema field names, duplicate authorities (none in Next.js), AI/host-music/call remnants (none), cleanup paths (geolocation watch, intervals, mic tracks, object URLs, listeners, wake lock, camera).
- Fixed during review: location record deleted on page open; Next page exporting non-page symbols; SOS hook side effects inside state updater; PlaceSearch hook ordering; BOM in rules JSON.

## Uncertainties needing phase C checks

1. ~~Typecheck~~ — done (pass). Original note: TypeScript strictness details (e.g. transaction callback typing, `@vis.gl/react-google-maps` and `google.maps` Places (New) type names, `@zxing/browser` callback types, Firebase v13 API surface) — run `npm run typecheck` (root) and `npm --prefix firebase/functions run typecheck`.
2. ~~Functions build~~ — done; deployed by the owner. Original note: Functions build layout: `rootDir ../..` emits `lib/firebase/functions/src/index.js` + `lib/shared/*` (package `main` points there) — verify `npm run build` output and a deploy dry run.
3. ~~RTDB Rules tests~~ — done in Phase C (`npm run test:emulator`).
4. ~~Shared tests~~ — done (pass). (`npm test` in `firebase/functions`, or `npm run test:shared` at root).
5. FCM Web push payload shape as received by `public/sw.js` (`payload.data`) — verify with one real push in the manual drill.
6. Cloud Tasks enqueue IAM on first deploy (see guide 02 §7).
7. Spotify Feb-2026 playlist item field names (`items[].item`) against a real account.

## Not implemented / gated (honest list)

- AI assistant: excluded by owner.
- Native-parity navigation (voice turn-by-turn, background, locked screen): browser limitation; in-app foreground map guidance instead (no external handoff).
- Host removal of a verified member (DR-01, undecided).
- Mock-location detection: impossible in browsers.
- Spotify in-browser playback (Web Playback SDK): not used; external handoff instead.
- PWA icons: only a 256 px PNG + SVG provided by the brand pack; generate 192/512 px PNGs from `brand/UI CONCEPT/assets/brand-icon.svg` if install prompts require them.
- Lockfiles: `package-lock.json` exists at the root and in `firebase/functions`; commit both before publishing.
- Spotify and App Check: deferred by the owner (not enabled, not validated; `ENFORCE_APP_CHECK=false`).

## Next steps for the owner

1. Deploy the Phase C backend fixes, the performance pass and the Co-Pilot change: `firebase deploy --only database,functions` (from `firebase/`). The new indexes and the `driverFix` rule ship with the database rules.
2. Restart the website (`npm run dev`, Node 22; any running copy is older and still uses the removed Co-Pilot approval calls) and run `docs/MANUAL-UI-TEST-GUIDE.md` §11–16 (laptop, then phones / two accounts on an HTTPS origin).
3. Say **`DONE TEST`** when the manual checks are complete (phase D).

---

## 6 Dec 2026 — post-launch UI + lifecycle round (local only, not deployed)

Scope: `Material JT Backup/Claude-Prompts/JalanTerus-UI-Upgrade-2026-12-06/PROMPT.md` (R01–R03, N01–N03, U01–U03, C01–C08, S01, P01–P03, D01, A01–A03) plus the Apple Design skill pass.

New contracts (backend + Rules change; **deploy database and functions before the website**):
- `rooms.createRoom` now **requires** `expiryDate` (ISO date = 00:00 MYT at its start). Old websites cannot create rooms after the backend deploy.
- `rooms.delete` (host-only purge, works after Leave/expiry; tombstones the create request).
- `voting.startVote` accepts only `mode: "timed"`; `endVote` works on any open round (host only). `INVALID_MODE` removed.
- `copilot.selectTarget`, `copilot.arrive`; `setRoute` accepts `stopIds` + `target`. Stops carry `sid`; legacy stops get `${placeId}#${i}`.
- Rules: live room collections are unreadable/unwritable once `meta/expiresAt` passes; meta and own participant stay readable.

Validation this round (Node v26.14.0 locally — the project pins 22.x; no Node 22 available on this machine):

| Check | Result |
| --- | --- |
| root `npm run typecheck` | PASS |
| root `npm run test:shared` | PASS (58) |
| root `npm run test:web` | PASS (42, incl. icon registry 17) |
| root `npm run build` | PASS |
| functions `typecheck` / `build` / `npm test` | PASS / PASS / PASS (68) |
| functions `npm run test:emulator` | **NOT RUN** — Java is not installed and the Firebase CLI crashes on Node 26 (`SlowBuffer`). New emulator tests (R01, R02, C05, N01–N03) are written but unexecuted. |
| Browser / phone UI checks | **NOT RUN** — see MANUAL-UI-TEST-GUIDE §17 |

### 6 Dec 2026 (later) — local emulator mode and browser-test failures

Owner browser test (local website → OLD deployed backend) showed GEO_TIMEOUT, leg selection INVALID_INPUT and End Voting UNKNOWN.

Diagnosis (old backend code read via `git show HEAD:…`, new backend reproduced on the emulators with the website's exact payloads):
- **Leg selection INVALID_INPUT** — the deployed `copilot` callable has no `selectTarget` action (schema rejects it). Against the new local backend: personalRoute (Solo legs), setRoute with stopIds/target, selectTarget to a stop and to the destination all PASS. No payload/schema defect in the new code.
- **End Voting UNKNOWN** — the deployed `endVote` refuses timed rounds with `INVALID_MODE`, a reason the new client no longer knows. Against the new local backend: rider proposes a 120 s timed vote, host votes, host ends early → `approved`, `closedBy: host`, tally 2/0/2, applied as route v2; `mode: "free"` refused. Both resolve once the backend is deployed.
- **GEO_TIMEOUT** — a device location failure (one-shot fix, high accuracy, 15 s), not a backend failure. Solo now titles it "Your location is not available — nothing was sent" instead of a routing/Co-Pilot failure. Accuracy limits unchanged.

Defects fixed: emulator database namespace (must be `demo-jalanterus`, matching the Functions emulator and its Rules); unknown backend reasons now show as `BACKEND_VERSION` with the server reason instead of a bare UNKNOWN.

Validation (Node v22.23.5, Java 21.0.9): web typecheck PASS · test:shared 58 PASS · test:web 43 PASS · build PASS · functions typecheck/build PASS · functions unit 70 PASS · test:emulator 48 PASS · live emulator repro script PASS (all steps) · `dev:emulators` served /login and /solo (HTTP 200). Browser click-through NOT RUN (owner).
