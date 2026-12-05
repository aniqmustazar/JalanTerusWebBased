# 03 — Google Maps keys and restrictions

You need **two separate Maps Platform keys**, both different from the Firebase Web API key.

| Key | Used by | Visible? | APIs |
| --- | --- | --- | --- |
| Browser key → `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | the website (map, place search) | Yes, by design | Maps JavaScript API, Places API (New) |
| Server key → secret `GOOGLE_ROUTES_API_KEY` | Cloud Functions (canonical/personal routes, place verification) | No (Secret Manager) | Routes API, Places API (New) |

## 1. Enable only the APIs used

Google Cloud Console (same project as Firebase) → **APIs & Services → Library** → enable: **Maps JavaScript API**, **Places API (New)**, **Routes API**. Do not enable unrelated APIs.

## 2. Browser key

1. **APIs & Services → Credentials → Create credentials → API key**. Rename it "jalanTerus browser".
2. If the console warns *"This key can currently be used with any application"*, fix it now:
   - **Application restrictions → Websites** → add referrers, for example *(examples — use your real values)*:
     - `http://127.0.0.1:3000/*`
     - `http://localhost:3000/*` (only if you use it)
     - `https://your-domain.example/*`
     - a deliberately used tunnel origin `https://your-tunnel.example/*` (remove after testing)
   - **API restrictions → Restrict key** → select **Maps JavaScript API** and **Places API (New)** only.
   - **Save**. Restrictions can take a few minutes to apply.
3. Paste into `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. It is visible in the browser — the website restriction is what limits misuse.

## 3. Server key (Routes + Places from Cloud Functions)

1. Create another API key, "jalanTerus server".
2. **API restrictions → Restrict key** → **Routes API** and **Places API (New)** only.
3. **Application restrictions**: website referrers do **not** protect server-to-server calls, and Cloud Functions have no fixed outbound IP by default — do not enter your website hostname as an IP. Leave application restriction as *None* and rely on: API restriction, keeping it only in Secret Manager, per-user rate limits in the backend, and quotas. (Stronger options — a fixed egress IP via VPC connector + Cloud NAT, then an IP restriction — are possible but add cost and setup.)
4. Store it: from `firebase/`, `firebase functions:secrets:set GOOGLE_ROUTES_API_KEY`, then redeploy functions.

## 4. Firebase Web API key

It identifies your Firebase project to Firebase services; database access is protected by Auth + Rules (+ App Check). If you restrict it, keep the Firebase APIs it needs (Identity Toolkit, Token Service, Firebase Installations, FCM Registration). Never reuse it as a Maps key.

## 5. Quotas and billing

APIs & Services → each API → **Quotas**: set sensible per-day limits (e.g. Routes and Places requests per day for a pilot). Billing → **Budgets & alerts**: alerts notify you but are **not** a spending cap.

## 6. Map ID (optional)

Advanced Markers need a Map ID. Without `NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID` the app uses Google's `DEMO_MAP_ID` for development. For production: Google Maps Platform → **Map management → Create map ID** (JavaScript, Vector) and set the variable.

## 7. If a key was exposed

Create a new key with the restrictions above, update `.env.local`/Secret Manager/Vercel, redeploy, then **delete** the old key. (A likely real Maps key exists in the read-only source `JalanTerus_Copilot\local.properties`; rotate it if that folder was ever shared.) Removing a key from Git later does not remove it from history.

## 8. Troubleshooting

- `RefererNotAllowedMapError` / map grey: add the exact origin to the browser key referrers; wait a few minutes.
- `ApiNotActivatedMapError`: enable Maps JavaScript API.
- Place search fails: enable **Places API (New)** and allow it on the browser key.
- Routes `PROVIDER_UNAVAILABLE`: enable Routes API, allow it on the server key, check the secret binding and billing.
- Do not "fix" errors by removing all restrictions permanently.
