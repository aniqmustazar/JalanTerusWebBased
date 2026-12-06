# jalanTerus (web)

**Live site:** https://jalan-terus-web-based.vercel.app

jalanTerus helps people travel together on the web:

- **Convoy rooms** — one shared route, live member positions on a full-screen map, fair timed votes for route changes, and a room that expires on a date the host chooses.
- **Solo** — your own route with optional stops; drive leg by leg and pick which stop is next.
- **Co-Pilot** — one passenger in your vehicle scans a single-use QR and changes the destination and stops **directly**; both screens update together.
- **Emergency SOS** — a 5-second confirmation, then the whole convoy is alerted; others can mark Seen or I Will Help (which routes them to you).
- **Walkie Talkie** — hold to record · release to send (never a live call).
- **Music** — personal only; the host never controls anyone's music (in-room music sheet currently shows *Coming soon*).

The AI assistant is not part of this release. *Ringkasan (BM):* aplikasi web perjalanan berkumpulan — bilik konvoi, laluan dikongsi, undian bermasa, Co-Pilot, SOS, Walkie Talkie.

Status and history: [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).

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
# terminal 2 — website wired to those emulators (amber "LOCAL EMULATOR" badge at the bottom)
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

## Navigation, stops and voting

- Navigation always routes **one leg** at a time: to the selected stop, or to the destination. Swipe or tap ‹ › in the bottom card to choose another leg; skipped stops stay in the list.
- A stop counts as **reached** only after two consecutive fresh, accurate GPS fixes within 30 m while on the route. It then disappears and guidance continues to the next stop after it. In Co-Pilot only the driver's phone can complete a stop; in a convoy each member's reached stops are personal.
- Votes are always **timed** (15–120 s, default 30). Hosts propose and vote like everyone and can **End Voting** early; the result shows the counts and the new route version.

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

From `firebase/`, in this order: `firebase deploy --only database` (Rules) → `firebase deploy --only functions` → push the website so Vercel builds it. Rules first keeps old clients safe; the website last so it never calls actions the backend does not have yet. Details: [docs/setup/02-FIREBASE-SETUP.md](docs/setup/02-FIREBASE-SETUP.md).

## Limits (browser platform)

Location sharing works only while the page is open and visible (the room keeps the screen awake while sharing where the browser allows). There is no background GPS, no reliable fake-GPS detection, no guaranteed push or autoplay, and no voice turn-by-turn. Details in [docs/DECISIONS.md](docs/DECISIONS.md).

## Latest local validation (6 Dec 2026, Node 22.23.5, Java 21)

Website typecheck, `test:shared` (58), `test:web` (43), `next build`; backend typecheck, build, unit tests (70) and `test:emulator` (48) all passed. The failing browser actions (leg selection, End Voting) were reproduced against the local emulators and pass there; they failed only because the website was talking to the older deployed backend. Real-phone checks are still pending — see [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).
