# Cloud Functions secrets (names only — never commit values)

Secrets live in Google Cloud Secret Manager and are bound to functions in code with `defineSecret`.
Set them yourself from the `firebase/` folder (the CLI prompts for the value; do not paste it into chat or files):

```powershell
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus\firebase"
firebase functions:secrets:set GOOGLE_ROUTES_API_KEY
firebase functions:secrets:set VOICE_TURN
```

| Secret name | Used by | What it is | Required |
| --- | --- | --- | --- |
| `GOOGLE_ROUTES_API_KEY` | `routes`, `voting`, `copilot`, task `retryRouteTask` | Server Google Maps Platform key, API-restricted to **Routes API** and **Places API (New)** only. Separate from the browser Maps key and the Firebase Web key. | Yes (routes, place verification) |
| `VOICE_TURN` | `walkie` (action `ice`) | Live room audio relay (I2-07): `<TURN key ID>:<TURN key secret>` — both shown when you create a TURN key in Cloudflare Realtime → TURN. The TURN key secret is **not** a general Cloudflare account API token (from My Profile → API Tokens); an account token will not work here and must never be used. Browsers only ever receive short-lived (6 h) credentials. Set the literal value `none` to run STUN-only (voice may fail on mobile data). | Yes — the `walkie` function will not deploy without it (use `none` if you have no TURN yet) |

Not needed in this release:

- Firebase Admin credentials — Cloud Functions use their managed service identity. Do **not** download a service-account JSON key.
- Spotify client secret — the app uses Authorization Code with PKCE (public client).
- LiveKit / ILMU / any AI keys — AI is excluded. Live room audio is peer-to-peer WebRTC; Firebase only carries signalling.
- Any speech/voice API key — turn guidance uses the browser's built-in Web Speech synthesis.

After changing a secret value, redeploy the functions that use it: `firebase deploy --only functions`.
