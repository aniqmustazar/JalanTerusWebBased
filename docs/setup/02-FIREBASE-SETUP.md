# 02 — Firebase setup (end to end)

These are steps **for you** to perform. Nothing here has been executed. Filling `.env.local` alone is **not enough** — the backend (functions, rules, tasks) must also be created and deployed.

*(BM: Mengisi `.env.local` sahaja tidak mencukupi; backend Firebase mesti di-deploy.)*

## 1. Project and Web app

1. https://console.firebase.google.com → **Add project** (e.g. `jalanterus-dev`). Keep a separate project later for production.
2. ⚙ **Project settings → General → Your apps → Web (`</>`)** → register "jalanTerus web". Copy the config values into `.env.local` (see guide 01).
3. **Upgrade to Blaze** (⚙ → Usage and billing). Cloud Functions, Cloud Tasks and Scheduler need billing. In Google Cloud Console → Billing → **Budgets & alerts**, create a budget with email alerts (alerts are *not* a hard cap).

## 2. Authentication

1. **Build → Authentication → Get started → Sign-in method**:
   - **Google** → Enable → choose a support email → Save.
   - **Email/Password** → Enable (leave "Email link" off) → Save.
2. **Authentication → Settings → Authorized domains**: `localhost` is there by default — **add `127.0.0.1`**. Later add your production domain and any deliberately used tunnel domain. Never add wildcards.
3. **Authentication → Settings → Password policy** (optional but recommended): require ≥8 characters with letters and numbers.
4. **Authentication → Templates**: review the *Email address verification* and *Password reset* templates (sender name "jalanTerus").
5. **Settings → User account linking**: keep "Link accounts that use the same email" (default). Users with an existing password account can link Google from **More → Link Google sign-in** (same account/UID; nothing is merged or deleted).
6. **Username sign-in** works through the `signin` function, which needs `AUTH_WEB_API_KEY` in `functions\.env` (the *public* Firebase Web API key — the same value as `NEXT_PUBLIC_FIREBASE_API_KEY`; never the Maps/Routes key). Redeploy functions after adding it.

### Google sign-in shows "The requested action is invalid."

That page is Firebase's hosted helper at `https://<PROJECT_ID>.firebaseapp.com/__/auth/handler`. It loads your project's config **using the Firebase Web API key from the helper's own origin**, so the most common causes are key restrictions. Check, in this order (Google Cloud Console → APIs & Services → Credentials → the key used as `NEXT_PUBLIC_FIREBASE_API_KEY`):

1. **Website restrictions** (if any) must include `http://127.0.0.1:3000/*`, your production origin, **and** `https://<PROJECT_ID>.firebaseapp.com/*` (the helper). Do not remove restrictions or add wildcards.
2. **API restrictions** (if any) must include **Identity Toolkit API** and **Token Service API** (plus Firebase Installations and FCM Registration for push).
3. `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` must be `<PROJECT_ID>.firebaseapp.com` and the key must belong to the same project (Firebase Console → Project settings → Your apps).
4. Authentication → Sign-in method → **Google** is enabled with a support email; Authentication → Settings → Authorized domains contains `127.0.0.1` and your production domain.
5. Google Cloud → APIs & Services → Credentials → OAuth 2.0 Client "Web client (auto created by Google Service)": its **Authorized redirect URIs** contain `https://<PROJECT_ID>.firebaseapp.com/__/auth/handler` (Firebase creates this; restore it if it was edited).

Changes to key restrictions can take a few minutes. Then restart `npm run dev` and retry. The app shows a clear message when the window is closed, blocked or never finishes; it never spins forever.

**Popup blocked:** allow popups for the site, or use the "in this tab" button the app offers. Redirect sign-in may not work in browsers that block third-party storage when the app and `authDomain` differ (local 127.0.0.1 always differs); the popup is the reliable local option. For production you can follow Firebase's "redirect best practices" (serve `/__/auth` from your own domain) later.

## 3. Realtime Database

1. **Build → Realtime Database → Create Database** → location **Singapore (asia-southeast1)** → **Start in locked mode** (never test mode).
2. Copy the URL from the Data tab into `NEXT_PUBLIC_FIREBASE_DATABASE_URL`.
3. Rules are deployed from `firebase/database.rules.json` in step 7 (don't hand-edit them in the console).

## 4. Cloud Storage (Walkie Talkie transient clips)

1. **Build → Storage → Get started** → production mode → location `asia-southeast1` (same region as functions).
2. Rules come from `firebase/storage.rules` (deny all — clips go through the `walkieMedia` function).
3. Safety net (recommended): Google Cloud Console → Cloud Storage → your bucket → **Lifecycle → Add rule → Delete object**, condition *Age 1 day*, prefix `walkie/`. The app already deletes clips after ~5 minutes; this catches anything missed.
4. Billing: tiny clips (≤400 KB, minutes-long retention) cost little, but downloads count as egress.

## 5. Cloud Messaging (SOS push)

1. ⚙ **Project settings → Cloud Messaging → Web configuration → Web Push certificates → Generate key pair**. Copy the **public** key to `NEXT_PUBLIC_FIREBASE_VAPID_KEY`.
2. Ensure **Firebase Cloud Messaging API (V1)** shows *Enabled* on that page.
3. The app uses one service worker (`public/sw.js`). Permission is requested only when the user taps *Enable SOS notifications*. iPhone/iPad: web push works only after **Share → Add to Home Screen** (iOS 16.4+), opened from the icon. Stale tokens are removed automatically when FCM reports them invalid; sign-out removes the browser's token.

## Local automated tests (optional, no cloud access)

From `firebase/functions` with Node 22: `npm test` (business rules) and `npm run test:emulator` (Database + Storage Rules and backend commands on local emulators, demo project `demo-jalanterus`). The emulators need **Java 21+**; if `java` is not on PATH, Android Studio's bundled one works:
`$env:PATH = "C:\Program Files\Android\Android Studio\jbr\bin;$env:PATH"` (PowerShell) before the command.

## 6. Install tools and select the project (when you are ready)

```powershell
# Node.js 22+ from https://nodejs.org, then:
npm install -g firebase-tools
firebase login
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus\firebase"
copy .firebaserc.example .firebaserc     # then edit the project id, or:
firebase use --add                       # pick your project, alias "default"
```

All Firebase CLI commands below run **from the `firebase` folder**.

## 7. Configure and deploy the backend

```powershell
cd "C:\Users\Asus\Desktop\hackathon\realappsJalanTerus\firebase"
# 1) non-secret function config: edit functions\.env (copied from functions\.env.example)
# 2) secret (you type it at the prompt):
firebase functions:secrets:set GOOGLE_ROUTES_API_KEY
# 3) install + build functions:
npm --prefix functions install
npm --prefix functions run build
# 4) deploy rules and functions:
firebase deploy --only database,storage,functions
```

Expected: the CLI lists functions `profile, rooms, routes, voting, copilot, sos, walkie, walkieMedia, spotify, finalizeVoteTask, expireAwaitingHostTask, retryRouteTask, maintenance` as deployed in `asia-southeast1`. The first deploy may ask to enable APIs (Cloud Functions, Cloud Build, Artifact Registry, Cloud Run, Eventarc, Cloud Tasks, Cloud Scheduler, Secret Manager) — answer **yes**.

### Task queues and IAM

`onTaskDispatched` functions create their Cloud Tasks queues on deploy. Functions that **enqueue** tasks (`voting`, and the task functions themselves) run as the default compute service account, which needs permission to create tasks. If you see `enqueue_failed` in logs, grant (replace `PROJECT_ID` / `PROJECT_NUMBER`):

```powershell
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/cloudtasks.enqueuer"
gcloud projects add-iam-policy-binding PROJECT_ID --member="serviceAccount:PROJECT_NUMBER-compute@developer.gserviceaccount.com" --role="roles/iam.serviceAccountUser"
```

Even if tasks fail, votes still close: every voting command reconciles expired rounds and `maintenance` (every 5 minutes) does too — but closing may then be delayed up to 5 minutes when nobody is using the room.

### Where to see problems

Firebase Console → **Functions → Logs** (or Google Cloud → Logging); Google Cloud → **Cloud Tasks** (queues, retries); **Cloud Scheduler** (`maintenance` job runs).

## 8. App Check (optional, after everything works)

1. ⚙ Project settings → **App Check** → your web app → **reCAPTCHA Enterprise** → create a site key for your domains (include `127.0.0.1` only for development).
2. Put the site key in `NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY`, restart, verify requests show as *verified* in App Check metrics.
3. Only then set `ENFORCE_APP_CHECK=true` in `functions\.env` and redeploy functions, and optionally enforce for RTDB in the console. Never disable Rules to "fix" App Check; never ship a debug token.

## 9. Real phones and multiple devices (secure context)

One laptop: use `http://127.0.0.1:3000` (loopback counts as a secure context). A phone cannot use `127.0.0.1` — that points to the phone itself. A plain `http://192.168.x.x:3000` LAN address is **not** a secure context, so microphone, camera, location and the service worker will not work there.

Options (choose deliberately, use temporarily):
- **Trusted local HTTPS**: create a certificate with a local CA (e.g. mkcert), install that CA on the phone, and run Next with HTTPS bound to your LAN address. More setup; nothing leaves your network.
- **Owner-selected secure tunnel** (e.g. Cloudflare Tunnel or ngrok) giving a temporary `https://...` URL. It exposes your dev server to the internet while running — stop it after testing. The assistant will never open a tunnel for you.

Whatever HTTPS origin you use, configure it everywhere, then restart/redeploy:
`NEXT_PUBLIC_APP_URL` (QR/invite links) · Auth → Authorized domains · Maps browser key → Website restrictions · Spotify redirect URI `https://<origin>/music/callback` (+ `SPOTIFY_REDIRECT_URIS`) · `ALLOWED_ORIGINS` (functions) · App Check site key domains.

## 10. Data you will see after genuine use

`profiles/*` after onboarding; `rooms/*` after creating rooms; `rounds` after votes; `sos` after an agreed SOS drill; `walkie` metadata + Storage `walkie/` for a few minutes after clips. Do not create fake users or demo rooms.

## 11. Troubleshooting → what the app shows

| Symptom / code | Cause | Fix |
| --- | --- | --- |
| "This app is not configured yet" (`CONFIG_MISSING`) | missing/placeholder `.env.local` values | fill values, restart dev server |
| `NEXT_PUBLIC_FIREBASE_DATABASE_URL (not a Realtime Database URL)` | wrong URL | copy from RTDB Data tab |
| `AUTH_API_KEY` | wrong/restricted Firebase key | recheck key; if restricted, allow Identity Toolkit + Token Service APIs |
| `AUTH_DOMAIN` | origin not authorized | add domain in Auth settings |
| `AUTH_PROVIDER_DISABLED` | provider off | enable Google/Email in Sign-in method |
| Google window: "The requested action is invalid." | Firebase key restrictions / authDomain mismatch | see **Google sign-in shows "The requested action is invalid."** above |
| `AUTH_POPUP_BLOCKED` / `AUTH_POPUP_CLOSED` / `AUTH_TIMEOUT` | browser blocked or closed the Google window, or it never finished | allow popups / retry / use the in-this-tab option |
| `AUTH_CREDENTIAL_IN_USE` (Link Google) | that Google account already has its own jalanTerus account | nothing changed; accounts are never merged automatically |
| Username sign-in → `PROVIDER_UNAVAILABLE` | `AUTH_WEB_API_KEY` missing in `functions\.env`, or that key blocks server calls | add the public Firebase key, redeploy functions |
| `PERMISSION_DENIED` | Rules not deployed, or you left the room | `firebase deploy --only database`; rejoin |
| `FUNCTION_NOT_DEPLOYED` | callable missing / wrong region | deploy functions; match regions |
| `PROVIDER_UNAVAILABLE` (routes/places) | missing secret binding, API disabled, billing | set secret, enable Routes + Places (New), redeploy |
| `enqueue_failed` in logs | Cloud Tasks IAM | grant roles above |
| Walkie upload `ORIGIN_NOT_ALLOWED` | origin not in `ALLOWED_ORIGINS` | add exact origin, redeploy functions |
| Push "unsupported"/"denied" | browser/iOS limits or blocked permission | allow notifications; install to Home Screen on iOS |
| `APP_CHECK` | App Check enforced before registration | turn enforcement off until verified |
