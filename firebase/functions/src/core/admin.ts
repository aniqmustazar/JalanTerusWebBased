import { initializeApp } from "firebase-admin/app";
import { getDatabase, ServerValue } from "firebase-admin/database";
import { setGlobalOptions } from "firebase-functions/v2";
import { defineSecret } from "firebase-functions/params";

initializeApp(); // Managed function identity; no service-account key file.

export const REGION = process.env.APP_REGION || "asia-southeast1";
export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
  .split(",").map((s) => s.trim()).filter(Boolean);
export const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === "true";

setGlobalOptions({ region: REGION, maxInstances: 10 });

export const ROUTES_KEY = defineSecret("GOOGLE_ROUTES_API_KEY");

export const db = () => getDatabase();
export const now = () => Date.now();
export const SERVER_TS = ServerValue.TIMESTAMP;

/** Shared callable options. CORS: exact allowed origins when configured, otherwise Firebase default. */
export const callableOpts = {
  enforceAppCheck: ENFORCE_APP_CHECK,
  cors: ALLOWED_ORIGINS.length ? ALLOWED_ORIGINS : true,
} as const;
