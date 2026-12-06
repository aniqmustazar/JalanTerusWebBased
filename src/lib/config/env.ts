// Typed public configuration. NEXT_PUBLIC_* values are bundled into the browser at build time:
// they are public by design and need a rebuild/redeploy when changed. Never put secrets here.
// Each value must be read with a literal `process.env.NEXT_PUBLIC_...` expression so Next.js can inline it.

const clean = (v: string | undefined) => {
  const s = (v ?? "").trim();
  // Treat template placeholders as missing so we show a setup message instead of a misleading provider error.
  return s && !/^YOUR_|^REPLACE|^<|PLACEHOLDER/i.test(s) ? s : "";
};

/**
 * Opt-in local emulator mode (`npm run dev:emulators` only). Every Firebase value is then a fixed demo-jalanterus
 * constant, so production values in .env.local are never read and nothing can fall back to production. Push,
 * App Check and Spotify are off; browser Google Maps is off unless the launcher was started with --browser-maps.
 */
export const EMULATOR_PROJECT = "demo-jalanterus";
export const useEmulators = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";
const emulatorMaps = process.env.NEXT_PUBLIC_EMULATOR_BROWSER_MAPS === "true";
const region = clean(process.env.NEXT_PUBLIC_FIREBASE_FUNCTIONS_REGION) || "asia-southeast1";

const productionEnv = {
  appUrl: clean(process.env.NEXT_PUBLIC_APP_URL),
  firebase: {
    apiKey: clean(process.env.NEXT_PUBLIC_FIREBASE_API_KEY),
    authDomain: clean(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN),
    projectId: clean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID),
    databaseURL: clean(process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL),
    storageBucket: clean(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET),
    messagingSenderId: clean(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID),
    appId: clean(process.env.NEXT_PUBLIC_FIREBASE_APP_ID),
  },
  functionsRegion: region,
  walkieMediaUrl: clean(process.env.NEXT_PUBLIC_WALKIE_MEDIA_URL),
  mapsApiKey: clean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY),
  // Google's documented development map ID works for Advanced Markers; set your own Map ID for production styling.
  mapsMapId: clean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID) || "DEMO_MAP_ID",
  vapidKey: clean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY),
  appCheckSiteKey: clean(process.env.NEXT_PUBLIC_RECAPTCHA_ENTERPRISE_SITE_KEY),
  spotifyClientId: clean(process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID),
};

export const publicEnv: typeof productionEnv = useEmulators ? {
  ...productionEnv,
  appUrl: "",
  firebase: {
    apiKey: "demo-api-key",
    authDomain: `${EMULATOR_PROJECT}.firebaseapp.com`,
    projectId: EMULATOR_PROJECT,
    // Same namespace the Functions emulator (and its Rules) use for a demo project: "<projectId>".
    databaseURL: `https://${EMULATOR_PROJECT}.firebaseio.com`,
    storageBucket: `${EMULATOR_PROJECT}.appspot.com`,
    messagingSenderId: "",
    appId: "demo-app",
  },
  functionsRegion: region,
  walkieMediaUrl: `http://127.0.0.1:5001/${EMULATOR_PROJECT}/${region}/walkieMedia`,
  mapsApiKey: emulatorMaps ? productionEnv.mapsApiKey : "",
  vapidKey: "",
  appCheckSiteKey: "",
  spotifyClientId: "",
} : productionEnv;

export const REQUIRED_FIREBASE_KEYS = [
  ["NEXT_PUBLIC_FIREBASE_API_KEY", publicEnv.firebase.apiKey],
  ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", publicEnv.firebase.authDomain],
  ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", publicEnv.firebase.projectId],
  ["NEXT_PUBLIC_FIREBASE_DATABASE_URL", publicEnv.firebase.databaseURL],
  ["NEXT_PUBLIC_FIREBASE_APP_ID", publicEnv.firebase.appId],
] as const;

export function missingFirebaseConfig(): string[] {
  const missing: string[] = REQUIRED_FIREBASE_KEYS.filter(([, v]) => !v).map(([k]) => k);
  const url = publicEnv.firebase.databaseURL;
  if (url && !/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.(firebaseio\.com|firebasedatabase\.app)\/?$/i.test(url)) {
    missing.push("NEXT_PUBLIC_FIREBASE_DATABASE_URL (not a Realtime Database URL)");
  }
  return missing;
}

/** Origin used inside invite links and Co-Pilot QR codes. Must be reachable by the other phone. */
export function appOrigin(): string {
  if (publicEnv.appUrl) return publicEnv.appUrl.replace(/\/$/, "");
  return typeof window !== "undefined" ? window.location.origin : "";
}

export function walkieMediaUrl(): string {
  if (publicEnv.walkieMediaUrl) return publicEnv.walkieMediaUrl;
  const { projectId } = publicEnv.firebase;
  return projectId ? `https://${publicEnv.functionsRegion}-${projectId}.cloudfunctions.net/walkieMedia` : "";
}
