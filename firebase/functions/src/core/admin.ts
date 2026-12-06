import { initializeApp } from "firebase-admin/app";
import { getDatabase, ServerValue } from "firebase-admin/database";
import { setGlobalOptions } from "firebase-functions/v2";
import { defineSecret } from "firebase-functions/params";

/**
 * Local emulator run (set by the Firebase CLI, never in production). It must target a demo-* project, so a local run
 * can never reach real data; in this mode providers are faked and push/Spotify are refused (see their call sites).
 */
export const EMULATOR = process.env.FUNCTIONS_EMULATOR === "true";
if (EMULATOR && !(process.env.GCLOUD_PROJECT ?? "").startsWith("demo-")) {
  throw new Error("Functions emulator must run with a demo-* project (use: npm run emulators)");
}

initializeApp(); // Managed function identity; no service-account key file.

export const REGION = process.env.APP_REGION || "asia-southeast1";
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",").map((s) => s.trim()).filter(Boolean);
export const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === "true";

setGlobalOptions({ region: REGION, maxInstances: 10 });

export const ROUTES_KEY = defineSecret("GOOGLE_ROUTES_API_KEY");
/** I2-07 live room audio relay: "<cloudflareTurnKeyId>:<apiToken>", or "none" for STUN-only (same-network voice). */
export const VOICE_TURN = defineSecret("VOICE_TURN");

export const db = () => getDatabase();
export const now = () => Date.now();
export const SERVER_TS = ServerValue.TIMESTAMP;

/** Shared callable options. CORS: exact allowed origins when configured, otherwise Firebase default. */
export const callableOpts = {
  enforceAppCheck: ENFORCE_APP_CHECK,
  cors: ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : true,
} as const;
