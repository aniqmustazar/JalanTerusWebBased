# jalanTerus (web)

> **Status: Phase C — installed, built and automatically tested (typecheck, build, shared/backend tests, Firebase emulator Rules + command tests) on 5 December 2026. Manual browser, account and real-phone testing is still pending.** See [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md).
> Nothing in this folder has been executed. Follow the setup guides, then ask for the bounded check phase.

jalanTerus helps people travel together: a **convoy room** with one shared route, live member positions and fair votes for route changes; **Solo** navigation; **Co-Pilot** (one passenger proposes, the driver approves); **Emergency SOS** with a 5-second confirmation window; **Walkie Talkie** (hold to record · release to send); and **personal Spotify** for each person. The AI assistant is excluded from this release.

*Ringkasan (BM):* Aplikasi web untuk perjalanan berkumpulan — bilik konvoi, laluan dikongsi, undian, Co-Pilot, SOS, Walkie Talkie dan Spotify peribadi.

## Source vs output

- Original materials (read-only, untouched): `C:\Users\Asus\Desktop\hackathon\JalanTerus_beforeCombine`
- This application: `C:\Users\Asus\Desktop\hackathon\realappsJalanTerus`

## Folder map

```text
realappsJalanTerus/
  README.md, CLAUDE.md          start here; phase gates
  package.json                  website (Next.js) scripts — npm
  START-LOCAL.cmd               Windows launcher for the website (no install, no deploy)
  .env.example / .env.local     public browser config (placeholders)
  src/app/                      pages: /, /login, /onboarding, /solo, /convoy, /join/[code], /room/[roomId],
                                /copilot, /copilot/join, /copilot/[sessionId], /music, /music/callback, /settings
  src/features/                 auth, locations, navigation, rooms, voting, sos, walkie-talkie, copilot, music, notifications
  src/components/               AppShell + accessible UI primitives
  src/lib/                      config, Firebase init, error mapping, command repository
  shared/                       pure types, constants and business rules (+ tests) used by web and backend
  public/                       approved logo, icons, the single service worker (sw.js)
  firebase/                     firebase.json, database.rules.json, storage.rules
  firebase/functions/           trusted backend (callables, task queues, scheduled maintenance, Walkie media adapter)
  docs/                         setup guides, decisions, traceability, test guide, status
```

## Prerequisites (install yourself when ready)

- Node.js 22 LTS or newer, npm 10+
- Firebase CLI (`npm install -g firebase-tools`) — for the backend
- A Firebase project on the **Blaze** plan (Cloud Functions, Cloud Tasks, Scheduler need billing)
- Google Cloud Maps Platform keys (one browser key, one server key)
- Optional: Spotify developer app; a phone for real-device tests

## Setup reading order

1. [docs/setup/01-CONFIGURATION-CHECKLIST.md](docs/setup/01-CONFIGURATION-CHECKLIST.md) — every value and where it goes
2. [docs/setup/02-FIREBASE-SETUP.md](docs/setup/02-FIREBASE-SETUP.md) — Auth, RTDB, Storage, Functions, Tasks, FCM, App Check (filling `.env.local` alone is **not** enough)
3. [docs/setup/03-GOOGLE-MAPS-AND-KEY-RESTRICTIONS.md](docs/setup/03-GOOGLE-MAPS-AND-KEY-RESTRICTIONS.md)
4. [docs/setup/04-SPOTIFY-AND-WALKIE-TALKIE.md](docs/setup/04-SPOTIFY-AND-WALKIE-TALKIE.md)
5. [docs/MANUAL-UI-TEST-GUIDE.md](docs/MANUAL-UI-TEST-GUIDE.md) — later, after the check phase

Also: [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md), [docs/DECISIONS.md](docs/DECISIONS.md), [docs/REQUIREMENTS-TRACEABILITY.md](docs/REQUIREMENTS-TRACEABILITY.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATA-AND-STATE.md](docs/DATA-AND-STATE.md), [docs/SOURCE-MAP.md](docs/SOURCE-MAP.md).

## Run locally (after setup; commands for you to run)

```powershell
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus"
npm install          # first time only; creates package-lock.json — commit it
npm run dev          # or double-click START-LOCAL.cmd
```

Open **http://127.0.0.1:3000** (use `127.0.0.1`, not `localhost`, so Spotify callbacks match). Stop with **Ctrl+C**.

The website alone is not the whole app: the Firebase backend (functions, rules, task queues) must be deployed from `firebase/` — see the Firebase guide. Do not open HTML files directly; Next.js runs through Node/npm.

## Honest limits (browser platform)

Location sharing works only while the page is open and visible; there is no background GPS, no trustworthy fake-GPS detection, no guaranteed push or autoplay, and no Android Navigation SDK parity. Guidance is in-app, map-first foreground guidance from Google Routes data (manoeuvre arrows, distance to the next turn, follow/overview camera); there is no external navigation handoff. Details in [docs/DECISIONS.md](docs/DECISIONS.md).
