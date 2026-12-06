# Manual UI test guide — **NOT EXECUTED**

> **6 Dec 2026 (UI Improve 2):** rows about hold-to-record clips, the location Stop button and "no tab bar" on map screens describe the previous design. For this round use §17 (post-release phone drill).

Run after setup and after the bounded check phase. Use your **real Firebase development project**, separate real accounts, separate browser profiles/devices. Never fake a near-host GPS pass, bypass Rules, or send emergency-like messages to people who have not agreed to a drill.

Legend: 💻 one laptop (two browser profiles) · 📱 needs real phones/physical proximity · 🔔 needs push support · 🎵 needs Spotify entitlements.

Record for each: date, browser/device, result (pass/fail), notes.

## 1. Accounts 💻
| Step | Expected |
| --- | --- |
| Register with email, username, password ×2 | Account created; verification email; app asks to verify before rooms |
| Use mismatched passwords / weak password / taken username | Clear field messages; nothing created (taken username → onboarding) |
| Click verification link → "I have verified — continue" | Rooms available |
| Reset password | Generic "link on its way" message; email received |
| Continue with Google (new user) | Username onboarding, no password demanded |
| Google with an email that already has a password account | Clear "sign in with existing method, then link" guidance; link from More |
| Sign out | Back to login; location sharing stopped; push token removed |
| Open `/room/x` signed out | Redirect to login; after login returns |

## 2. Solo 💻 (real GPS on 📱 for guidance)
Search destination + stop, Car → *Start navigation*: route line, steps, ETA; attribution visible. Motorcycle: route or clear "not supported" message. Revoke Maps key referrer → clear error, rest of app works.

## 3. Rooms 📱 (two phones near each other, then far)
| Step | Expected |
| --- | --- |
| Host creates room with location on | Code shown; host appears on map |
| Entrant within ~100 m, code, Approval Required | "Waiting for host"; host Approve → member enters |
| Accept All with 2 pending | Both admitted |
| Entrant >100 m (walk away), any channel | `TOO_FAR` move-closer message; no entry |
| Entrant with stale/inaccurate fix (indoors) | Retry state, no entry |
| Host page hidden >30 s, then entrant joins | `HOST_LOCATION_UNAVAILABLE` |
| Anyone with the Link via invite link | Enters without approval (still proximity) |
| Link Access Disabled → open old link | `LINKS_DISABLED`; code entry needs approval |
| Nearby discovery | Room listed with name/code/host, no coordinates |
| Member leaves, walks far, rejoins | Rejoin without proximity/approval; while left, room data hidden |
| Verified member of room A tries room B far away | Rejected (verification is per room) |
| Host closes tab | Others see "Host offline"; timed votes still close |
| Host ends room | Everyone sees ended/not-member; data gone in console |

## 4. Live locations 📱
Positions update ~every 4 s; ages shown; hide tab → "Paused"; deny GPS → clear error; reconnect resumes with fresh fix; no invented positions.

## 5. Voting (3+ accounts) 💻/📱
Proposer vote auto-counted; frozen list (late joiner sees "joined after"); first vote final (second different choice → error); member leaves after voting → vote still counts; 30 s default closes with all browsers closed (check console after ~30 s, or ≤5 min via sweep); Free Control: host End Voting button and "Say DONE VOTE" (Chrome) — member cannot; voice duration "sixty seconds"; clear reject keeps route; tie → host Approve/Keep; no host decision → Kept after 2 min; competing proposal → busy; apply failure (temporarily disable Routes API) → Apply Failed, old route kept, host Retry (no new vote); obsolete retry refused; all members see same route version.

## 6. Co-Pilot 💻/📱
Driver starts; two passengers scan at once → one wins, other `SLOT_OCCUPIED`; QR hidden while occupied; passenger changes the destination / adds / removes a stop → applies directly on both screens (no driver approval — owner change X-08); passenger leaves → new QR appears, old screenshot fails; driver Remove → passenger access ended and further edits refused; network drop (airplane mode briefly) keeps slot; End revokes. Two-device handoff drill: §14.

## 7. SOS (agreed drill only) 💻/📱🔔
Tap SOS → 5 s window; let it expire → "SOS cancelled — no alert sent.", nothing in console; Cancel → same; Confirm → incident appears for others; Save/Skip details (no second alert); airplane mode during send → "status unknown — checking" then reconcile (no duplicate); others: Seen / I Will Help / Navigate (live vs activation point label; no position → visible "not possible"); Dismiss hides popup only; two simultaneous SOS tracked separately; member tries to end → refused; host End SOS needs confirmation; sender leaves → incident stays; push: background tab / closed browser / denied permission / iPhone Home Screen app; click notification → current status even if resolved.

## 8. Walkie Talkie 💻/📱
Join muted; Unmute → hold/release → others hear after "Tap to enable audio"; own clip not replayed; Escape/switch tab mid-hold → nothing sent; host Mute All mid-hold → cancelled; during vote with Mute All → members may send, restored after; host disable → button disabled; deny mic → message, buttons still work; non-member cannot fetch clip URL (returns 403); clip after ~5 min → expired.

## 9. Personal Spotify 🎵
Two accounts on two devices connect separately; host cannot affect the other's playback; non-allowlisted account → forbidden message + external handoff; non-Premium → play fails with clear message; disconnect works; callback with tampered state → rejected.

## 10. Layout and accessibility 💻
Narrow (360 px) and wide; all features reachable at both; keyboard only (Tab, Space/Enter, Escape closes dialogs, hold Space for Walkie); 200% zoom / large text reflow; reduced motion; screen reader announces vote outcomes and SOS; denied mic/camera/location states; loading/empty/error/offline states; Maps/Spotify missing does not break other features.

## 11. Fixp1 regression checks 💻/📱

| Step | Expected |
| --- | --- |
| Co-Pilot driver sets a destination **without stops**; passenger joins | Both screens show the route ("No stops"), no crash; existing sessions without stops still open |
| Passenger proposes add-stop → driver Approve; then propose remove-stop → Approve | Stops appear in order, then are removed; no "Something went wrong" |
| Sign in with **email + password**, sign out, sign in with **username + password** (try `Name.With.Dot` style too) | Same account both times (same rooms/profile) |
| Wrong password; unknown username | Same generic "Email/username or password is incorrect"; no email shown |
| Google-only account typed as username | Same generic message (use Continue with Google) |
| Continue with Google: close the window / block popups / wait | Distinct message each time; buttons usable again; nothing spins forever; "in this tab" option after a block |
| More → Link Google (password account) | Same UID/rooms; Settings shows "Email & password, Google"; Google account already used elsewhere → clear "nothing changed" message |
| Register with a taken username | Account created; onboarding says the username could not be saved and lets you pick another |
| Solo: Show route → preview → Start navigation | Whole route first, then close follow camera; manoeuvre arrow + distance; no step list; no Google Maps link |
| Drag/zoom the map while navigating | Stays where you put it; **Recenter** resumes following; **Overview** shows the whole route |
| Room: Follow convoy route; Use My Own Route; SOS Navigate | Guidance on the room map; personal routes in orange, convoy in green; convoy route unchanged |
| Laptop with ~100 m+ accuracy tries to create/join | "accurate to about ±N m … need ±50 m"; denied permission shows its own message |

## 12. Real-phone GPS checklist (HTTPS origin, agreed safe test, passenger operates the phone)

1. Open the deployed HTTPS site (or a deliberate HTTPS tunnel) on the phone; allow precise location.
2. Solo route of 2–3 km with at least two turns; start navigation outdoors.
3. Confirm: arrow points along travel, distance to the turn counts down, instruction advances only after the turn, no jumps at junctions or parallel roads.
4. Stop at traffic lights: map/arrow does not spin; remaining distance does not jump.
5. Take a deliberate wrong turn: "Off route" appears after a few seconds, a reroute follows (max 3 automatic tries), last route stays if rerouting fails.
6. Arrive: "You have arrived".
7. Lock the screen / switch apps: guidance pauses ("Paused — page hidden") and resumes with a fresh fix — background guidance is not supported.
8. Repeat one leg with the Motorcycle mode and inside a convoy room (Follow convoy route, Return to Convoy Route).
Record device, browser, accuracy shown, and pass/fail. A phone usually gives better accuracy than a laptop, but this is not guaranteed.

## 13. Phase C checks (after `firebase deploy --only functions`)

**Laptop (one account)**

| Step | Expected |
| --- | --- |
| Sign in with Google; sign out; sign in with email + password; with username + password | Each works; email and username reach the same account (same profile/rooms) |
| More → Link Google on a password account | Same account afterwards (same rooms); Settings lists both sign-in methods |
| Close / block the Google window | Clear message within seconds; buttons usable again; no endless spinner |
| Change username twice quickly | Profile shows the last name; the first name is free for another account |
| Create room on laptop with weak location | Honest "±N m, need ±50 m" message; no room created |
| Co-Pilot route without stops (driver + second tab as passenger with another account) | Both views render; passenger add-stop and remove-stop apply directly (no approval) |

**Phones / two or more accounts (outdoors, HTTPS origin, passenger operates the phone)**

| Step | Expected |
| --- | --- |
| Solo route with 2 stops; pass stop 1, then take a wrong turn | Rerouted to stop 2 and the destination — never back to stop 1 |
| Walk/drive under trees or between buildings while off route | "Rerouting needs a fresh GPS fix" while weak; an automatic reroute still happens once accuracy is ≤ 50 m |
| Co-Pilot driver reroutes after a stop | Passenger sees the updated route without the completed stop |
| Two phones within 100 m: create, discover nearby, join | Room appears in Nearby; join works; a phone > 100 m away is refused |
| Vote on a route change (both phones) | Round opens, closes, route updates; a second vote can start afterwards |
| SOS with notifications enabled on the other phone (agreed test, no real emergency) | Other member sees the in-app alert; push arrives where the browser supports it |
| Walkie Talkie hold-to-record, release-to-send | Other member plays the clip; muted member cannot send |

## 14. Solo → Co-Pilot handoff, direct passenger edits (after `firebase deploy --only database,functions`) 📱📱

Two phones, two accounts, website on a reachable **HTTPS** origin; set `NEXT_PUBLIC_APP_URL` to it, because the QR encodes it. A phone cannot reach the laptop through `127.0.0.1`/`localhost`. Passenger operates both phones while the vehicle moves, or test while parked/walking.

| Step | Expected |
| --- | --- |
| Driver phone: Solo → UKM Sports Center (optionally with a stop) → Start navigation | Normal Solo guidance |
| Tap **Co-Pilot: let a passenger change the route** | Guidance stays visible while "Starting Co-Pilot…"; then the Co-Pilot screen shows the same destination, mode and remaining stops (passed stops not back), navigation mode kept (follow stays follow), QR in the side panel / below the map. No new search, no Start navigation again |
| Tap it twice quickly / poor network | Only one session; a retry resumes the same journey. If another Co-Pilot session already existed, a dialog asks: use this journey, open that session, or cancel (nothing changed until you choose) |
| Turn off data, tap Co-Pilot | Error "Co-Pilot did not start — your Solo navigation continues"; Solo still works |
| Passenger phone: scan the QR, sign in with the second account | Passenger sees UKM Sports Center and the session route immediately |
| Passenger: new destination, then add a stop, then remove a stop | "Updating the route…" then "Route updated (vN)"; the driver's screen updates by itself (no Approve button anywhere) and guidance follows the new route |
| Driver screen hidden for > 5 min (or GPS off), passenger edits | Clear "driver's location is not fresh enough" message; the route is unchanged |
| Driver: **Remove co-pilot**; passenger tries another edit | Passenger sees "access has ended"; any further edit is refused |
| Driver: **End Co-Pilot → End and continue in Solo** | Solo navigation continues to the latest destination with the remaining stops; no new search |


## 15. Create / join location checks (frontend fix, 5 Dec 2026) 💻📱

Restart `npm run dev` first (website-only change). Laptop results depend on the OS/browser location service: laptops often cannot reach ±50 m, which is an honest refusal, not a bug.

| Step | Expected |
| --- | --- |
| Convoy → Create tab | Notice explains that your position becomes the host's, ±50 m or better; it no longer mentions being within 100 m of a host |
| Join tab | Notice explains ±50 m accuracy **and** within 100 m of the host; verified members rejoin without it |
| Create room on a laptop with coarse location | "Getting your location…" shows the real best reading (e.g. ±117 m) with Cancel; after ≤ 20 s: "Your location is only accurate to about ±117 m. Room actions need ±50 m or better." — "Nothing was saved or sent." (never "Something went wrong") |
| Location blocked for the site | Immediately "Location permission is blocked for this site", with the site/OS permission steps |
| Location services off / no reading | "Your device could not determine a position" or "No location reading arrived in time", never UNKNOWN |
| Tap Create twice quickly, or Cancel then Retry | One acquisition at a time; Cancel stops it; Retry starts cleanly; never two rooms |
| Phone on the HTTPS address, outdoors, precise location on | "Creating the room…" then the room opens |
| Turn data off right after the location is found | Network message saying the result could not be confirmed; Retry returns the same room (same request id) |

## 16. Navigation camera and guidance banner (Solo → Co-Pilot, Convoy) 💻📱

Restart `npm run dev` first (website-only change). Visual Maps behaviour was not automated; these checks are the verification.

| Step | Expected |
| --- | --- |
| Solo: Start navigation, then Co-Pilot handoff (repeat 5×, also with End → continue in Solo between) | Co-Pilot opens in the close, tilted follow view with the **Overview** button; never the whole-route view with **Recenter** unless you chose it |
| Banner on any navigation map | Distance **and** the instruction text are readable (white). Before the first location reading: "Waiting for your location to start guidance…", never an empty dark box |
| Handoff with slow GPS (indoors) | The banner shows the waiting text; when a reading arrives the camera glides to you and the next maneuver appears, with no tap needed |
| Solo: tap Overview, then hand off | Co-Pilot keeps Overview (whole route + **Recenter**) |
| In follow: drag the map / scroll-zoom / pinch / double-click | Switches to **Recenter** and stays where you put it, including on the next GPS updates |
| Tap Recenter | Returns to follow |
| Passenger changes destination or adds a stop (v2, v3…) while the driver follows | Route and banner update; the camera keeps following (no zoom-out). In Overview it refits to the new route |
| Reroute while following | Same: guidance updates, the camera stays close |
| Stop on the Co-Pilot map | Goes to the route preview; nothing restarts following by itself |
| Co-Pilot → Home → Co-Pilot (same session) | Comes back in the mode you left it in |
| Narrow (phone) and wide (laptop) layouts; QR appears/disappears (passenger joins/leaves) | Camera mode unchanged |
| Convoy room: follow the convoy route; host publishes a new version; own-route / return-to-convoy / SOS route | Starts following; updates keep following; banner text readable; drag → Recenter |

## 17. 6 Dec 2026 round — shortest phone check (two accounts, HTTPS origin)

| Step | Expected |
| --- | --- |
| Convoy → Create: no date | Create disabled; pick tomorrow → "Room expires <date>, 12:00 AM (MYT)" |
| Enter room as host | Full-screen map, no tab bar; location sharing starts; first-destination sheet opens once |
| Set destination | Sheet slides to Route; Follow → banner + compact card; swipe card up → route choices |
| Member proposes a vote (30 s default, −/+ stepper) | Host's vote sheet opens by itself; host votes, taps End Voting → result with big counts, "N not voted (M eligible)", "Now route version N" |
| Member sends SOS | Others' SOS sheet opens; Seen resumes following; I Will Help routes to the sender and closes the sheet |
| Walkie: hold, release | Clip sends on release; sheet shows "Use on phone for better experience" |
| Host settings gear | Dedicated screen with Back, host controls, Leave; member gear → sheet with Leave only |
| Leave → Rejoin / Back to Home | No tab bar; Rejoin returns to the map |
| Convoy → Join → Rejoin Room | Room listed with expiry; host sees Host badge + Delete → confirm → room gone for both phones |
| Solo with 2 stops: swipe leg to stop 2, drive to it | Stop 2 disappears; guidance continues to destination; stop 1 stays |
| Solo → Co-Pilot button | Same legs continue in Co-Pilot; QR sheet auto-closes when the passenger joins |
| Passenger picks a leg / adds a stop | Driver's route updates; passenger GPS never completes a stop |
| Small landscape phone | Rails become rows; nothing overlaps the sheet or Google attribution |

## 17. UI Improve 2 — post-release phone drill 📱 (NOT RUN)

| Step | Expected |
| --- | --- |
| Open the live HTTPS site on Android and iPhone | No LOCAL EMULATOR badge; floating Home/Convoy/Solo/Co-Pilot/More bar; active tab labelled; nothing covered by it |
| Two accounts in a room | Location requested on entry, no location toggle; Home tab shows "In … · sharing location · Return"; Leave stops it |
| Host: Copy invite icon | "Invite link copied" (closes after ~5 s) or an honest "did not allow automatic copying" with the link + Copy |
| Host: Room settings → Back | Large Back returns to the same room |
| 15 s vote, 2 members | Same deadline on both; second vote closes it immediately ("everyone eligible voted"); route applied once. Repeat with only the proposer eligible (closes at once) and a 1–1 tie (goes to host) |
| Solo → Co-Pilot | Passenger sees the driver's arrow/distance/ETA; each phone's speaker button mutes only that phone; after a leg change old instructions stop |
| Arrive at a stop / destination | Stop disappears; at the destination the line clears and Choose destination appears (Co-Pilot: both phones) |
| Room audio | Hear the other phone after entry (or one Enable room audio tap); mic starts muted; tap → glow, speech → pulse; tap → muted; incoming mute affects only that phone; try Wi-Fi ↔ mobile data; Leave → no more audio |