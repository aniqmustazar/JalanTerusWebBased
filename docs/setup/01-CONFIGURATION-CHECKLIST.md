# 01 — Configuration checklist

Never paste secret values into chat. Fill files yourself. *(BM: Jangan tampal nilai rahsia dalam chat.)*

## A. Website — `realappsJalanTerus\.env.local` (public browser values)

`NEXT_PUBLIC_*` values are compiled into the browser bundle: anyone can see them. That is normal for these values; protection comes from Firebase Auth, Rules, backend checks and key restrictions. After changing any value, restart `npm run dev` (locally) or redeploy (Vercel).

| Variable | Required? | Where to get it | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Required | Your origin: `http://127.0.0.1:3000` locally; `https://your-domain` in production | Used in invite links and Co-Pilot QR codes — must be reachable by the other phone |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Required | Firebase Console → ⚙ Project settings → General → Your apps → Web app → *SDK setup and configuration* → Config | Identifies the project; not a secret |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Required | same | usually `PROJECT_ID.firebaseapp.com` |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Required | same | |
| `NEXT_PUBLIC_FIREBASE_DATABASE_URL` | Required | Realtime Database → Data tab (URL at top) | Must be the real RTDB URL (e.g. `https://xxx.asia-southeast1.firebasedatabase.app`) |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Recommended | Web app config | Walkie media is accessed through the backend; kept for completeness |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Required for push | Web app config | |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Required | Web app config | |
| `NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION` | Required | Your choice; default `asia-southeast1` | Must equal `APP_REGION` (functions) |
| `NEXT_PUBLIC_WALKIE_MEDIA_URL` | Optional | Firebase Console → Functions → `walkieMedia` URL | Default derived: `https://<region>-<project>.cloudfunctions.net/walkieMedia` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Required for map/search | Google Cloud → APIs & Services → Credentials (browser key) | See guide 03 for restrictions |
| `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` | Optional | Google Cloud → Google Maps Platform → Map management | Empty = Google's `DEMO_MAP_ID` (development) |
| `NEXT_PUBLIC_FIREBASE_VAPID_KEY` | Optional (SOS push) | Project settings → Cloud Messaging → Web configuration → Web Push certificates → *Generate key pair* (public key) | Public half only |
| `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY` | Optional (App Check) | Project settings → App Check → register web app | Leave empty until registered |
| `NEXT_PUBLIC_SPOTIFY_CLIENT_ID` | Optional (music) | Spotify Developer Dashboard → your app → Settings | Public identifier |

## B. Backend non-secrets — `realappsJalanTerus\firebase\functions\.env`

| Variable | Required? | Value |
| --- | --- | --- |
| `APP_REGION` | Required | `asia-southeast1` (same as website) |
| `ALLOWED_ORIGINS` | Required | Exact origins, comma separated: `http://127.0.0.1:3000,https://your-domain` |
| `SPOTIFY_CLIENT_ID` | For music | same Client ID as the website |
| `SPOTIFY_REDIRECT_URIS` | For music | `http://127.0.0.1:3000/music/callback,https://your-domain/music/callback` (exact, also registered in Spotify) |
| `AUTH_WEB_API_KEY` | Required for username sign-in | The **public** Firebase Web API key — same value as `NEXT_PUBLIC_FIREBASE_API_KEY`. Lets Firebase Auth verify a password for the `signin` function. Never the Maps/Routes key. |
| `ENFORCE_APP_CHECK` | Optional | `false` until App Check works end-to-end |

Changes here need `firebase deploy --only functions`.

## C. Backend secrets — Google Secret Manager (never in files)

| Secret | Required? | What |
| --- | --- | --- |
| `GOOGLE_ROUTES_API_KEY` | Required (routes, votes, place verification, Co-Pilot) | Server Maps Platform key restricted to **Routes API** + **Places API (New)** |

Set from the `firebase` folder: `firebase functions:secrets:set GOOGLE_ROUTES_API_KEY` (you type the value at the prompt).

## D. Not needed

Firebase Admin service-account JSON (functions use managed identity) · Spotify client secret (PKCE) · LiveKit / ILMU / any AI keys (excluded) · Firestore.

## E. Console settings that are not variables (see guide 02)

Auth providers + authorized domains · RTDB created + Rules deployed · Storage bucket + Rules · Blaze billing + APIs · Functions deployed · Cloud Tasks IAM · FCM key pair · (optional) App Check · Maps key restrictions · Spotify redirect URIs + user allowlist.
