# PRD v1.1 adaptation register (output copy)

The original PRD is preserved unchanged next to this file (`JalanTerus-PRD-v1.1-original.md`). This register records every authorized change for this release. Details and rationale: `../DECISIONS.md`; per-requirement mapping: `../REQUIREMENTS-TRACEABILITY.md`.

| PRD item | Change | Authority |
| --- | --- | --- |
| §1/§4 platform Android | Web app (Next.js on Vercel) + Firebase backend | Owner (StackWebApps, master prompt) |
| AI-01..AI-09, AT-17/18/37, AI parts of VOICE-04, UX-01, AT-22, AT-26 | **Excluded** from this release | Owner (master prompt §6.1) |
| VOICE-01 group call without push-to-talk; AT-21 | **Replaced** by Walkie Talkie: hold to record · release to send; join muted; queued delivery | Owner (§6.2) |
| §9 "Do not record Walkie-Talkie audio" | **Privacy exception**: only capture while held + short-lived private delivery (TTL ≈5 min); no archive/history/replay/public URLs | Owner (§6.2) |
| MUSIC-01..06, AT-19/20/38, permission matrix row "Edit shared Spotify playlist" | **Replaced** by personal Spotify; host has no music authority; no shared playback | Owner (§6.3) |
| ROOM-11 Google only; AT-32 | Google **and** email/password with username, email verification, reset, account linking | Owner (§6.4) |
| SOS-01 type at activation; AT-23 | 5-second confirmation window; no auto-send; incident without category; optional details after activation; idempotent client id | Owner (§7, Khai branch) |
| SOS-09 live position | Production freshness default 60 s (branch 2 min was demo-only) | Engineering default |
| ROOM-10 mock-location rejection; AT-31 mock step | Not possible in browsers — declared gap | StackWebApps §4 |
| NAV-01/03 Navigation SDK | Foreground web guidance from Routes steps + labelled external handoff; parity gap recorded | StackWebApps §4 |
| SOS-07 Android notifications | FCM Web + one service worker; browser/iOS limits | StackWebApps §12 |
| ROOM-01 App Links | HTTPS `/join/{code}#invite={token}` | CC-03 |
| ROOM-03 | Added host **Decline** for pending requests (U-20) | Engineering choice |
