"use client";
// Browser-only Firebase initialization. Never imported by server code.
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { browserLocalPersistence, connectAuthEmulator, getAuth, setPersistence, type Auth } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, type Database } from "firebase/database";
import { connectFunctionsEmulator, getFunctions, type Functions } from "firebase/functions";
import { EMULATOR_PROJECT, missingFirebaseConfig, publicEnv, useEmulators } from "@/lib/config/env";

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
  if (useEmulators) {
    // Loopback only: an emulator build opened anywhere else (or a wrong project) refuses to start instead of guessing.
    if (!["127.0.0.1", "localhost"].includes(window.location.hostname) || publicEnv.firebase.projectId !== EMULATOR_PROJECT) {
      throw new ConfigError(["Emulator mode works only on http://127.0.0.1:3000 with demo-jalanterus"]);
    }
  }
  const fresh = !getApps().length;
  app = fresh ? initializeApp(publicEnv.firebase) : getApp();
  if (useEmulators && fresh) {
    // Connected before any Auth/Database/Functions call, so no request can reach a real Firebase project.
    connectAuthEmulator(getAuth(app), "http://127.0.0.1:9099", { disableWarnings: true });
    connectDatabaseEmulator(getDatabase(app), "127.0.0.1", 9000);
    connectFunctionsEmulator(getFunctions(app, publicEnv.functionsRegion), "127.0.0.1", 5001);
  }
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
