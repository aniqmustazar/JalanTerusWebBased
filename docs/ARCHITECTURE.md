# Architecture, contracts and security (output copy, adapted)

Adapted from the web system design (`system design web based/02–05`) with the owner's changes (AI excluded, live WebRTC room audio since 6 Dec 2026 — previously release-to-send clips — personal Spotify, email/password auth, revised SOS).

## 1. Components

```mermaid
flowchart TD
  B[Browser / PWA - Next.js on Vercel] -->|Firebase Auth| A[Firebase Authentication]
  B -->|callables: profile rooms routes voting copilot sos walkie spotify| F[Cloud Functions asia-southeast1]
  B -->|own location + presence + push token writes| D[(Realtime Database)]
  D -->|scoped listeners| B
  B -->|Bearer ID token: POST/GET clip| W[walkieMedia HTTP function]
  W --> S[(Private Cloud Storage walkie/room/clip)]
  F --> D
  F --> T[Cloud Tasks: finalizeVoteTask, expireAwaitingHostTask, retryRouteTask]
  T --> F
  M[Scheduler: maintenance every 5 min] --> F
  F --> G[Google Places New + Routes API - server key in Secret Manager]
  F --> P[FCM HTTP v1]
  P --> B
  F --> SP[Spotify Accounts + Web API - per-user tokens]
  B --> MJ[Maps JavaScript + Places New - browser key]
```

Vercel serves only the website. There are **no** Next.js route handlers implementing business rules.

## 2. Callable contracts (`{ action, ... }`)

All callables: verified Firebase ID token; identity = `auth.uid`; zod-validated input; stable `details.reason` on errors (`shared/errors.ts`); per-user rate limits; App Check optional (`ENFORCE_APP_CHECK`). Room/Co-Pilot/SOS/voice commands also require a username profile and (for password accounts) a verified email.

| Callable | Actions | Authority checks |
| --- | --- | --- |
| `profile` | claimUsername | signed in; atomic `usernames/{normalized}` reservation |
| `rooms` | createRoom (idempotent requestId), updateSettings, getInvite, findNearby, requestJoin, approveJoin, declineJoin, acceptAll, leave, rejoin, end | fix fresh/accurate; proximity; entry mode; host for host actions; verified for rejoin |
| `routes` | setInitialRoute (host, version 0→1), personalRoute (no storage) | host + active; place verified via Places |
| `voting` | startVote, castVote, endVote (free only, host), resolveInconclusive (host, before expiry), retryApply (host, version check) | lazy reconcile of active round first; transactions on meta/round |
| `copilot` | create (one live session per driver; reports `existing`), getToken (driver), join (atomic single-use), setRoute (driver, base version), edit (driver or current passenger, direct — no approval; planned from `driverFix`), leave, remove, end | session roles only; convoy membership never consulted |
| `sos` | create (idempotent client id; outbox notifications), updateDetails (sender, active), respond, end (sender / host+confirm) | active member |
| `walkie` | admit, setVoice (host) | effective permission `canSendWalkie` |
| `spotify` | exchange, status, disconnect, playlists, playlistItems, playback, control | caller's own tokens only; fixed endpoints; ID/URI regex |

HTTP `walkieMedia` (`POST ?roomId` upload, `GET ?roomId&clipId` download): Bearer ID token verified with revocation check; active participant of an active room; send permission re-checked at admission, after upload (finalization) and before metadata publication; byte limits; magic-byte sniffing (WebM/Ogg/MP4) not trusting declared type; per-user rate limits; exact-origin CORS (`ALLOWED_ORIGINS`); `Cache-Control: private, no-store`; expired clips 410.

## 3. Durable time

- `startVote` stores `expiresAt` and enqueues `finalizeVoteTask` (task id dedupes). `castVote` rejects at/after `expiresAt` inside the round transaction — task lateness never extends a vote.
- Every voting command first reconciles the active round (lazy finalization); `maintenance` reconciles every 5 minutes as a backstop when all browsers are closed and a task was lost.
- Awaiting Host → Kept at `awaitingHostExpiresAt` (task + lazy + sweep).
- Route apply: lease on the round, provider call outside any transaction, publish by transaction on `meta.routeVersion == baseRouteVersion`, then write route; failure → Apply Failed + `retryRouteTask` with backoff (max 3 automatic) + host retry; obsolete when the version moved.
- Browser countdowns use `.info/serverTimeOffset` and are display only.

## 4. Security model

- RTDB Rules (`firebase/database.rules.json`): deny by default; room subtrees readable only by `participants/{auth.uid}.status == 'active'`; own participation and own join request readable; join requests readable by the active host; client writes only to own `locations` (validated fields, `ts == now`, active, room active), own `presence`, own `pushTokens`. Everything else backend-only. Private paths (`discoveryIndex`, `roomCodes`, `roomInvites`, `roomPrivate`, `usernames`, `privateSpotify`, `rateLimits`, `createRequests`, `copilotByDriver`, `copilotSessions/*/joinToken`) have no client access.
- Storage Rules: deny all. Storage Rules cannot query RTDB membership, so all media goes through `walkieMedia`.
- Admin SDK bypasses Rules, so every callable re-checks auth, schema, state, role, idempotency and rate limits.
- Tokens: invite and Co-Pilot tokens are cryptographic (32/24 random bytes), carried in URL fragments (never sent to servers/referrers), removed from the address bar after reading. `Referrer-Policy: no-referrer`.
- Provider adapters use fixed endpoints and validated IDs — no arbitrary URL proxying.
- Logs (`logSafe`) never include tokens, precise coordinates or provider bodies.
- Managed function identity for the Admin SDK; no service-account key files.
- No analytics, no location history (latest position only).

## 5. Known residual risks

- GPS spoofing defeats the 100 m rule (honest-client control only).
- Already downloaded audio/data cannot be recalled after revocation.
- FCM delivery and autoplay are best effort.
- `writeIfRoomActive` narrows but cannot fully eliminate a race with room deletion; the sweep and re-check remove residue.
- Spotify Development Mode limits real users to ≤5 allowlisted accounts.
