"use client";
// Browser-only Firebase initialization. Never imported by server code.
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { browserLocalPersistence, getAuth, setPersistence, type Auth } from "firebase/auth";
import { getDatabase, type Database } from "firebase/database";
import { getFunctions, type Functions } from "firebase/functions";
import { missingFirebaseConfig, publicEnv } from "@/lib/config/env";

export class ConfigError extends Error {
  constructor(public missing: string[]) {
    super(`Missing configuration: ${missing.join(", ")}`);
  }
}

let app: FirebaseApp | null = null;

/** Returns the single Firebase app, or throws ConfigError — never initializes with placeholder values. */
export function firebaseApp(): FirebaseApp {
  if (app) return app;
  if (typeof window === "undefined") throw new Error("Firebase client used during server rendering");
  const missing = missingFirebaseConfig();
  if (missing.length) throw new ConfigError(missing);
  app = getApps().length ? getApp() : initializeApp(publicEnv.firebase);
  if (publicEnv.appCheckSiteKey) {
    // App Check is an extra layer; Auth + Rules + backend checks remain the real protection.
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(publicEnv.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  }
  return app;
}

let authReady: Promise<void> | null = null;
export function auth(): Auth {
  const a = getAuth(firebaseApp());
  // Documented persistence: Firebase Auth keeps the session in this browser profile until sign-out.
  authReady ??= setPersistence(a, browserLocalPersistence).catch(() => undefined);
  return a;
}
export const db = (): Database => getDatabase(firebaseApp());
export const fns = (): Functions => getFunctions(firebaseApp(), publicEnv.functionsRegion);
