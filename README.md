# jalanTerus (web)

**Live site:** https://jalan-terus-web-based.vercel.app

jalanTerus helps people travel together on the web:

- **Convoy rooms** — one shared route, live member positions on a full-screen map, fair timed votes for route changes, and a room that expires on a date the host chooses.
- **Solo** — your own route with optional stops; drive leg by leg and pick which stop is next.
- **Co-Pilot** — one passenger in your vehicle scans a single-use QR and changes the destination and stops **directly**; both screens update together.
- **Emergency SOS** — a 5-second confirmation, then the whole convoy is alerted; others can mark Seen or I Will Help (which routes them to you).
- **Walkie Talkie (live room audio)** — tap the floating Walkie Talkie button to switch **your microphone** on (it glows), tap again to mute. Incoming room audio plays automatically; no holding, no clip limit.
- **Spoken turn guidance** — optional voice for the next turn in Solo, Co-Pilot (driver and passenger) and Convoy, using the browser's own speech.
- **Music** — personal only; the host never controls anyone's music (in-room music sheet currently shows *Coming soon*).

The AI assistant is not part of this release. *Ringkasan (BM):* aplikasi web perjalanan berkumpulan — bilik konvoi, laluan dikongsi, undian bermasa, Co-Pilot, SOS, Walkie Talkie langsung, arahan suara navigasi.

Status and history: [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).

## What is jalanTerus

jalanTerus ("keep going") is a navigation app built for travelling **together**, not alone. Normal navigation apps guide one phone to one place. jalanTerus keeps a whole group on one plan:

- everyone in a convoy sees the same route and each other's live positions;
- the group decides changes with fair, timed votes;
- anyone in trouble can raise an SOS to the whole convoy;
- members can talk through live Walkie Talkie audio without stopping.

**From Android to the web.** Our original target was a **native Android app**, because a native app gives the best performance for navigation (background GPS, steady audio, smooth maps). The **ILMUcode: Jom Bina Hackathon** asks for a *live link to your working product*, so we rebuilt jalanTerus as a **web app** that anyone can open from a link, with no install. We first developed it on a different stack, then moved it to this one (Next.js on Vercel with a Firebase backend). The product logic stayed the same: rooms, votes, stops, Co-Pilot and SOS. The browser limits this brings are listed under [Limits](#limits-browser-platform).

## Who it's for

**For anyone who travels together: Malaysian convoy groups, families, friends, and the driver and passenger in the same car.**

- **Convoy groups.** Convoy trips are popular in Malaysia: *balik kampung*, club rides, holiday trips and events. jalanTerus keeps the whole group on one route with live positions, so nobody gets lost or left behind. Route changes go to a vote, and SOS and Walkie Talkie make the trip safer and smoother.
- **Driver and passenger (Co-Pilot).** The passenger scans one QR code and can change the destination or plan the stops **directly** on their own phone. The driver's screen updates by itself, so nobody has to take the driver's phone. This helps most with last-minute changes, for example a couple who suddenly need to go somewhere else on the way.
- **Solo drivers.** Plan a route with stops and drive it leg by leg, then hand it to a passenger with Co-Pilot at any time.

## Proof

Real users outside the team tested jalanTerus on real trips. Their test videos:

**User 1: Ainin Najihah**

- [Test 1](Proof/User%201%20Ainin%20Najihah/test%201.mp4)
- [Test 2](Proof/User%201%20Ainin%20Najihah/test%202.mp4)
- [Test 3](Proof/User%201%20Ainin%20Najihah/test%203.mp4)

**User 2: Harith**

- [Test 1](Proof/User%202%20Harith/Test%201.mp4)
- [Test 2](Proof/User%202%20Harith/Test%202.mp4)
- [Test 3 (host's view)](Proof/User%202%20Harith/Test%203%20(pov%20Host).mp4)

> **Note:** These videos were recorded to collect user feedback and to meet the ILMUcode: Jom Bina Hackathon requirement that the product is used by real people. The UI has been updated since then, so some screens in the videos look different from the current live site.

## How it works

- **Website:** Next.js 16 (App Router) + React 19 + Tailwind v4, Google Maps via `@vis.gl/react-google-maps`.
- **Trusted backend:** Firebase Auth, Realtime Database (with Security Rules) and TypeScript Cloud Functions in `firebase/functions`. Every room, vote, SOS and Co-Pilot change goes through a callable that checks the signed-in user; server time decides every deadline.
- **Shared rules:** `shared/` holds pure types and business rules used by both website and backend (with unit tests).

```text
src/app/            pages (/, /solo, /convoy, /room/[roomId], /copilot, /copilot/[sessionId], /join/[code], …)
src/components/     AppShell, MapShell (immersive map + bottom sheets), UI primitives, icons/
src/features/       navigation, rooms, voting, sos, walkie-talkie, copilot, locations, auth, music, notifications
shared/             types, constants, rules, journey (stops/legs), expiry
public/icons/       served icon files (see "Replacing icons")
firebase/           database.rules.json, storage.rules, functions/
docs/               setup guides, decisions, test guide, status
```

## Run locally

Requires **Node.js 22.x** (pinned for Vercel) and npm 10+.

```powershell
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus"
npm ci               # uses the committed package-lock.json
npm run dev          # http://127.0.0.1:3000
```

Public browser config lives in `.env.local` (see [docs/setup/01-CONFIGURATION-CHECKLIST.md](docs/setup/01-CONFIGURATION-CHECKLIST.md)). The website needs the deployed Firebase backend to do anything useful; there is no demo or offline mode.

| Command | Where | What |
| --- | --- | --- |
| `npm run typecheck` | root | TypeScript, website |
| `npm run test:shared` / `npm run test:web` | root | Unit tests (shared rules, website helpers, icon registry) |
| `npm run build` | root | Production build |
| `npm run typecheck` / `npm run build` / `npm test` | `firebase/functions` | Backend typecheck, build, unit tests |
| `npm run test:emulator` | `firebase/functions` | Rules + command tests against the **demo-jalanterus** emulator only (needs Java 21+ and the Firebase CLI) |

## Local testing against emulators (no production)

Opt-in only; the normal `npm run dev` and production builds are unchanged. Needs Node 22 and Java 21+.

```powershell
# terminal 1 — Auth, Database, Functions, Storage emulators for demo-jalanterus (UI: http://127.0.0.1:4000)
cd firebaseunctions; npm run emulators
# terminal 2 — website wired to those emulators (amber "LOCAL EMULATOR" badge at the top)
npm run dev:emulators                     # Google Maps off in the browser: no provider requests at all
npm run dev:emulators -- --browser-maps   # map + place search ON (uses the browser Maps key from .env.local)
```

Safety: in this mode every Firebase value is a fixed `demo-jalanterus` constant (production values in `.env.local` are ignored), the website refuses to start anywhere but `127.0.0.1`/`localhost`, and the Functions emulator refuses any non-`demo-*` project. The emulated backend fakes Google Places/Routes (places land at stable fake points near Kuala Lumpur, routes are straight lines), never sends SOS push, and refuses Spotify. Backend overrides live in `firebase/functions/.env.demo-jalanterus` (no secrets). Sign up with email or Google inside the emulator; accounts and data disappear when it stops.

## Room expiry and cleanup

- Creating a room requires an **expiry date**. The room expires at **12:00 AM Malaysia time (MYT, UTC+8) at the start of that date** — choosing 7 Dec 2026 means it closes at 7 Dec 2026, 12:00 AM. The earliest choice is tomorrow; the latest is one year ahead.
- At that moment the backend refuses every room action and the Database Rules hide its live data (exact, server-time enforcement).
- The data is then **physically deleted by the 5-minute maintenance job** (usually within 5 minutes). Rooms also still end after 24 hours without activity.
- **Existing rooms** created before this release have no expiry: they show "Expiry not set (existing room)" and keep the inactivity rule. Their hosts can still end them from inside the room.
- **Rejoin Room** (Convoy → Join) lists rooms you were verified in. Hosts see a green **Host** badge and can **Delete** permanently (confirmation required; the backend re-checks that you are the host, even after you left or the room expired). A deleted room cannot be revived by a retried create request.

## App navigation

A compact floating bar at the bottom: **Home · Convoy · Solo · Co-Pilot · More**. Inactive tabs show only their icon; the current one expands into a labelled pill. Map screens (Solo, Co-Pilot and an active Convoy room) have no app bar: the map runs to the bottom of the screen, and you leave through the screen's own Stop / End / Leave controls. The bar also stays hidden on the "You left this room" screen, which has its own Rejoin and Back to Home buttons. Opening another tab is **not** leaving: while you are still in a room, a small "In <room> · sharing location · Return" chip appears above the bar on other pages.

## Navigation, stops, arrival and voice

- Navigation always routes **one leg** at a time: to the selected stop, or to the destination. Swipe or tap ‹ › in the bottom card to choose another leg; skipped stops stay in the list.
- A stop counts as **reached** only after two consecutive fresh, accurate GPS fixes within 30 m while on the route. It then disappears and guidance continues to the next stop after it. In Co-Pilot only the driver's phone can complete a stop; in a convoy each member's reached stops are personal.
- **Arriving at the main destination** (same confirmation rule) ends that journey: its route line, target marker and spoken guidance are cleared and you get **Choose destination / Add stop**.
  - **Solo:** back to the planner. Unvisited stops stay listed.
  - **Co-Pilot:** the driver's arrival clears the route line and guidance on both phones, and the session stays open. Stops you skipped are kept, under the same identities, as **Stops not visited**. Either person can remove them, or choose the next destination. The new journey goes straight to that destination and the kept stops stay selectable in the leg carousel. Nothing routes back to them by itself, and reached stops never come back.
  - **Convoy:** only *your* view clears, and you can propose a new destination or stop by vote. The shared plan stays for members still travelling.
  - **Personal routes:** reaching the end of a personal recovery or SOS route ends that personal route. It never resolves the SOS.
- **Co-Pilot passenger** sees the driver's guidance: same route, turn arrow, distance, ETA and progress. The driver's phone publishes only what is needed, and only the current passenger can read it. If the driver's GPS is late or guidance is paused, the passenger sees a waiting message instead of old turns.
- **Spoken guidance** uses the browser's Web Speech API (speech synthesis only):
  - No microphone, no extra API key and no paid voice service.
  - Each phone has its own speaker button under the turn banner. The setting is remembered on that phone.
  - Each manoeuvre is announced at about 1 km, 300 m and at the turn, then arrival. Old instructions are dropped after a reroute.
  - Voices depend on the phone. Speech runs only while the page is open in the foreground.
  - If the browser blocks speech until a tap, a "Tap the speaker to enable voice" chip appears.
- **Flat map:** every map is 2D. Tilt is fixed at 0 and tilt gestures are off, so buildings show as flat footprints. To also switch Google's 3D buildings off at every zoom level, edit the map style linked to your own Map ID in Google Cloud → Map Management. `DEMO_MAP_ID` cannot be styled.
- **Votes** are timed (15–120 s, default 30) and use the server deadline stored when the round opens. A round closes in one of three ways:
  - **as soon as every eligible voter has voted** (including a proposer-only 1/1 round, closed immediately);
  - at the deadline;
  - when the host taps **End Voting**.

  Most valid votes wins and a tie goes to the host. Voters are the verified, active members when the round opens, including the proposer, whose proposal counts as Accept.

## Location in rooms

While you are an active member of a room, the app keeps asking the browser for your location. There is no Stop-sharing button: **Leave** the room to stop sharing. Leave, End, Delete, expiry and sign-out remove your published position. Only the latest position is kept, never a history.

The browser still controls location. Permission can be denied, GPS can be weak, and phones pause web pages in the background. When that happens the room says so and offers Leave; it never shows a fake position.

## Live room audio (Walkie Talkie)

- **My microphone:** the floating Walkie Talkie button.
  - You enter **muted**. Tap to talk: the browser asks for microphone permission the first time, then the button glows and pulses while you speak. Tap again to mute.
  - The microphone is released when you mute, when the app goes to the background, and on Leave or sign-out. You come back muted.
  - Microphone permission belongs to the browser or phone; the app never promises it is granted for good.
- **My Walkie Talkie** (member Room options, above Leave; host Room settings, above Host controls):
  - **Mute incoming room audio on my phone** affects only your phone and never changes your microphone.
  - Shows whether voice is connected. If the browser blocks playback, one **Enable room audio** button appears.
- **Host controls → Walkie Talkie moderation:** the host can turn room audio off or mute members. The host can never turn anyone's microphone on. Each phone also refuses to play a member the host has muted.
- **How it works:**
  - Peer-to-peer WebRTC audio with echo cancellation. Firebase carries only the connection set-up messages, between active members of the room, and stores no audio.
  - Each phone connects to at most **6** others (`VOICE_MAX_PEERS`). Larger rooms keep every other feature, and later joiners see "Voice is full".
  - For mobile data, a **TURN relay** is strongly recommended (secret `VOICE_TURN`, see [docs/setup/04-SPOTIFY-AND-WALKIE-TALKIE.md](docs/setup/04-SPOTIFY-AND-WALKIE-TALKIE.md)). Without it, voice is STUN-only, works best on the same Wi-Fi, and My Walkie Talkie says so.
- Live voice is foreground-only. It is not a phone call: background or locked-screen audio is not guaranteed.
- The old clip backend (`walkieMedia`, clip clean-up) stays deployed for older open clients; the new UI no longer records clips.

## Replacing icons

All icons go through one registry: [`src/components/icons/iconRegistry.ts`](src/components/icons/iconRegistry.ts). Features ask for a semantic name (`sos`, `vote`, `walkie`, `copilot`, …) and never a filename, so replacing art never touches feature code.

1. Put the new file under `public/icons/` (PNG or SVG; square works best).
2. Either overwrite the existing file with the same name, **or** edit that one entry's `src`, `w` and `h` (the file's real pixel size).
3. Run `npm run test:web` — `iconRegistry.test.ts` fails if a file is missing or its size does not match.

Example — new SOS art at `public/icons/convoy/sos-v2.png` (256×256):

```ts
sos: { src: "/icons/convoy/sos-v2.png", w: 256, h: 256 },
```

Original supplied artwork stays untouched in `Icon/`. `public/icons/navigation/end-copilot.png` is 2000×2000 (≈309 KB); re-exporting it at 512×512 would load faster.

## Deploying (owner only)

1. Set secrets: `firebase functions:secrets:set GOOGLE_ROUTES_API_KEY` (existing) and `VOICE_TURN` (`<TURN key ID>:<TURN key secret>` from Cloudflare Realtime → TURN, **not** a general Cloudflare account API token; or `none`).
2. From `firebase/`: `firebase deploy --only database` (Rules) → `firebase deploy --only functions`.
3. Push the website so Vercel builds it.

Rules go first and the website last, so the website never calls actions the backend does not have yet. Details: [docs/setup/02-FIREBASE-SETUP.md](docs/setup/02-FIREBASE-SETUP.md).

**Configuration names** (values never go in this repo):

- **Website (public, Vercel):** `NEXT_PUBLIC_FIREBASE_*`, `NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID`, `NEXT_PUBLIC_FIREBASE_VAPID_KEY`, `NEXT_PUBLIC_SPOTIFY_CLIENT_ID`. `NEXT_PUBLIC_USE_FIREBASE_EMULATORS` must be absent in production. `NEXT_PUBLIC_WALKIE_MEDIA_URL` is no longer used.
- **Functions `.env` (non-secret):** `APP_REGION`, `ALLOWED_ORIGINS`, `AUTH_WEB_API_KEY`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URIS`, `ENFORCE_APP_CHECK`.
- **Secret Manager:** `GOOGLE_ROUTES_API_KEY`, `VOICE_TURN`.

## Limits (browser platform)

Location sharing, live audio and spoken guidance work only while the page is open and visible; the room keeps the screen awake where the browser allows.

- There is no background GPS, no background or locked-screen voice, and no reliable fake-GPS detection.
- Push and autoplay are not guaranteed.
- Voice quality depends on the phone and the network; without TURN, voice on mobile data may not connect.
- Web guidance is not a native navigation app.

Details in [docs/DECISIONS.md](docs/DECISIONS.md).

## Checks for this round (UI Improve 2, 6 Dec 2026, local, not yet released)

**Run in this round (Node 22.23.5):**

- Backend `npm run typecheck` ✓.
- Backend `npm run build` ✓.
- Targeted source review of the backend contracts and Rules.

**NOT RUN, by the owner's decision to ship and test on phones:**

- website typecheck and build (Vercel builds it);
- shared, web and backend unit tests;
- emulator and Rules tests;
- browser or E2E tests;
- real-phone GPS, microphone, TURN and speech checks.

Some new test files were added or updated (`shared/rules.test.ts`, `src/features/navigation/voiceGuidance.test.ts`, `firebase/functions/test/commands.emulator.test.ts`) but they have not been executed.

**Previous round (owner-reported and earlier local runs, 6 Dec 2026):** website typecheck, shared and web tests, `next build`, and backend typecheck, build, unit and emulator tests passed for the first UI round. That evidence does not cover this round. Status: [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).
