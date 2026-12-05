# JalanTerus: Web Application Stack and AI Development Guide

| Field | Value |
| --- | --- |
| Document | StackWebApps.md |
| Version | 1.0 |
| Prepared | 4 December 2026, Asia/Kuala_Lumpur |
| Product reference | [JalanTerus-PRD.md](JalanTerus-PRD.md), version 1.1, revised 3 December 2026 |
| New platform | Responsive web application with optional PWA installation |
| Web deployment | Vercel |
| Trusted application backend | Firebase/Google Cloud services, deployed separately from Vercel |
| Intended readers | Developers, designers, testers, and AI coding assistants |
| Status | Recommended implementation baseline; integration spikes and browser compatibility checks remain required |

## 1. Purpose and source of truth

This document adapts JalanTerus from the Android stack to a web application that users can open through a Vercel URL. It preserves the PRD's room, route-decision, Co-Pilot, AI, music, voice, privacy, and SOS rules, including version 1.1's adopted working defaults.

The owner has explicitly requested the platform change. Therefore, use this file for the web technical approach instead of the native Android Stack.md. Keep the PRD for product behaviour and use the adaptation register in Section 4 wherever it references Android-only mechanisms. The PRD itself has not been edited by creating this file.

The two pasted texts are suggestions, not additional requirements. This guide does not adopt their claims that every native feature works equally well in a browser or that putting any API key in Vercel settings makes it private.

Suggested folder paths, function names, and schemas below are implementation recommendations, not existing application code. Do not claim that a feature is implemented merely because this guide describes it.

## 2. Recommended stack

**Build a Next.js App Router application using React, TypeScript, and Tailwind CSS. Deploy it to Vercel. Keep Firebase Authentication, Realtime Database, TypeScript Cloud Functions, and Cloud Tasks as the single trusted backend.**

Use Google Maps JavaScript API and Places for web maps/search, Google Routes API for canonical route calculation, browser geolocation for active-page positions, ILMU runtime APIs for the assistant, and the PRD's own-account Spotify fallback as the working music design. Add LiveKit browser audio only if the optional Walkie-Talkie feature is included.

### 2.1 Stack table

| Area | Recommended technology | Responsibility |
| --- | --- | --- |
| Framework | Next.js App Router + React | Routes, page shell, responsive web UI, and web deployment structure |
| Language | TypeScript | Shared application types and backend code |
| Styling | Tailwind CSS | Mobile-first screens, large action buttons, room panels, voting cards, and SOS states |
| Client state | React hooks/context plus repository hooks | Authentication context, local UI state, and scoped RTDB subscriptions |
| Validation | Zod or an equivalent small schema validator | Validate command payloads on the trusted backend; reuse suitable schemas in the client |
| Hosting | Vercel | Serve the Next.js site, HTTPS entry points, assets, and configured web routes |
| Installable experience | Web app manifest + one coordinated service worker | Home-screen installation where supported, app shell, and web push integration |
| Maps | Google Maps JavaScript API with @vis.gl/react-google-maps | Render the map, markers, canonical polyline, and relevant map interactions |
| Place search | Places API (New) through supported Maps JavaScript services | Search/autocomplete and place identity; backend Places requests for AI grounding |
| Shared route calculation | Google Routes API from Cloud Functions | Calculate an authorized canonical route, ordered stops, ETA, and display geometry |
| Location | Browser Geolocation API | Get current positions while the page is active, visible, and permitted |
| Authentication | Firebase Authentication with Google Sign-In | Preserve stable Google-account user IDs as required by ROOM-11 |
| Shared database | Firebase Realtime Database, RTDB | Membership, participation, presence, locations, routes, rounds, Co-Pilot, and incidents |
| Application authority | Cloud Functions for Firebase, TypeScript/Node | Permission checks, commands, route publication, and protected provider calls |
| Durable timed work | Cloud Tasks/task queue functions | Vote closure, host-fallback expiry, retry-safe route work, and lifecycle cleanup |
| Generated speech storage | Private Cloud Storage for Firebase | Store one generated AI audio object per message and delete it with the room |
| SOS push | Firebase Cloud Messaging for Web | Supported-browser registration tokens, foreground handling, and background notification attempts |
| AI | ILMU runtime text, speech-to-text, and text-to-speech APIs | Preference collection, grounded recommendations, and shared speech |
| Music baseline | Spotify Web API + links to the listener's own Spotify player | Host-controlled playlist/metadata; each listener uses their own account under MUSIC-06 |
| Optional browser music | Spotify Web Playback SDK | Only if a separately validated in-browser playback experience is needed |
| QR generation | qrcode | Generate a QR image encoding the single-use Co-Pilot join URL |
| QR scanning | @zxing/browser | Browser camera scanning, with client-side lifecycle cleanup |
| Optional Walkie-Talkie | LiveKit Cloud + livekit-client + @livekit/components-react | Managed group audio, active speakers, and enforced publishing permissions |
| Testing | Firebase Emulator Suite, TypeScript business-rule tests, browser/device tests | Validate permissions, shared-state correctness, and actual web capabilities |

Start with RTDB as the shared database. Do not automatically add Firestore, a custom WebSocket service, Redux, another backend framework, or a self-hosted media server. Add a dependency when a real feature needs it.

References: [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs), [create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app), [React Maps codelab](https://developers.google.com/codelabs/maps-platform/maps-platform-101-react-js), [Firebase database comparison](https://firebase.google.com/docs/database/rtdb-vs-firestore).

## 3. What Vercel hosts, and what it does not own

Deployment to Vercel means the website is served from Vercel. It does not require moving every database, queue, identity service, or media component into Vercel.

| Component | Deployment home | Authority |
| --- | --- | --- |
| Next.js pages, assets, client components, and manifest | Vercel | Presentation and web entry points |
| Optional thin Next.js route handlers | Vercel | Only their explicitly assigned job; no second voting implementation |
| Firebase Auth | Firebase | Identity |
| RTDB and its Security Rules | Firebase | Shared state and client access enforcement |
| Business commands and provider adapters | Cloud Functions | Trusted application decisions |
| Queue workers and delayed finalization | Cloud Tasks + Cloud Functions | Durable, retry-safe timed work |
| Generated AI speech objects | Private Cloud Storage | Controlled media storage |
| Push delivery | FCM/Web Push | Notification attempts on supported clients |
| Optional group audio | LiveKit Cloud | Audio transport with backend-issued participant permissions |
| Maps, routes, ILMU, and Spotify | Respective providers | Provider-specific capabilities and account entitlements |

Do not store room state or vote deadlines only in a Vercel function's memory. Do not start a request, sleep for 30 seconds, and assume the process will remain the authority. This design does not depend on a custom Vercel WebSocket server; current platform capabilities and limits must be checked if one is later introduced. [Vercel WebSocket documentation](https://vercel.com/docs/functions/websockets)

```mermaid
flowchart TD
    Browser[Browser or installed PWA] --> Site[Next.js website on Vercel]
    Browser --> Auth[Firebase Authentication]
    Browser -->|Authenticated commands| Functions[Cloud Functions]
    Browser -->|Permitted own location and presence writes| DB[Realtime Database]
    DB -->|Scoped live subscriptions| Browser
    Functions -->|Authorize and publish| DB
    Functions --> Tasks[Cloud Tasks]
    Tasks -->|Idempotent scheduled work| Functions
    Functions --> Providers[Routes, Places, ILMU, Spotify]
    Functions --> Audio[Private generated speech storage]
    Functions --> Push[FCM Web Push]
    Push --> Browser
    Browser --> Maps[Maps JavaScript API]
    Browser --> Voice[Optional LiveKit audio room]
```

## 4. Native-to-web adaptation register

This register identifies platform changes explicitly. A working map, PWA installation, or live URL is not evidence of full native navigation parity.

| PRD/native mechanism | Web replacement | Requirement or limitation |
| --- | --- | --- |
| Android/Kotlin/Compose application | Next.js/React/TypeScript website | Explicitly requested platform migration; no APK or Android Studio project is required for this deliverable. |
| Android Navigation SDK | Maps JavaScript API, canonical route geometry, route details, foreground location, and custom web guidance | A browser map does not provide the native Navigation SDK. NAV-01/NAV-03 guidance parity requires a prototype and acceptance. |
| Android foreground location service | Geolocation watchPosition in the active page | No native-style locked-screen/background tracking guarantee. The 3-5-second aim is foreground best-effort only. |
| Android App Links/custom scheme | HTTPS routes such as /join/{roomCode} | A link can open the website without installing anything. PWA installation is optional. Keep proximity and approval checks. |
| Android Google sign-in integration | Firebase Google Sign-In for Web | Stable identity remains required. Test popups/redirects, mobile browsers, and production auth domains. |
| Android mock-location flag | No equivalent trusted browser geolocation field | Preserve freshness/accuracy/distance checks, but do not claim Android mock-location rejection or spoof-proof proximity in a browser. |
| Native QR scanner | Browser camera scanner | Require HTTPS and permission; release the camera after use. A scanner is not session authorization. |
| Android FCM handling | FCM Web SDK + registered service worker + VAPID configuration | Browser and installation requirements apply. SOS push remains a tested capability gate. |
| Android App Remote | Spotify Web API plus own-account Spotify links; optional Web Playback SDK | Keep MUSIC-06's working fallback and its pending product acceptance. Do not imply host audio broadcasting. |
| Native audio playback/recording | Browser media capture and playback | Require appropriate user activation, supported formats, and microphone permission. Keep text/buttons and muted participation. |

### 4.1 Browser compatibility contract

The working target is current Android Chrome in a visible tab, plus desktop Chrome/Edge for demonstrations. Test iPhone Safari foreground use separately and installed Home Screen behaviour where push is required. Do not promise all browsers are equivalent before device testing.

W3C Geolocation limits updates to fully active, visible documents. Installing a PWA or adding a service worker does not create an Android foreground service. Show last-updated timestamps and stale state instead of pretending a hidden or suspended page remains live. [Geolocation specification](https://www.w3.org/TR/geolocation/)

A user-initiated Screen Wake Lock may help keep the trip screen visible where supported; it is optional and can be released. It does not solve background tracking. [Screen Wake Lock](https://www.w3.org/TR/screen-wake-lock/)

For Web Push on iPhone/iPad, WebKit documents Home Screen web apps and direct user interaction for permission. An ordinary Safari tab is not the same installed-push environment. [WebKit Web Push guidance](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

If external navigation is offered as a fallback, label that handoff: leaving the website may suspend location sharing, and it is not completed in-app navigation. Get acceptance of the changed experience before marking NAV requirements complete.

## 5. Project structure and client/server boundaries

Use one Next.js application with a small Firebase functions directory. A proposed layout is:

```text
JalanTerus/
  src/
    app/
      layout.tsx
      page.tsx
      manifest.ts
      login/page.tsx
      solo/page.tsx
      room/[roomId]/page.tsx
      join/[roomCode]/page.tsx
      copilot/[sessionId]/page.tsx
      copilot/join/page.tsx
    components/
      map/
      room/
      voting/
      copilot/
      assistant/
      sos/
    hooks/                 Browser and repository hooks
    lib/
      firebase/            Browser SDK initialization and adapters
      repositories/        Room, route, vote, AI, Co-Pilot, and SOS access
      schemas/             Shared validation definitions where appropriate
      types/               Shared application models
  public/
    icons/
    sw.js                  Coordinated PWA/messaging worker, if used
  functions/
    src/
      commands/
      jobs/
      providers/
    test/
  database.rules.json
  storage.rules
  firebase.json
  .env.example
  .gitignore
  JalanTerus-PRD.md
  StackWebApps.md
```

The paths are illustrative, not an instruction to create empty folders or override an existing repository structure.

### Rendering rules

- Maps, GPS, camera, microphone, Firebase browser Auth, RTDB listeners, and browser media run in Client Components.
- Access window, navigator, media devices, and the Maps loader only in a browser lifecycle, not during server rendering.
- Initialize each SDK once per intended app instance; clean up listeners, watches, media tracks, and room connections on exit.
- Server-render public shells where useful. Load private trip data through authorized access; never prerender or publicly cache a user's live room.
- Keep repository hooks between UI and Firebase. Components render state and submit commands; they do not decide authoritative vote outcomes.
- UI-only state belongs in React. RTDB is the shared-state authority; avoid keeping a second independently editable copy of canonical route state.
- Use one package manager and a committed lockfile. Resolve compatible stable versions at setup rather than copying stale sample package files.

## 6. Public configuration, secrets, and a public GitHub repository

A public source repository can support a working Vercel deployment without committing private credentials. A clone still requires its own configuration and service access. Keeping the repository public does not make the app's database public.

### 6.1 Placement matrix

| Value | Browser-visible? | Where to configure it |
| --- | --- | --- |
| Firebase Web app configuration, including its Firebase API key | Yes, identification by design | Browser configuration; enforce access through Auth and Rules |
| Google Maps JavaScript browser key | Yes | Separate key restricted to allowed websites and required browser APIs |
| Maps map ID, Firebase project ID/database URL, function region | Yes | Browser configuration |
| Web Push public VAPID key | Yes | Browser notification configuration; public half only |
| Spotify client ID | Can be public | Only where needed by the selected OAuth flow |
| LiveKit server URL | Can be public | Browser connection configuration |
| ILMU API key | No | Backend secret configuration in Cloud Functions |
| Routes/Places server credentials | No | Backend executing those service requests |
| Firebase Admin credentials | No | Managed backend identity; do not place a service-account private key in the frontend |
| Spotify client secret, if the selected flow uses one | No | Backend only |
| Spotify access/refresh tokens | Not room-shareable | Secure per-user authorization design; never shared with other room members |
| LiveKit administrative secret | No | Backend only; issue limited participant tokens |

Next.js bundles NEXT_PUBLIC_* values into browser code. A Vercel environment variable with that prefix is not private. Firebase's client key identifies the project and does not itself grant database access. [Next.js environment variables](https://nextjs.org/docs/app/guides/environment-variables), [Firebase API key guidance](https://firebase.google.com/docs/projects/api-keys)

### 6.2 Example browser configuration

An .env.example can contain placeholders such as these, with no real values:

```dotenv
NEXT_PUBLIC_APP_URL=https://YOUR_PROJECT.vercel.app
NEXT_PUBLIC_FIREBASE_API_KEY=YOUR_FIREBASE_CLIENT_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=YOUR_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID=YOUR_PROJECT_ID
NEXT_PUBLIC_FIREBASE_DATABASE_URL=YOUR_RTDB_URL
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=YOUR_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=YOUR_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID=YOUR_WEB_APP_ID
NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION=asia-southeast1
NEXT_PUBLIC_GOOGLE_MAPS_API_KEY=YOUR_RESTRICTED_BROWSER_MAPS_KEY
NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID=YOUR_MAP_ID
NEXT_PUBLIC_WEB_PUSH_VAPID_KEY=YOUR_PUBLIC_VAPID_KEY
```

These names are a suggested contract. Add Spotify/LiveKit public identifiers only when the corresponding feature needs them. Configuration used by a service worker must also be public-safe; browser-only environment injection does not automatically configure a static worker script.

Store actual local values in gitignored files. Commit .env.example, source, rules, and setup instructions. Do not commit secrets or service-account keys.

Vercel settings configure the Next.js deployment. They do not automatically populate Cloud Functions secrets: configure ILMU and other backend secrets in the Firebase/Google Cloud environment that runs those requests. Use separate development/preview and production configuration. [Cloud Functions environment and secrets](https://firebase.google.com/docs/functions/config-env)

### 6.3 Protect the endpoints as well as the keys

Require authentication, validate input schemas, enforce room participation/roles, constrain expensive requests, and rate-limit discovery and provider calls. CORS is not authorization. Never turn a backend endpoint into an unrestricted proxy that accepts arbitrary provider URLs, model names, or claimed host identities from the browser.

## 7. Preserve the PRD v1.1 business rules

The following is an implementation checklist, not a replacement for the full PRD.

### 7.1 Rooms and identity

- Google Sign-In through Firebase Auth is required before room or Co-Pilot actions (ROOM-11).
- First join requires reported distance at most 100 metres, fixes no older than 30 seconds, and reported accuracy of 50 metres or better (ROOM-02/ROOM-10). Use browser-available fields; native mock flags are a declared gap.
- Discovery is a backend-only lookup within about 200 metres. Return room name/code and host display name, never host coordinates (ROOM-07).
- Approval, Accept All, invitation settings, verified rejoin, and room-specific verification remain unchanged.
- Track verified membership, Active/Left participation, and connection presence separately. A leaver loses live reads until rejoining; verification remains (ROOM-05/ROOM-12).
- Host departure does not end a room or transfer host authority. Show host offline and keep host-only actions unavailable (ROOM-09).
- End Room or 24 hours without qualifying presence/location activity ends the room and deletes its shared data, including verification, AI text/audio, and incidents (ROOM-08).

### 7.2 Routes and votes

- The host sets the first route directly; later changes use proposals (VOTE-10).
- Any participating member can propose. Member-created proposals record the proposer's Accept vote; AI proposals do not auto-vote for anyone (VOTE-01/AI-07).
- Freeze the electorate. Each eligible person has one final accepted vote. Leaving/disconnecting does not invalidate it; late arrivals wait for the next round (VOTE-02 through VOTE-04).
- The proposer chooses Timed or Free Control and 15-120 seconds; default 30 seconds. All rounds expire. Only the host closes Free Control early (VOTE-05/VOTE-06).
- Most valid votes wins, with no absolute-majority quota. Three Accept, two Reject, three absent out of eight eligible members approves (VOTE-07).
- Host fallback is only for an inconclusive outcome. Awaiting Host expires to Kept after 2 minutes (VOTE-08/VOTE-12).
- Only Open or Awaiting Host constitutes the PRD's active round; reject competing proposals with a busy response (VOTE-11).
- Applying, Applied, and Apply Failed are separate from approval. Retry without another vote. An obsolete retry must not overwrite a newer route version (VOTE-13 and D-05).

### 7.3 Co-Pilot

- Separate session started from Solo; at most one passenger.
- QR contains a single-use backend-validated join token claimed atomically. Used-token screenshots cannot claim again. Issue a new token when the slot becomes free (CP-07).
- A network interruption keeps the slot. Explicit leave/removal/end revokes access; subsequent connection requires a fresh QR scan (CP-05 through CP-08).
- The driver must tap Approve for a proposed navigation change. Room membership and host authority do not substitute for session authorization.

### 7.4 AI, music, voice, and SOS

- Ask destination category before preferences. Ground each recommendation to a real place and submit one ordinary route vote (AI-02/AI-05/AI-09).
- Generate speech once per AI message; distribute text and the authorized audio reference. Individual clients choose whether to play it. It must work without Walkie-Talkie (AI-08).
- Only the host changes shared playlist/playback. MUSIC-06's working fallback uses each member's own Spotify account/player plus host metadata; acceptance after the Spotify spike remains outstanding.
- Walkie-Talkie is optional. Mute All blocks self-unmute; voting/AI permits speaking temporarily without opening microphones. Restore prior settings after all applicable overlapping sessions finish.
- Multiple SOS incidents can remain active independently. Each has its own identity, activation location, status, and responses. Show live sender location when available (SOS-08/SOS-09).
- One logical notification attempt per incident/member; avoid duplicate notification jobs. No automatic repeat-alert loop in v1.
- Seen, I Will Help, map navigation, and popup dismissal do not resolve SOS. Sender/host resolution rules remain; sender leaving does not end an incident (SOS-05/SOS-10).
- Keep only the latest location, delete room data on room end, and do not record group calls.

## 8. Trusted backend, state, and delayed work

### 8.1 One authoritative backend

Firebase callable functions or equivalent authenticated Cloud Functions handlers should implement commands. A Firebase SDK request must still validate identity, participation, payload, role, and state on the backend. Never trust browser-supplied vote totals or a claimed host ID.

Proposed logical operations:

| Area | Operations | Trusted responsibility |
| --- | --- | --- |
| Room | createRoom, discoverRooms, requestJoin, approveJoin, acceptAll, leaveRoom, rejoinRoom, endRoom | Proximity, approval, participation, privacy, cleanup |
| Voting | startVote, castVote, endVote, finalizeVote, decideFallback | Snapshot eligibility, immutable vote, deadline, tally, host permission |
| Routes | applyApprovedRoute, retryRoute | Provider calculation, version check, once-only publication |
| Co-Pilot | createSession, claimToken, proposeChange, approveChange, leaveSession, removeCopilot, endSession | Single slot, single-use credential, driver tap, revocation |
| AI | submitPreference, recommendPlace, generateSpeech | Provider access, grounding, AI proposal source, per-message audio |
| SOS | createSOS, respondSOS, endSOS | Incident lifecycle, sender/host authority, notification job |
| Voice | issueVoiceToken, setSpeakingPermissions | Participant permissions and host restrictions |

Names describe your application API; they are not built-in Firebase methods or a requirement for one deployment per operation.

### 8.2 Direct database writes

Allow narrow authenticated own-location/presence writes through RTDB Security Rules. Do not invoke an expensive function for each position update. Votes, role assignments, verified membership, approved routes, and SOS resolution are backend-owned writes.

Rules must distinguish verified membership from current Active participation. The discovery index and raw join credentials are not public data. Listener paths should subscribe to needed room branches, not all rooms or a large history.

Suggested logical state includes:

```text
rooms/{roomId}/meta
rooms/{roomId}/verifiedMembers/{uid}
rooms/{roomId}/participation/{uid}
rooms/{roomId}/presence/{uid}
rooms/{roomId}/locations/{uid}
rooms/{roomId}/route
rooms/{roomId}/rounds/{roundId}/eligibleVoters/{uid}
rooms/{roomId}/rounds/{roundId}/votes/{uid}
rooms/{roomId}/sos/{incidentId}
rooms/{roomId}/sosResponses/{incidentId}/{uid}
rooms/{roomId}/aiSessions/{sessionId}
rooms/{roomId}/music
rooms/{roomId}/voice

privateDiscovery/{roomId}       Backend-only geospatial index
privateCopilotTokens/{tokenId}  Backend-only join-token records
copilotSessions/{sessionId}     Authorized session state
privatePushTokens/{uid}        Token registration with user ownership
```

Paths are proposed. Validate rules and transaction boundaries before using them. Keep tokens out of room-readable state. After claiming a Co-Pilot URL, remove its credential from the address bar/history where possible and avoid logging it in analytics or referrers.

### 8.3 Deadlines and idempotency

On opening a vote, store a backend-controlled expiresAt and schedule finalization. The browser countdown is presentation only. Reject late submissions even if the worker runs late. A retry or repeated worker must not count a vote or publish a route twice.

Schedule or reconcile Awaiting Host's 2-minute expiry, route retries, and room inactivity cleanup as well. Workers must recheck current room state, activity timestamp, and route version. A delayed job for an ended/deleted room must not recreate its data. Any command encountering an expired round can safely reconcile it using the same finalization logic.

Cloud Tasks may dispatch late or more than once. Its dispatch time is not the vote-validity clock. Do not use an open tab, window.setTimeout, or an in-memory Vercel process as the only expiry mechanism. [Firebase task queues](https://firebase.google.com/docs/functions/task-functions), [Cloud Tasks execution considerations](https://docs.cloud.google.com/tasks/docs/common-pitfalls)

Use RTDB transactions or another appropriate atomic guard for the single passenger slot, first vote, round finalization, and shared route publication. [RTDB transactions](https://firebase.google.com/docs/database/web/read-and-write)

## 9. Maps, canonical routes, and browser positions

### 9.1 Canonical route

Preserve NAV-05: route ID/version, host's latest valid origin at application time, destination, ordered stops, display polyline, and ETA. Car and motorcycle remain intended modes, subject to provider support in Malaysia.

Compute the canonical route on the backend after authorized initial setup or approval, then publish its version and geometry. Every device displays it. Local guidance may differ because of position and road conditions, as already acknowledged by NAV-05.

Do not recalculate the shared route for every GPS update. Individual return-to-convoy, personal routing, or SOS navigation cannot overwrite the room route. Use route-version checks before applying a delayed calculation.

### 9.2 Web maps and routes integration

Use @vis.gl/react-google-maps for browser map integration, Places (New) for search, and a backend Routes adapter for shared calculations. If client-only route previews are later needed, Google documents the Maps JavaScript Routes library's Route/RouteMatrix classes; avoid starting from legacy DirectionsService tutorials by default. Never expose a private REST credential by calling a protected server endpoint directly from browser code. [Maps JavaScript Routes overview](https://developers.google.com/maps/documentation/javascript/routes/overview)

Show route details and progress only to the extent actually implemented and tested. A moving marker or spoken route summary is not a full turn-by-turn engine. Validate remaining distance, step advancement, off-route behaviour, route refresh, and instructions before claiming a navigation requirement complete. [Google products by platform](https://developers.google.com/maps/apis-by-platform)

### 9.3 Position handling

Call watchPosition after a user starts location sharing and grants permission. Handle accuracy, timestamp, errors, and nullable heading. A timer can throttle accepted updates but cannot manufacture fresh fixes. Publish a new fix only when it exists; retain last-known values with clear timestamps.

Handle visibility changes and reconnection honestly. GPS staleness, RTDB network presence, Active/Left participation, and verified membership are different states. Hiding the tab must not erase eligibility or release a Co-Pilot slot.

## 10. ILMU, shared speech, and media storage

Recommended assistant flow:

```text
User enters text or records a short utterance
  -> Authenticated backend validates request
  -> Speech-to-text when needed
  -> ILMU gathers category and preferences
  -> Places resolves a genuine routable recommendation
  -> Backend publishes text and generates speech once per message
  -> Authorized clients retrieve audio and choose to play it
  -> Recommendation becomes one AI-sourced route proposal
  -> No automatic vote; the ordinary voting system decides
```

Use the ILMU runtime API, not a coding-tool subscription as a substitute for runtime authorization. Validate English/Malay, models, audio formats, latency, and account access. Keep provider keys in Cloud Functions secrets. [ILMU overview](https://docs.ilmu.ai/docs/getting-started/overview), [speech to text](https://docs.ilmu.ai/docs/api/speech-to-text), [text to speech](https://docs.ilmu.ai/docs/api/text-to-speech)

Record only short user-initiated utterances. Detect supported MediaRecorder formats instead of assuming one codec works across browsers; validate MIME type/size on the backend and convert only where necessary. Do not retain raw microphone recordings as a side effect of speech recognition. Keep typed interaction available. [MediaStream Recording](https://www.w3.org/TR/mediastream-recording/)

Store generated TTS audio once under a room/message identity in private Cloud Storage. Access must be checked against current room participation, through enforced storage access or an authenticated retrieval endpoint. Avoid long-lived public download links that remain usable after a member leaves. Do not put base64 audio in RTDB.

The exact Storage authorization mechanism must be tested; a custom JSON claim or a public file URL is not sufficient proof. Revoke future retrieval on leave/end, delete speech with the room, and clear app-held media on logout/leave. Already downloaded information cannot be made unseen by revocation. [Cloud Storage rules](https://firebase.google.com/docs/storage/security)

Shared AI audio uses device playback and does not depend on a group call. Provide Enable Audio/Play controls for browser activation requirements and a mute-AI option. Do not silently mark a blocked autoplay attempt as heard.

## 11. Spotify and optional Walkie-Talkie

### 11.1 Music working design

Use the PRD's adopted MUSIC-06 fallback: the host manages the shared playlist and publishes track/playback metadata; members open the playlist in their own authorized Spotify player/account. Keep the pending product acceptance explicit. A website link can open Spotify Web or the app according to device behaviour; no forced app install is assumed for the whole website.

Host-only shared playlist/playback authorization remains on the backend. Listening choices on a member's device must not take over the host's shared controls. Human requests through available voice do not grant automatic Spotify control to members or AI.

The optional Web Playback SDK creates a Spotify player in a browser. It is not a relay for host audio and is not required for the baseline own-player fallback. Validate eligible accounts, consent/scopes, user activation, browser support, and provider terms before expanding this capability. No exact synchronized listening is promised. [Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk), [transfer playback](https://developer.spotify.com/documentation/web-api/reference/transfer-a-users-playback)

Use a supported OAuth design, with PKCE where appropriate. Keep refresh tokens protected and bound to the correct user, and never expose the host's authorization through shared metadata. [Spotify PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow)

### 11.2 Optional group call

Use LiveKit's browser client and React components for audio rooms. Generate participant tokens and change publishing permissions from the trusted backend. Do not build raw WebRTC signalling or an SFU for this first version.

Mute All is an enforced permission restriction, not just an icon. Voting/AI sessions temporarily permit speech without activating microphones. Restore individual/host restrictions only after applicable overlapping sessions finish. Members can stay muted and use text/buttons.

Provide Join Audio/Enable Audio controls, handle autoplay and mic denial, and end media tracks when leaving. Do not record calls. [LiveKit React StartAudio](https://docs.livekit.io/reference/components/react/component/startaudio/), [participant management](https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants/)

## 12. PWA, SOS push, and browser permissions

### 12.1 PWA scope

Create the manifest, icons, installable shell, and controlled worker registration. Installation improves access but does not establish native background services, offline maps, or guaranteed audio/push operation.

Use one coordinated service-worker registration for the chosen scope. If integrating Firebase Messaging into an existing worker, supply that registration to the SDK instead of installing competing workers for the same scope. Keep its configuration public-safe. [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps), [FCM Web setup](https://firebase.google.com/docs/cloud-messaging/web/get-started)

Cache only suitable app-shell/static resources. Do not cache private room responses, OAuth tokens, GPS history, or protected speech through broad cache rules. An offline screen must say it is offline; it cannot claim a new vote/SOS was accepted without backend confirmation.

### 12.2 SOS notifications

Use HTTPS, capability detection, user-granted notification permission, public VAPID configuration, FCM registration tokens, and the messaging worker. Request permission from a relevant user action rather than assuming permission on page load.

Foreground UI listens for active incidents. Background notification attempts carry room and incident IDs; clicking opens current authorized incident details, including Resolved/Cancelled if it has already ended. If signed out, complete sign-in and recheck access. A Left participant must not regain live access just by clicking an old notification.

Persist incident state independently of push delivery and popup dismissal. With no supported/granted push, show a clear limitation and resynchronize incidents when the page returns. Do not claim every closed browser receives SOS. [FCM web reception](https://firebase.google.com/docs/cloud-messaging/web/receive-messages), [Firebase browser support](https://firebase.google.com/docs/web/environments-js-sdk)

### 12.3 User controls

Location sharing, camera scanning, microphone input, audio playback, and notifications need separate state and permission handling. Declining audio must not block text AI or voting. Release camera tracks after a scan and keep Co-Pilot approval as an explicit driver tap. Driver/host actions remain large single-tap controls without mandatory typing.

## 13. Vercel and Firebase deployment checklist

This section is a development checklist, not an instruction to deploy or change account settings during document creation.

1. Create a Next.js App Router project with TypeScript and Tailwind using the current stable official starter. Commit a lockfile and verify a production build locally.
2. Register the Firebase Web app and Google sign-in provider. Configure authorized production and explicit preview/development domains, RTDB, rules, and the selected Functions region.
3. Prefer the PRD's Southeast Asia region baseline where supported. Check the actual location/availability of each service; a Vercel region setting does not relocate an existing Firebase database.
4. Deploy and test the required Functions, rules, task queues, and protected audio storage independently of the website.
5. Configure backend secrets in their executing environment. Set only appropriate browser/public values and any genuinely used Next server values in Vercel.
6. Enable and restrict the necessary Google browser/server APIs. Include map styling/Map ID requirements if the selected marker implementation needs them.
7. Configure Google/Firebase and Spotify redirect URLs for the selected origin. Test mobile sign-in and popup/redirect restrictions; do not assume arbitrary preview URLs automatically work. [Firebase redirect guidance](https://firebase.google.com/docs/auth/web/redirect-best-practices)
8. Connect the repository to a Vercel project, choose Next.js, and set environment scopes. Do not mix Vite VITE_* variables with Next.js NEXT_PUBLIC_* conventions.
9. Verify direct navigation and refresh for /join, /room, /copilot, and notification URLs. Protect preview/private deployments appropriately while ensuring the intended evaluator can open the live site.
10. Configure the manifest/worker and test actual notification registration, audio activation, camera access, and location on the deployed HTTPS origin.
11. Run the multi-device test matrix below. Confirm backend components are deployed; a successful Vercel build alone does not establish a working application.
12. Document billing/quotas/account requirements and the supported browser matrix. Do not promise a wholly free production stack or assume service access from a frontend deployment.

Do not rely on fixed payload/duration limits copied from old posts. Bound speech uploads and provider requests, verify the chosen deployment/runtime limits, and avoid making an optional beta limit a core dependency. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

## 14. Starter repositories and references

These are selective component references. Their existence is verified; a working local build or complete JalanTerus implementation is not claimed.

| Repository/reference | Use | Adaptation note |
| --- | --- | --- |
| [create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app) | Preferred main starter | Use App Router, TypeScript, Tailwind, and the current supported defaults. |
| [visgl/react-google-maps](https://github.com/visgl/react-google-maps) | React map integration, markers, overlays, and examples | Map rendering does not supply native navigation parity. |
| [firebase/quickstart-js](https://github.com/firebase/quickstart-js) | Web Auth, RTDB, Functions, and messaging examples | Select relevant examples; do not add unrelated database products. |
| [firebase/functions-samples](https://github.com/firebase/functions-samples) | Trusted command, queue, and retry patterns | Match current TypeScript/runtime configuration. Business rules remain your application code. |
| [livekit-examples/meet](https://github.com/livekit-examples/meet) | Next.js browser conferencing reference | Adapt token flow and audio only; do not copy a full meeting product into JalanTerus. |
| [livekit/components-js](https://github.com/livekit/components-js) | React audio room components/hooks | Backend permissions still enforce host controls. |
| [spotify/spotify-web-playback-sdk-example](https://github.com/spotify/spotify-web-playback-sdk-example) | Optional browser playback patterns | Older project structure; adapt relevant concepts instead of replacing the App Router starter. |
| [zxing-js/browser](https://github.com/zxing-js/browser) | Camera-based QR decoding | Client-only, permission-aware, and cleaned up after use. |
| [soldair/node-qrcode](https://github.com/soldair/node-qrcode) | Generate Co-Pilot QR images | Encoding is separate from single-use token authorization. |

Google's [React Maps codelab](https://developers.google.com/codelabs/maps-platform/maps-platform-101-react-js) is a useful focused starting reference. Avoid treating an old Pages Router Firebase example as the complete modern application template.

## 15. Implementation order and acceptance evidence

### 15.1 Recommended order

1. Prove the three highest-risk browser paths: visible mobile location/maps, shared ILMU speech, and supported SOS push. Confirm MUSIC-06's Spotify fallback through real accounts.
2. Build the Next.js shell, Google sign-in, authorized repositories, RTDB rules, and two-device room entry/rejoin.
3. Implement canonical route state, server-authoritative rounds, expiry, host fallback, route application/retry, and version protection.
4. Add Co-Pilot QR lifecycle and persistent SOS with browser-specific notification handling.
5. Complete grounded AI text/speech with one ordinary vote and independent audio playback.
6. Integrate validated Spotify host controls and own-account listening; add optional LiveKit group voice if time permits.
7. Add/install-test the PWA shell and complete device, performance, permission, and privacy validation.

The working sizing assumptions remain 20 members per room, 50 concurrent active pilot rooms, trips up to 12 hours, roughly 4-second active updates, one active round, and at least three simultaneous SOS incidents. They are load-test inputs, not measured guarantees. Subscribe narrowly and measure RTDB traffic, provider usage, battery, and backend latency before promising capacity.

### 15.2 Web validation matrix

Use the PRD's AT-01 through AT-40 as the product test baseline. Replace Android-specific steps with explicit web equivalents; do not mark a native-only check as passed merely because it cannot run in a browser.

| Test group | Required evidence |
| --- | --- |
| Entry and discovery | Backend coordinate fixtures verify 99/100/101-metre boundaries; 30-second freshness and 50-metre accuracy checks; private discovery within about 200 metres; no coordinates leaked. Real GPS tests are approximate. |
| Membership/access | Verified return from far away; Left status loses live reads; rejoin restores access; Google account retains UID across browser sessions. |
| Location compatibility | Two moving phones in visible pages; record fix age and errors. Hide/lock/switch apps and verify stale indicators rather than false tracking claims. |
| Voting | Frozen electorate, immutable votes, 3 Accept/2 Reject/3 absent approval, late-arrival exclusion, and correct reconnection without duplication. |
| Timed work | 15-120-second validation, default 30, finite Free Control, host-only early closure, and 2-minute Awaiting Host expiry even with no page open. |
| Route application | Host initial route without vote; competing rounds busy; failed calculation retains old route; retry applies once and obsolete versions cannot overwrite. |
| Co-Pilot | Concurrent QR claims produce one passenger; used QR fails; network drop retains slot; leave/removal/end revoke access; driver tap required. |
| AI/audio | Category first, genuine place ID, no automatic AI vote, one approval round, one speech generation per message, individual playback/mute, and blocked-audio recovery without group voice. |
| Spotify | Host-only edits/control; each member's own player/account; visible metadata; no assumed broadcasting; acceptance of fallback recorded. |
| Optional voice | Mute All enforced, temporary speaking permission without opening mic, overlapping-session restoration, and mic-denial text paths. |
| SOS | Multiple incidents, responses without resolution, live/last-known sender position, sender departure preserving incident, and sender/host-only ending. |
| Push | Foreground/background/locked/closed/offline/denied-permission matrix on supported browsers; installed iOS scenario tested separately; current incident opens after a delivered notification. |
| End-room cleanup | Host end and 24-hour inactivity delete shared database state and speech objects; obsolete jobs do not recreate data; former participants cannot reread it. |
| Web security | Private routes are not cached publicly; secrets absent from browser bundles/source; direct role-changing/vote/route writes fail; QR credentials are not analytics events. |
| Deployment | Production build, live HTTPS deep-link refresh, auth/Spotify callbacks, supported-browser errors, and Firebase backend deployment verified. |

The source PRD's Android mock-location test has a declared browser gap, not a fabricated pass. Source in-app navigation and background-location expectations require recorded web acceptance. Use real phones; a desktop-only simulation is insufficient.

## 16. AI implementation contract

Copy this instruction when handing the project to an AI coding assistant:

```text
Read JalanTerus-PRD.md version 1.1 and StackWebApps.md.
Inspect the current repository and follow its applicable instructions.

The owner has changed the target from native Android to a web app on Vercel.
Use Next.js App Router, React, TypeScript, Tailwind, Maps JavaScript/Places,
Firebase Google Auth, RTDB, TypeScript Cloud Functions, Cloud Tasks, private
generated-speech storage, FCM Web, ILMU runtime APIs, and the PRD's adopted
Spotify fallback. LiveKit group voice is optional after core features.

Preserve the PRD's business rules and adopted defaults. Use StackWebApps.md's
adaptation register for Android-specific mechanisms. Do not use native Kotlin,
Android Navigation SDK, Android App Links, Firebase Dynamic Links, native App
Remote, or Vite environment conventions as the web implementation baseline.

Keep one authoritative backend. Do not duplicate voting or permissions in
Next route handlers and Firebase. Never rely on a tab or process-memory timer
for durable expiry. Keep provider secrets in the backend that executes calls.

NEXT_PUBLIC values are public. Restrict browser Maps credentials and enforce
Firebase authorization through Auth/Rules and validated backend commands.

Implement in small milestones. Test fixed voters, immutable votes, deadlines,
host fallback expiry, versioned route publication, single-use QR claims,
participation revocation, persistent SOS, room cleanup, and text/button paths.

Never claim PWA installation gives continuous background GPS. Do not call
route drawing a finished turn-by-turn engine or host metadata synchronized
Spotify streaming. Record supported devices and integration limitations.

Build shared AI speech independently of optional group voice. Respect audio
activation and microphone choices. Do not silently replace product scope.

Report changed files, validation evidence, remaining gates, and any required
product acceptance. Document unresolved details rather than inventing provider
capabilities. Advance unaffected work when one integration is blocked.
```

## 17. Open gates and maintenance

Before calling the web product complete, record outcomes for browser guidance/route following, foreground location reliability, per-browser SOS push, ILMU speech formats/languages, and acceptance of the Spotify own-player fallback. Remaining product questions in PRD Section 16, such as verified-member removal and analytics retention, remain open unless explicitly decided.

This document does not silently downgrade a failed native requirement into a passing web requirement. Record the adaptation and obtain acceptance where the experience changes. Version 1.1's own working defaults, including relaxed per-device path identity and MUSIC-06, remain identifiable.

Official documentation and repositories were reviewed on 4 December 2026. Check current stable dependencies, account permissions, quotas, and deployment limits during setup. This file does not claim successful builds, live integrations, or an existing Vercel deployment.
