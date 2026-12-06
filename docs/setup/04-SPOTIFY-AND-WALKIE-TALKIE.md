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

## Part B — Walkie Talkie: live room audio (UI Improve 2, 6 Dec 2026)

> Supersedes the hold-to-record / release-to-send clip design (decision X-02). The clip backend (`walkieMedia`,
> Storage rules, the clip sweep) stays deployed for compatibility with older open clients. The new UI never records clips.

**How it works**
- When you enter a room your phone joins the room's audio with the **microphone muted**, and starts playing others.
- Tap the floating **Walkie Talkie** button to switch your microphone on. The browser asks for permission the first time; the button then glows, and pulses while it detects speech. Tap again to mute and release the microphone.
- Audio is **peer-to-peer WebRTC** (Opus, with echo cancellation, noise suppression and auto gain).
- Firebase Realtime Database carries only the signalling messages: `rooms/{roomId}/rtc/peers` and `rtc/inbox/{uid}`. Rules let only active members of that room write them, only to an active peer, and let each member read only their own inbox. Audio is never stored.
- Each phone connects to at most `VOICE_MAX_PEERS` = 6 others (each listener costs the speaker one upload stream). Beyond that, the room shows "Voice is full" and everything else keeps working.

**Muting**
- **My mic:** the floating button.
- **Mute incoming room audio on my phone** (My Walkie Talkie, in Room options or Room settings): affects only that phone and never touches your microphone.
- **Host → Walkie Talkie moderation:** turn room audio off, or Mute All. The host can stop sending but can never switch anyone's microphone on. Each phone also refuses to play a sender the host muted.

**Microphone is released** on mute, page hidden or app backgrounded, device or permission loss, host moderation, Leave, removal, room end or expiry, leaving the room screen, and sign-out. You always come back muted.

**Connectivity: TURN relay**

Phones on mobile data are often behind carrier NAT, where direct peer-to-peer audio fails. A TURN relay fixes this. The implementation uses **Cloudflare Realtime TURN**:
- The backend exchanges a long-lived key for credentials that expire after 6 h. Browsers only ever see those short-lived credentials.
- Cloudflare's pricing page lists a free monthly allowance, then usage-based relay pricing. Check the current terms before enabling it.

1. Cloudflare dashboard → **Realtime → TURN Server** → *Create TURN key* ([docs](https://developers.cloudflare.com/realtime/turn/)). Cloudflare shows two values for that key:
   - the **TURN key ID** (Cloudflare labels it *Turn Token ID*);
   - the **TURN key secret**, the key's own bearer token (Cloudflare labels it *API Token*). It is usually shown **only once**, so copy it straight into step 2.

   **Do not confuse the TURN key secret with a general Cloudflare account API token** (My Profile → API Tokens, or account-owned tokens). An account token can manage your Cloudflare account, does not work for TURN credential generation, and must never be put in `VOICE_TURN`. If you lose the TURN key secret, create a new TURN key and delete the old one.
2. From `firebase/`: run `firebase functions:secrets:set VOICE_TURN --project jalanterus-dev-66396` and type `<TURN key ID>:<TURN key secret>` (ID, a colon, then the secret; no spaces or quotes) at the hidden prompt. Never paste either value into chat, files, screenshots, `.env*` or Vercel. Check only that the secret exists, never its value: `firebase functions:secrets:get VOICE_TURN` lists versions without printing the value; do **not** use `secrets:access`.
   - **No TURN yet?** Set the value to `none`. Voice then runs STUN-only: usually fine on the same Wi-Fi, unreliable on mobile data, and the app says so.
3. Deploy functions: `firebase deploy --only functions --project jalanterus-dev-66396`.

The secret is required for the `walkie` function to deploy. A Cloudflare failure falls back to STUN-only and is logged as `turn_credentials_failed`, without any secret values.

**Browser requirements:**
- HTTPS (or `http://127.0.0.1` for local development).
- WebRTC and `getUserMedia`: current Chrome or Edge on Android, Safari on iOS 14.3+ (browser or home-screen app), Firefox.
- Unsupported browsers show "Not supported in this browser"; every other room feature still works.
- Autoplay rules may need one **Enable room audio** tap.
- Background and locked-screen audio are not guaranteed on any phone.

**Not verified yet:** real Android and iPhone audio, carrier-network TURN reachability, echo behaviour and battery cost. The owner's post-release phone drill covers these.
