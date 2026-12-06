# Requirements traceability (PRD v1.1 — 75 functional IDs, AT-01..AT-40)

**Disposition**: Preserved · Web-adapted · Superseded (by owner change) · Excluded.
**State** (as of Phase A; Phase C on 5 Dec 2026 ran typecheck/build, shared + backend tests and the Rules tests on the emulator — UI/device behaviour is still manual, see IMPLEMENTATION-STATUS): *Src* = source implemented, **not run**; *Gate* = also blocked by setup/provider until configured; *Excl* = excluded. Nothing is "later verified" yet.

Abbreviations: cmd = callable `name.action`; FN = `firebase/functions/src`; R = RTDB path under `rooms/{r}`.

## Navigation

| ID | Original (short) | Disp. | State | Current behaviour / UI path | Backend | Data / Rules | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| NAV-01 | Solo map navigation with stops | Web-adapted | Src, Gate | `/solo`: search destination + stops, Car/Motorcycle, route preview, then in-app map guidance (manoeuvre icon + distance, progress along the route, follow/overview, controlled reroute) | `routes.personalRoute` | none stored | `app/solo`, `GuidancePanel`, `providers/google.ts` | AT-01 | No native turn-by-turn/voice; needs Maps + Routes keys |
| NAV-02 | Same route/destination/stops/ETA for all | Preserved | Src | Room "Convoy route" card shows version, destination, stops, shared ETA from published route | publication in `voteEngine.applyRound`, `routes.setInitialRoute` | R/route (read: active members; write: backend) | `RoutePanel`, `useRoom` | AT-13 | Personal ETA is separate (guidance) |
| NAV-03 | Return to Convoy Route / Use My Own Route | Web-adapted | Src, Gate | Buttons on route card → personal route + guidance | `routes.personalRoute` | none stored | `RoutePanel.recover` | AT-13 | Browser guidance only |
| NAV-04 | Personal/SOS routes never overwrite convoy route | Preserved | Src | Personal routes held in React state only; Rules deny client route writes | — | R/route `.write` false | `PersonalNav`, `database.rules.json` | AT-13, AT-27 | — |
| NAV-05 | Canonical route fields; car + two-wheeler | Web-adapted | Src, Gate | version, routeId, destination, ordered stops, origin = host latest fix (≤5 min), polyline, ETA, distance, travelMode, steps | Routes `computeRoutes` server-side | `SharedRoute` type | `shared/types.ts`, `voteEngine.ts` | AT-40 | TWO_WHEELER availability in MY returns a clear TRAVEL_MODE_UNSUPPORTED if Google cannot route |

## Rooms

| ID | Original | Disp. | State | Behaviour / UI | Backend | Data / Rules | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ROOM-01 | Create; nearby, code, invite link | Web-adapted | Src | `/convoy` create/join code/nearby; `/join/{code}#invite=` HTTPS link (no Dynamic Links) | `rooms.createRoom/findNearby/requestJoin` | roomCodes, roomInvites (deny all) | `app/convoy`, `app/join/[code]`, `commands/rooms.ts` | AT-02 | Link token removed from URL bar on read |
| ROOM-02 | ≤100 m first join | Preserved | Src | Move-closer message `TOO_FAR` | `requestJoin` → `validateFirstJoinProximity` | — | `shared/rules.ts` | AT-02 | Honest clients only |
| ROOM-03 | Host approve + Accept All | Preserved (+Decline) | Src | Host panel: Approve / Decline / Accept All | `rooms.approveJoin/acceptAll/declineJoin` | R/joinRequests (host + own) | `HostPanel` | AT-03 | Decline is an added choice (U-20) |
| ROOM-04 | Approval Required / Anyone with Link / Link Disabled | Preserved (U-01 default) | Src | Segmented setting + plain-language help | `rooms.updateSettings`, `entryDecision` | roomPrivate, roomInvites | `features/rooms/entry.ts` | AT-03 | Semantics documented in DECISIONS |
| ROOM-05 | Verified membership persists; rejoin without checks | Preserved | Src | Left screen → Rejoin; requestJoin for verified → alreadyVerified | `rooms.rejoin`, `requestJoin` | R/verifiedMembers | `room/[roomId]` | AT-04 | — |
| ROOM-06 | Restore after reconnect; room-specific | Preserved | Src | Home "Your rooms" from userRooms; live listeners restore state | — | userRooms/{uid} (owner read) | `app/page.tsx`, `useRoom` | AT-04 | — |
| ROOM-07 | Backend-only discovery ~200 m, no coords | Preserved | Src | "Find nearby rooms" list (name, code, host name) | `rooms.findNearby` (geofire-common) | discoveryIndex (deny all, indexOn geohash) | `commands/rooms.ts` | AT-28 | — |
| ROOM-08 | End room / 24 h inactivity deletes data | Preserved | Src | Host "End room" (confirm); scheduled sweep | `rooms.end`, `maintenance` → `endRoomData` | all room paths + Storage `walkie/{r}/` | `domain/roomEnd.ts`, `jobs/scheduled.ts` | AT-29 | Retry-safe; Storage cleanup best effort with sweep |
| ROOM-09 | Host leaves → room continues, host offline | Preserved | Src | "Host offline" notice; host actions need host active | guards `requireHost` | R/presence | `room/[roomId]` | AT-30 | — |
| ROOM-10 | 30 s / 50 m fixes | Web-adapted | Src | Fresh fix taken right before request; retry states | `validateFix`, `hostFixAgeMs` | R/locations ageMs+ts | `shared/rules.ts`, `features/locations/geo.ts` | AT-31 | No mock flag in browsers |
| ROOM-11 | Google Sign-In before room/Co-Pilot | **Superseded** (X-05) | Src, Gate | Google + email/password, verification, reset, username onboarding, link Google | `profile.claimUsername`, guards `requireUser` | profiles, usernames (deny) | `app/login`, `onboarding`, `settings` | AT-32 | Providers must be enabled in Firebase |
| ROOM-12 | Left loses live reads until rejoin | Preserved | Src | Left screen; Rules require participants/{uid}.status == active | `rooms.leave` | Rules on every room subtree | `database.rules.json` | AT-33 | Already-downloaded data cannot be recalled |

## Live locations

| ID | Original | Disp. | State | Behaviour / UI | Backend | Data / Rules | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| LOC-01 | Share coords + heading | Web-adapted | Src | Explicit "Start sharing location"; own-UID writes; heading optional | direct RTDB write | R/locations/{uid} validated fields, ts == now | `useRoomLocationSharing` | AT-05 | Visible page only |
| LOC-02 | ~3–5 s updates | Web-adapted | Src | ≥4 s throttle, only new fixes; paused when hidden | — | — | `useLocation.ts` | AT-05 | Best effort, foreground |
| LOC-03 | Show positions on map | Preserved | Src, Gate | Map markers + text member list with Live/age/Offline | — | — | `MapView`, `MembersPanel` | AT-05 | Map needs browser key |

## Proposals and voting

| ID | Original | Disp. | State | Behaviour / UI | Backend | Data | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VOTE-01 | Any member proposes; proposer Accept counts | Preserved | Src | "Propose a change" form | `voting.startVote` | R/proposals, R/rounds/{id}/votes | `VotingPanel`, `commands/voting.ts` | AT-06 | Place resolved via Places server-side |
| VOTE-02 | Freeze eligible voters | Preserved | Src | Tally shows eligible count | startVote snapshot (verified ∧ active) | eligibleVoters | `voting.ts` | AT-07, AT-08 | — |
| VOTE-03 | Departure keeps vote; first vote final | Preserved | Src | "Your vote … recorded" | `castVote` transaction, `VOTE_FINAL` | votes/{uid} | `voting.ts` | AT-08, AT-34 | — |
| VOTE-04 | Late joiners excluded | Preserved | Src | "You joined after this vote opened" | `NOT_ELIGIBLE` | — | `VotingPanel` | AT-09 | — |
| VOTE-05 | Finite deadline, 30 s default, 15–120, voice + buttons | Web-adapted (6 Dec 2026: voice removed, timed only) | Src | −/+ duration stepper (15/30/60/90/120) | `validateDuration` | expiresAt | `VotingPanel.tsx` | AT-10 | — |
| VOTE-06 | Free Control; host DONE VOTE / End Voting | Web-adapted | Src | Host button + "Say DONE VOTE" | `voting.endVote` (free only) | — | `VotingPanel` | AT-10, AT-11 | Speech API browser-dependent |
| VOTE-07 | Accept > Reject approves etc. | Preserved | Src | Tally + outcome | `tallyVotes` | tally | `shared/rules.ts` (+tests) | AT-07 | — |
| VOTE-08 | Tie → host approve/keep | Preserved | Src | Host decision buttons + countdown | `voting.resolveInconclusive` | hostDecision | `voting.ts` | AT-12 | — |
| VOTE-09 | Approved updates route; clear reject not overridable | Preserved | Src | Outcome notices | resolve only from awaitingHost | — | `voteEngine.ts` | AT-07, AT-12 | — |
| VOTE-10 | Host sets first route without vote | Preserved | Src | "Set the first destination" (host) | `routes.setInitialRoute` | meta.routeVersion 0→1 | `RoutePanel.InitialRouteForm` | AT-34 | — |
| VOTE-11 | One active round; busy response | Preserved | Src | "A vote is in progress" | meta.activeRoundId transaction, `ROUND_BUSY` | meta | `voting.ts` | AT-34 | — |
| VOTE-12 | Awaiting Host → Kept after 2 min | Preserved | Src | Countdown; Kept notice | `expireAwaitingHostTask`, lazy + sweep | awaitingHostExpiresAt | `voteEngine.reconcileRound` | AT-34 | — |
| VOTE-13 | Applying → Applied / Apply Failed; retry without vote | Preserved | Src, Gate | Apply status + host "Retry applying" | `applyRound` (lease + version check), `retryRouteTask`, `voting.retryApply` | applyStatus etc. | `voteEngine.ts` | AT-35 | Needs Routes key |

## Co-Pilot

| ID | Original | Disp. | State | Behaviour / UI | Backend | Data | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CP-01 | Separate session from Solo | Preserved | Src | `/copilot` driver start | `copilot.create` | copilotSessions/{s} | `app/copilot` | AT-14 | — |
| CP-02 | QR; one passenger; hide QR when occupied | Preserved | Src | QR hidden while occupied | `copilot.getToken/join` | joinToken (no client read) | `app/copilot`, `QrScanner` | AT-14 | Camera needs HTTPS |
| CP-03 | Same map/route/destination | Preserved | Src, Gate | Both pages read session route | — | copilotSessions/{s}/route (driver + copilot read) | `copilot/[sessionId]` | AT-14 | — |
| CP-04 | ~~Co-pilot proposes; driver Approve applies~~ → **Changed by owner (X-08)**: current passenger edits destination/stops directly | Changed | Owner 5 Dec 2026 | `RouteEditor` (passenger + driver) | `copilot.edit` | route (version-checked) | `copilot.ts`, `test/copilot.emulator.test.ts` | AT-15 (revised) | — |
| CP-05 | Leave / remove / end revoke access | Preserved | Src | Buttons; Rules revoke reads | `copilot.leave/remove/end` | meta.copilotUid | `copilot.ts` | AT-16 | — |
| CP-06 | New QR for every new connection | Preserved | Src | Access-ended screen → scan again | token reissued on free slot | tokenVersion | `freeSlot` | AT-16 | — |
| CP-07 | Single-use token, atomic claim | Preserved | Src | Used QR → TOKEN_INVALID | transaction + timingSafeEqual | — | `copilot.ts` | AT-36 | — |
| CP-08 | Network drop keeps slot | Preserved | Src | No presence-based release | — | — | `copilot.ts` | AT-36 | — |

## AI destination assistant — **Excluded (X-01)**

| ID | Original | Disp. | State | Note |
| --- | --- | --- | --- | --- |
| AI-01 | ILMU integration | Excluded | Excl | No ILMU calls/keys |
| AI-02 | Ask category first | Excluded | Excl | — |
| AI-03 | Shared recommendation + speech | Excluded | Excl | — |
| AI-04 | Voice/buttons/text for AI | Excluded | Excl | — |
| AI-05 | AI proposal through ordinary vote | Excluded | Excl | Proposal `source` is member-only |
| AI-06 | Re-recommend after rejection | Excluded | Excl | — |
| AI-07 | No auto vote for AI | Excluded | Excl | — |
| AI-08 | Shared AI speech | Excluded | Excl | No AI audio storage |
| AI-09 | Grounded real place | Excluded | Excl | (Member proposals are still Places-verified) |

AT-17, AT-18, AT-37 excluded with these rows; AI parts of AT-22 and AT-26 removed.

## Music — **Superseded by personal Spotify (X-04)**

| ID | Original | Disp. | State | Current behaviour | Backend | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MUSIC-01 | Host manages shared playlist/group playback | Superseded | Src, Gate | Each user connects own Spotify (PKCE) and browses own playlists | `spotify.exchange/playlists` | `app/music`, `commands/spotify.ts` | AT-19 → personal-control check | Dev Mode ≤5 allowlisted users |
| MUSIC-02 | Only host controls | Superseded | Src | Host has **no** music authority; each user controls own playback | `spotify.control` acts on caller's account only | same | AT-19 | — |
| MUSIC-03 | Member listening choice | Web-adapted | Src, Gate | Play/pause/next/previous on own active device; external handoff | `spotify.control/playback` | same | AT-19 | Premium + active device required |
| MUSIC-04 | Request song via voice; host applies | Superseded | Excl | No group-music requests (no host music) | — | — | AT-20 removed | — |
| MUSIC-05 | Cross-phone listening gated | Superseded | Src | No cross-phone/shared playback is claimed; status only from Spotify API | — | — | — | — |
| MUSIC-06 | Own Spotify app + host metadata | Web-adapted | Src | "Open your Spotify (external playback)" link; no host metadata | — | `app/music` | AT-38 → handoff check | Link is limited capability |

## Walkie Talkie — **Release-to-send adaptation (X-02, X-03)** — superseded 6 Dec 2026 by live room audio (I2-07, see DECISIONS §8); rows below are history

| ID | Original | Disp. | State | Current behaviour | Backend | Data / Rules | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VOICE-01 | Group call without push-to-talk | Superseded | Src, Gate | Hold to record · release to send; clips queued per recipient; "Playing clip from X" | `walkieMedia` POST/GET | R/walkie metadata; Storage deny-all | `WalkiePanel`, `useWalkie.ts`, `commands/walkie.ts` | AT-21 (adapted) | Not live; best-effort delivery |
| VOICE-02 | Personal mute; host disable / Mute All | Preserved (adapted) | Src | Send mute (default ON) / receive mute; host toggles | `walkie.setVoice` | R/voice (backend write) | `HostPanel`, `WalkiePanel` | AT-21 | — |
| VOICE-03 | Mute All blocks self-unmute | Preserved | Src | "Muted by host"; upload rejected `MUTED_BY_HOST`; mid-hold cancel | `canSendWalkie` at admit/upload/finalize | — | `shared/rules.ts` | AT-21 | — |
| VOICE-04 | Temporary speaking during voting; restore | Preserved (AI part removed) | Src | voice/exceptions/{roundId} while Open/Awaiting Host | startVote / reconcileRound | R/voice/exceptions | `voting.ts`, `voteEngine.ts` | AT-22 | Never opens a mic |
| VOICE-05 | Optional; absence doesn't block core | Preserved | Src | All core tasks have buttons/text | — | — | — | AT-26 | — |

## SOS — **Revised branch adaptation (X-06)**

| ID | Original | Disp. | State | Current behaviour | Backend | Data | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SOS-01 | Activate with identity, type, location, active | Web-adapted | Src | 5 s confirm; create without category; optional details after | `sos.create`, `sos.updateDetails` | R/sos/{clientIncidentId} | `useSosSender`, `SosPanel` | AT-23 | Category optional |
| SOS-02 | Priority popup; Seen/I Will Help/Navigate; responses shown | Preserved | Src | Top `alertdialog`; responder list | `sos.respond` | R/sosResponses | `SosPanel` | AT-23 | — |
| SOS-03 | Navigate only on selection; no resolution | Preserved | Src, Gate | Personal route to live (≤60 s) or activation point (age shown) or "no usable position" | `routes.personalRoute` | — | `sosNavTarget` | AT-23 | — |
| SOS-04 | Dismiss keeps marker/status | Preserved | Src | Dismiss stored per user/room in sessionStorage | — | — | `SosPanel` | AT-24 | — |
| SOS-05 | Sender resolve/cancel; host with confirmation | Preserved | Src | Problem Resolved / Cancel SOS / End SOS (host) dialog | `sos.end` + `sosEndDecision` | — | `commands/sos.ts` | AT-24 | Sender must be active (rejoin) |
| SOS-06 | Final status to room; no auto end | Preserved | Src | Status pill Resolved/Cancelled — ended by sender/host | — | — | — | AT-24 | — |
| SOS-07 | Background notifications; open current details | Web-adapted | Src, Gate | FCM data push → SW notification → `/room/{r}?sos={id}` current state | `notifyRoom` | users/{uid}/pushTokens | `public/sw.js`, `usePush.ts` | AT-25 | Browser/iOS limits; best effort |
| SOS-08 | Multiple incidents; one attempt per member | Preserved | Src | Independent cards; outbox claim per recipient | outbox transaction | roomPrivate/{r}/sosOutbox | `commands/sos.ts` | AT-39 | Not exactly-once |
| SOS-09 | Activation location + live position | Preserved | Src | Activation marker + live marker | — | activationLocation immutable | `room/[roomId]` markers | AT-39 | — |
| SOS-10 | Sender leaves → incident stays; host can end | Preserved | Src | Incident unaffected by leave | — | — | `rooms.leave` | AT-39 | — |

## Non-voice interaction

| ID | Original | Disp. | State | Current behaviour | Code | AT | Limits |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UX-01 | Voting buttons, duration controls, host End Voting, SOS controls (AI text removed) | Preserved (AI part excluded) | Src | All present as buttons | `VotingPanel`, `SosPanel` | AT-11, AT-26 | — |
| UX-02 | Works with mic declined / audio unheard | Preserved | Src | Walkie optional; text notices; no audio-only info | all panels | AT-26 | — |
| UX-03 | ~~Co-Pilot approval is an explicit tap~~ | Superseded (X-08) | Owner 5 Dec 2026 | No approval step exists; edits are explicit taps by the passenger/driver; no voice edits | `app/copilot` | AT-15 | — |
| UX-04 | Large single-tap driver/host controls, no typing | Preserved | Src | ≥48 px; driver/host 56–72 px; typing only for setup/search | `components/ui` | AT-40 | Search requires typing (setup, safely stopped) |

## Acceptance tests not covered by a row above

AT-27 (direct unauthorized writes) → `firebase/functions/test/database.rules.test.ts` + callable guards. AT-28..AT-33 mapped above. All ATs: **not executed** (Phase A).
