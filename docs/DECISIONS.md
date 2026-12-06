# Decisions and adaptations

Authority order used: owner's latest instructions (master prompt) → PRD v1.1 → StackWebApps.md + web system design → revised branches (SOS, Walkie) → other branch code → concept images.

## 1. Explicit owner changes (implemented over older documents)

| ID | Change | Where in code | Replaces |
| --- | --- | --- | --- |
| X-01 | **AI assistant excluded** (AI-01..09). No assistant pages/tabs, ILMU calls, AI speech, AI keys, AI jobs or storage. AI-specific parts of other flows removed (AI voice exception, AI proposal source, AI audio mute). | absent by design; `firebase/functions/src/index.ts` comment | PRD §6.6, AI parts of VOTE/VOICE/UX |
| X-02 | ~~Superseded 6 Dec 2026 by I2-07 (live tap-to-talk, §8)~~ **Walkie Talkie included, release-to-send**: hold to record · release to send. No live call/meeting/streaming. Join with sending muted. | `src/features/walkie-talkie/*`, `firebase/functions/src/commands/walkie.ts` | VOICE-01 "group call without push-to-talk"; LiveKit |
| X-03 | **Privacy exception for Walkie audio**: the PRD said "no voice recording". Release-to-send must capture temporary audio. Allowed only: capture while held + short-lived private delivery (default TTL 5 min). No archive, no history, no replay library, no public URLs. | `WALKIE_CLIP_TTL_MS`, `sweepWalkie`, `storage.rules` deny-all | PRD §9 retention line |
| X-04 | **Spotify is personal**: each person connects their own account; host has no music authority; no shared/synced playback, no sample tracks, no audio relay. | `src/app/music/*`, `commands/spotify.ts` | MUSIC-01/02/04/06 host model |
| X-05 | **Auth: Google + email/password + username** (ROOM-11 adapted). Email verification required for password accounts before room/Co-Pilot/SOS/voice commands; password reset; username onboarding for Google users; no second password forced. | `src/app/login`, `onboarding`, `commands/profile.ts`, `core/guards.ts` | ROOM-11 Google-only |
| X-06 | **SOS revised flow** (Khai branch): 5-second confirmation window, expiry/cancel sends nothing ("SOS cancelled — no alert sent."), incident created without category, optional details after activation (Accident, Flat Tire, Need Help, Car / Motorcycle Problem), idempotent client incident id, reconciliation of uncertain responses. | `features/sos/*`, `commands/sos.ts` | SOS-01 "type at activation" |
| X-07 | **Web platform** (Next.js on Vercel + Firebase backend) instead of Android. | whole repo | PRD platform baseline |
| X-08 | **Co-Pilot: no per-change driver approval** (owner, 5 Dec 2026). The passenger currently in the single slot (and the driver) change the destination and add/remove stops **directly**. Every change goes through the backend `copilot.edit`: verified identity; driver or current passenger of a live session; rate limit; places resolved server-side; route planned from the **driver's** latest fix (`driverFix`, written only by the driver's device, ≤ 5 min old, same rule as convoy route origins), else `DRIVER_LOCATION_UNAVAILABLE` and the route is kept. Authority and the base route version are re-checked in one transaction before publishing, so a passenger removed during calculation, or an older calculation, cannot publish (`ROUTE_CHANGED`). Solo can hand its current journey (destination, mode, stops still ahead) to a Co-Pilot session from the navigation screen; ending Co-Pilot can continue in Solo with the latest route. Old pending proposals are never applied (the propose/decide actions no longer exist). Convoy voting, host authority and SOS are unchanged. | `commands/copilot.ts`, `shared/copilotHandoff.ts`, `features/copilot/*`, `app/copilot/*`, `app/solo/page.tsx`, `database.rules.json` (`driverFix`) | CP-04 "co-pilot proposes; driver Approve applies", UX-03, "Driver approves every change" |

## 2. Web limitations (declared, not faked)

- **Background location**: browsers deliver positions only to visible pages; the app pauses and shows "Paused — page hidden" and last-updated ages. No background tracking claim.
- **Mock location**: browsers expose no trusted mock flag. Freshness (≤30 s), accuracy (≤50 m) and distance (≤100 m) are enforced; spoofing cannot be detected (AT-31 mock step is a declared gap).
- **Fix freshness trust**: entrant `ageMs` is self-reported by the browser; host freshness = server time since stored + host-reported GPS age. Documented in `shared/rules.ts`.
- **Navigation** (revised in Fixp1): no Android Navigation SDK and no external Google Maps/Waze handoff. In-app, map-first foreground guidance: route progress measured along the real Routes polyline; structured Google `maneuver` types drive the arrow icon (generic arrow for unknown/older routes); distance to next manoeuvre; remaining distance; remaining time *estimated from the planned duration* (labelled, not live traffic); follow / overview / free-exploration camera (heading-up + tilt on vector maps, north-up fallback); off-route confirmed over consecutive fixes; controlled rerouting (fresh ≤50 m fix, one request at a time, cooldowns, max 3 automatic attempts, last valid route kept). Following the shared convoy route never auto-switches to a personal route. No voice turn-by-turn, background or locked-screen guidance. Parity gap recorded against NAV-01/03.
- **Username sign-in** (Fixp1): `signin` callable resolves usernames privately, lets Firebase Auth verify the password (Identity Toolkit `signInWithPassword`), and only then returns the email so the browser performs a normal email/password sign-in (keeps provider claims, verification, disabled-account and MFA behaviour). Generic failure, per-username + per-IP rate limits, fixed minimum response time. No custom tokens, no public username→email index.
- **Stored routes** (Fixp1): RTDB drops empty arrays, so routes are parsed at every read boundary (`shared/routeData.ts`): missing/null `stops`/`steps` → [], malformed data → explicit invalid state (never repaired).
- **Push**: FCM Web is best effort; iPhone needs Home Screen install (iOS 16.4+); denied/unsupported shows a clear status; in-app SOS always works while open.
- **Autoplay**: incoming Walkie clips need a deliberate "Tap to enable audio"; blocked playback is shown and the clip stays queued; "played on this device" is not proof it was heard.
- **Speech commands**: Web Speech API availability varies (Chrome/Edge yes; Firefox no). Unsupported browsers show a clear message; buttons cover everything. Chrome may process audio in a cloud speech service — disclosed in UI.
- **Wake Lock**: optional "Keep screen on" where supported; does not enable background tracking.

## 3. Engineering defaults (configurable; `shared/constants.ts`)

| Default | Value | Why |
| --- | --- | --- |
| Location write interval | 4 s (+ periodic fresh fix every 8 s) | LOC-02 3–5 s target; keeps host fix fresh for joins |
| Stale marker | 15 s | branch default |
| SOS live-position freshness | **60 s** | production default; branch 2 min was demo-only (U-10) |
| Walkie clip | max 30 s, max 400 KB, min 512 B, 32 kbps target, TTL 5 min | bounded, short-lived |
| Route origin max age | 5 min | host latest valid location for NAV-05 |
| Route-apply auto retries | 3 (30 s × attempt backoff) + host manual retry | VOTE-13 |
| Apply lease | 60 s | prevents parallel apply |
| Max stops | 8 | bound provider cost |
| Rate limits | per user per bucket, see `RATE_LIMITS` | discovery, joins, routes, SOS, usernames, Walkie, Spotify |
| Co-Pilot cleanup | ended sessions deleted after 1 h; abandoned after 24 h | U-04 |
| Usernames | 3–20 chars `[a-z0-9._]`, case-insensitive unique, reserved atomically | ROOM-11 adaptation |
| Password policy (client) | ≥8 chars with letters and numbers (also configure Firebase password policy) | X-05 |
| Maintenance sweep | every 5 min | deadline backstop, 24 h inactivity, media expiry |

## 4. Decisions on previously open items (implementation choices — owner may change)

| Item | Choice |
| --- | --- |
| U-01 entry channels | Approval Required: all channels need approval. Anyone with the Link: no approval on any channel. Link Access Disabled: link rejected; code and discovery need approval. Link entry is distinguished by a backend-validated invite token in the URL fragment. Proximity always required. Any active member may share the link. |
| U-05 SOS sender who left | Must rejoin (no checks) before resolving/cancelling; host can always end with confirmation. |
| U-06 Left frozen voter | May vote via backend (frozen list + verified); in practice rejoins to see the round. |
| U-07 vote visibility | Individual votes readable by active members (StackWebApps default). |
| U-12 change types | setDestination, addStop (optional index), removeStop. Reorder not implemented. |
| U-13 discovery with stale host fix | Room excluded from results. |
| U-20 pending requests | Host **Decline** added (deletes the pending request; user may request again). No automatic expiry. |
| U-23 Use My Own Route stops | Personal route keeps the shared stops (then destination). |
| Host Walkie exemption | Host may send during Mute All (branch `VoicePermissions.effectivePublish`). Host cannot open anyone's mic. |
| Simultaneous Walkie senders | **Queued**, not rejected: each recipient plays clips one at a time in server order. No half-duplex floor lock is enforced (the prototype had none). |
| Personal send/receive mute | Both local per device. Send mute default ON at join. Receive mute skips playback. |
| Voting exception | `voice/exceptions/{roundId}` set at round open, removed when the round leaves Open/Awaiting Host. Effective = enabled AND (NOT muteAll OR exceptions OR host). Overlaps restore correctly because Mute All returns only when the set is empty. |
| Vote voice commands | User-initiated single phrase: durations (15/30/60/90/120 or a number), "timed"/"free control", host "DONE VOTE"/"end voting" (EN + basic BM). Votes by voice and Co-Pilot approval by voice are **not** offered. |
| Co-Pilot route | Backend computes and writes the session route (driver `setRoute`, driver/passenger `edit`, both version-checked); clients cannot write `route`. A Solo handoff is re-planned by the backend (one Routes call): the browser's Solo geometry is never stored as session data. |
| Room end | Two-phase: status ended → atomic multi-path delete (room subtree, codes, invites, discovery, userRooms) → private bookkeeping → Storage prefix. Workers re-check status and undo late writes. |
| Username changes | Profile updates; display names already copied into rooms are not rewritten. |
| Spotify token custody | Backend-held per user at `privateSpotify/{uid}` (deny-all Rules); allowlisted personal commands only. |
| Spotify playback controls | play (playlist/track), pause, next, previous, playback state, playlists, playlist items (Feb 2026 `/items`, own/collaborative playlists only). Provider-gated: Premium for playback control; Dev Mode allowlist (≤5 users). Otherwise "Open your Spotify (external playback)". |

## 5. Unresolved product decisions (owner)

- DR-01 host removal of a verified member (not implemented; only leave).
- DR-02 identity recovery if a Google/email account is lost.
- DR-08 analytics retention (no analytics added).
- Product acceptance of: web guidance vs native navigation (NAV-01/03), browser push limits (SOS-07), personal-Spotify replacement of host music (MUSIC-01..06), release-to-send replacing group call (VOICE-01), category-after-activation SOS (SOS-01).

## 6. Credential finding in the source collection

- `JalanTerus_Copilot\local.properties` contains what looks like a real **Google Maps API key** (type only; value not copied). Recommendation: if that folder was ever shared or committed, rotate/delete the key in Google Cloud Console → APIs & Services → Credentials, and do not reuse it. No values were copied into this project.

## 7. 6 Dec 2026 round

- **Expiry cleanup uses the existing 5-minute maintenance sweep**, not a new per-room Cloud Task: no new queue or IAM. Logical expiry is exact (guards + Rules); physical deletion lags by up to ~5 minutes.
- **Legacy rooms** (no `expiresAt`) keep the inactivity policy and show "Expiry not set (existing room)". Legacy `userRooms` rows have no `isHost`, so Delete appears only for rooms created after this release.
- **One leg at a time**: navigation routes only to the selected target; stops are occurrences (`sid`) so the same place can appear twice and a completed stop cannot come back.
- **Convoy stop completion is personal** (sessionStorage per tab), straight-line within 30 m on two good fixes; the shared route is never changed by arrival.
- **Voice commands for voting removed** (tap-only timed votes). Supersedes the VOTE-05 voice part.
- **Walkie sheet stays mounted (hidden)** for the whole room visit so incoming clips keep playing when the sheet is closed.
- **Local emulator mode** (6 Dec 2026): opt-in launchers only (`npm run emulators`, `npm run dev:emulators`). Fakes for Google Places/Routes and refusals for push/Spotify are compiled into the backend but active only when `FUNCTIONS_EMULATOR=true`, which the Firebase CLI never sets in production; a non-`demo-*` project aborts the emulator. Browser Google Maps stays off by default in this mode; `--browser-maps` is an explicit opt-in.

## 8. UI Improve 2 (6 Dec 2026) — owner changes that supersede earlier rules

| ID | Change | Where | Replaces |
| --- | --- | --- | --- |
| I2-07 | **Live room audio**: tap the floating Walkie Talkie button to unmute/mute *my* microphone; incoming audio plays automatically; no clip limit. Peer-to-peer WebRTC mesh (≤ 6 peers per phone), Firebase RTDB signalling only (`rooms/$r/rtc`), Cloudflare TURN through short-lived credentials (secret `VOICE_TURN`; `none` = STUN-only). Host moderation is enforced by the sender's client and by each receiver's playback; the host can never open a mic. | `useLiveAudio.ts`, `WalkiePanel.tsx`, `commands/walkie.ts` (`ice`), Rules `rtc` | X-02 / X-03 (clips). Clip backend kept for old clients. |
| I2-10 | **No Stop-sharing control** in rooms: sharing stays requested while an active member, app-wide (`ActiveRoomProvider`), across app tabs. Leave/End/Delete/expiry/sign-out stop it. Browser permission and foreground limits still apply and are shown. | `features/rooms/ActiveRoom.tsx` | U02 explicit Stop |
| I2-04 | **Floating app navigation on ordinary pages.** (6 Dec 2026 owner fix: the original "docked under maps" part is superseded. Map screens and the post-leave room receipt render no app navigation, so the map reaches the bottom.) | `AppShell.FloatingNav`, `MapShell`, room `plain(…, false)` | hidden tab bar on immersive screens |
| I2-06 | **All-voted closure**: a round closes as soon as every frozen eligible voter has one vote (`closedBy: "allVoted"`), inside the backend transaction; deadline and host End remain. Proposer-only 1/1 closes at creation. Ties still go to the host. | `voteEngine.finalizeRound`, `voting.ts`, `shared/rules.allVoted` | wait for deadline/host |
| I2-11 | **Main-destination arrival clears the journey** (Solo planner; Co-Pilot route → `null` with `meta.arrived`, versions stay monotonic; Convoy: personal view only; personal routes end, SOS untouched). | `solo/page.tsx`, `copilot.ts` (`arrive` with `sid: null`), room page | arrival only for stops |
| I2-01 | **Passenger sees the driver's guidance** from `copilotSessions/$s/guide` (driver-written, readable only by the driver and current passenger), same shared guidance code; stale/paused/other-version shows waiting. | `CopilotShared.useDriverGuide`, passenger page, Rules `guide` | planned summary only |
| I2-02 | **Spoken guidance** with Web Speech synthesis, per-device mute, banded once-per-manoeuvre announcements, cancelled on route change. | `voiceGuidance.ts`, `GuidancePanel.tsx` | no voice guidance |
| I2-03 | **Flat 2D map**: tilt 0 + tilt gestures off on the vector map; 3D buildings at every zoom are a Map ID style setting (owner). | `MapView.tsx` | 45° follow tilt |

Known limits/shortcuts of this round:
- The voice peer cap is enforced on each phone, not in Rules.
- Convoy destination arrival is checked only after the member's own stops are done (or skipped by choosing the destination leg).
- Co-Pilot final arrival keeps bypassed, unfinished stop occurrences (same `sid`) in `meta.arrived.stops`. They can be removed with no route (`edit removeStop`, no provider call), and they join the next journey as bypassed (target = destination). Adding a stop or selecting a leg needs a destination first.