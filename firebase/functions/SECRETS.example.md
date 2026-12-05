# Cloud Functions secrets (names only — never commit values)

Secrets live in Google Cloud Secret Manager and are bound to functions in code with `defineSecret`.
Set them yourself from the `firebase/` folder (the CLI prompts for the value; do not paste it into chat or files):

```powershell
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus\firebase"
firebase functions:secrets:set GOOGLE_ROUTES_API_KEY
```

| Secret name | Used by | What it is | Required |
| --- | --- | --- | --- |
| `GOOGLE_ROUTES_API_KEY` | `routes`, `voting`, `copilot`, task `retryRouteTask` | Server Google Maps Platform key, API-restricted to **Routes API** and **Places API (New)** only. Separate from the browser Maps key and the Firebase Web key. | Yes (routes, place verification) |

Not needed in this release:

- Firebase Admin credentials — Cloud Functions use their managed service identity. Do **not** download a service-account JSON key.
- Spotify client secret — the app uses Authorization Code with PKCE (public client).
- LiveKit / ILMU / any AI keys — AI is excluded; Walkie Talkie is release-to-send over Firebase.

After changing a secret value, redeploy the functions that use it: `firebase deploy --only functions`.
