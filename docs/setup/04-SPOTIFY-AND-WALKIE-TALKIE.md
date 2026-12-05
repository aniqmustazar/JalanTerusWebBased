# 04 — Personal Spotify and Walkie Talkie

## Part A — Personal Spotify (optional feature)

**Design:** every person connects **their own** Spotify account and controls only their own playback. The convoy host has no music control. No shared/synchronized playback, no audio relay through Walkie Talkie, no sample tracks. Google/Firebase sign-in and Spotify authorization are separate.

**Flow:** Authorization Code with PKCE. The browser creates the verifier/state (sessionStorage, single use) and redirects to Spotify; `/music/callback` validates state and sends `code + verifier` to the backend `spotify` callable, which exchanges it (no client secret) and stores tokens owner-bound at `privateSpotify/{uid}` (no client access). The browser never stores Spotify tokens.

**Implemented personal controls:** connect/disconnect, your playlists, playlist items (only playlists you own or collaborate on — Spotify Feb 2026 rule), current playback state, play (playlist/track), pause, next, previous. **Provider-gated:** playback control requires **Spotify Premium** and an active Spotify device; in Development Mode only **up to 5 allowlisted** accounts can use the app (others get "Spotify refused this request"). **Always available:** "Open your Spotify (external playback)" — this is a link handoff, not an embedded player. The Web Playback SDK (in-browser player) is not used.

### Setup (you)

1. https://developer.spotify.com/dashboard → **Create app**. APIs used: **Web API**.
2. **Redirect URIs** (exact match; Spotify rejects `localhost`, use the loopback IP):
   - `http://127.0.0.1:3000/music/callback`
   - `https://your-domain/music/callback` (production, HTTPS)
   - a deliberately used tunnel origin `https://.../music/callback` (temporary)
3. Copy **Client ID** → `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` (website) and `SPOTIFY_CLIENT_ID` (functions `.env`). Put the same redirect list in `SPOTIFY_REDIRECT_URIS`. Redeploy functions. **No client secret is needed.**
4. **Settings → User Management**: add each tester's Spotify email (max 5 in Development Mode). The app owner's account needs Premium for a Development Mode app to work.
5. Open **http://127.0.0.1:3000/music** (not `localhost`) → *Connect Spotify*.

Scopes requested (least privilege): `playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state`.

Errors shown: not connected · reconnect needed (expired/revoked) · forbidden (not allowlisted / not Premium) · no active device · rate limited · provider unavailable. Navigation, voting and SOS keep working when Spotify is unconnected or down.

## Part B — Walkie Talkie (hold to record · release to send)

**How it works:** you join muted. Tapping *Unmute* only makes you eligible to use the hold button. Press and hold → the browser asks for the microphone (first time) and records; release → the clip uploads once to the `walkieMedia` function, which checks you are an active member and allowed to send, validates the bytes, stores it privately and publishes metadata. Others' devices fetch it with their own ID token into a temporary in-memory audio URL and play clips one at a time. Clips expire after ~5 minutes and are deleted.

**Stops and discards unsent audio:** releasing too early, Escape, pointer cancel, the button losing focus, switching tab/app (page hidden), window blur, leaving the room page, sign-out, the host disabling Walkie Talkie or turning on Mute All (without a voting exception). The microphone track is stopped after every clip.

**Host:** can turn the feature off/on and Mute All. The host can never open anyone's microphone. During an open vote (and while awaiting the host's decision) everyone is temporarily allowed to send; Mute All returns automatically afterwards. A member's own mute choice is never overridden.

**Receiving:** tap **Tap to enable audio** once (browser autoplay rules). If playback is blocked again, the button reappears and the clip waits. "Played on this device" does not prove anyone heard it. Simultaneous senders are queued, not rejected.

**Limits (engineering defaults):** 30 s max, 400 KB max, ~32 kbps; formats chosen by the browser (WebM/Opus, Ogg/Opus or MP4/AAC) and verified by the server from the file bytes.

**Privacy:** audio exists only for capture and short private delivery — no archive, history or public links. Bytes already downloaded by a recipient cannot be recalled.

**Browser requirements:** HTTPS or `http://127.0.0.1`; MediaRecorder support (current Chrome, Edge, Safari 14.1+, Firefox). Microphone denial shows a clear message; every core task still works with buttons.

**Configuration:** none beyond Firebase (Storage bucket + `storage.rules` deployed + `ALLOWED_ORIGINS` including your website origin). Optional override `NEXT_PUBLIC_WALKIE_MEDIA_URL`.
