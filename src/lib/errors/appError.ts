import { FirebaseError } from "firebase/app";
import { isReason, REASONS } from "@shared/errors";
import { ConfigError } from "@/lib/firebase/client";

/** A safe, actionable error for the UI. `details` never contains tokens, coordinates or raw provider bodies. */
export interface AppError {
  code: string;
  message: string;
  action: string;
  saved: "nothing" | "unknown" | "partial";
  details?: string;
  /** Network/timeout: the backend may or may not have processed the request. */
  uncertain?: boolean;
}

const CLIENT: Record<string, Omit<AppError, "code">> = {
  CONFIG_MISSING: { message: "This app is not configured yet.", action: "Fill in .env.local as described in docs/setup/01-CONFIGURATION-CHECKLIST.md, then restart.", saved: "nothing" },
  NETWORK: { message: "Network problem — we could not confirm the result.", action: "Check your connection. The app will re-check the current state.", saved: "unknown", uncertain: true },
  FUNCTION_NOT_DEPLOYED: { message: "The backend command is not deployed.", action: "Deploy Firebase Functions (docs/setup/02-FIREBASE-SETUP.md).", saved: "nothing" },
  PERMISSION_DENIED: { message: "You do not have access to this data.", action: "You may have left the room, or the room ended.", saved: "nothing" },
  APP_CHECK: { message: "App Check rejected this browser.", action: "See the App Check section of the Firebase setup guide.", saved: "nothing" },
  GEO_DENIED: { message: "Location permission is blocked for this site.", action: "Allow location for this site (address-bar icon or site settings). On a computer, also check that the operating system allows the browser to use location. Then retry.", saved: "nothing" },
  GEO_UNAVAILABLE: { message: "Your device could not determine a position.", action: "Turn on location services. Laptops usually locate through Wi-Fi, so keep Wi-Fi on. Then retry.", saved: "nothing" },
  GEO_TIMEOUT: { message: "No location reading arrived in time.", action: "Check that location services (and Wi-Fi on a laptop) are on, then retry. On a phone, allow precise location and move where reception is better.", saved: "nothing" },
  GEO_STALE: { message: "Your device only returned old or invalid location readings.", action: "Retry. If it repeats, turn location services off and on again, or reload the page.", saved: "nothing" },
  CANCELLED: { message: "Location check cancelled.", action: "Start again when ready.", saved: "nothing" },
  GEO_UNSUPPORTED: { message: "This browser cannot share location (HTTPS required).", action: "Use Chrome or Safari on an HTTPS or 127.0.0.1 address.", saved: "nothing" },
  MIC_DENIED: { message: "Microphone permission is blocked.", action: "Allow the microphone for this site in browser settings. Text and buttons still work.", saved: "nothing" },
  AUTH_POPUP_BLOCKED: { message: "The browser blocked the Google window.", action: "Allow popups for this site and tap again, or use the full-page option below.", saved: "nothing" },
  AUTH_POPUP_CLOSED: { message: "The Google window was closed before sign-in finished.", action: "Nothing changed. Tap again to retry. If the Google window said \"The requested action is invalid\", the Firebase key or Google sign-in settings need fixing (docs/setup/02-FIREBASE-SETUP.md).", saved: "nothing" },
  AUTH_TIMEOUT: { message: "Google sign-in is taking longer than expected.", action: "If you closed the window, tap again. If it finishes later you will continue automatically.", saved: "unknown" },
  AUTH_CREDENTIAL_IN_USE: { message: "This Google account already belongs to a different jalanTerus account.", action: "Nothing was changed and you are still signed in to this account. Accounts are never merged automatically; to use that Google account, sign out and choose Continue with Google.", saved: "nothing" },
  AUTH_ALREADY_LINKED: { message: "Google sign-in is already linked to this account.", action: "No action needed.", saved: "nothing" },
  AUTH_RECENT_LOGIN: { message: "For your security, please sign in again first.", action: "Sign out, sign in again, then link Google.", saved: "nothing" },
  AUTH_USER_DISABLED: { message: "This account has been disabled.", action: "Contact the app owner.", saved: "nothing" },
  AUTH_SIGNED_OUT: { message: "You are signed out.", action: "Sign in first.", saved: "nothing" },
  AUTH_PROVIDER_DISABLED: { message: "This sign-in method is disabled in Firebase.", action: "Enable it in Firebase Console → Authentication → Sign-in method.", saved: "nothing" },
  AUTH_DOMAIN: { message: "This website address is not an authorized sign-in domain.", action: "Add it in Firebase Console → Authentication → Settings → Authorized domains.", saved: "nothing" },
  AUTH_ACCOUNT_EXISTS: { message: "An account already exists with this email using another sign-in method.", action: "Sign in with that method, then link Google in Settings.", saved: "nothing" },
  AUTH_BAD_CREDENTIALS: { message: "Email/username or password is incorrect.", action: "Check them or reset your password with your email. If you signed up with Google, use Continue with Google.", saved: "nothing" },
  AUTH_EMAIL_IN_USE: { message: "This email already has an account.", action: "Sign in instead, or reset the password.", saved: "nothing" },
  AUTH_WEAK_PASSWORD: { message: "Password does not meet the policy.", action: "Use at least 8 characters with letters and numbers.", saved: "nothing" },
  AUTH_TOO_MANY: { message: "Too many attempts.", action: "Wait a few minutes and retry.", saved: "nothing" },
  AUTH_API_KEY: { message: "The Firebase API key is invalid or restricted.", action: "Check NEXT_PUBLIC_FIREBASE_API_KEY and its restrictions.", saved: "nothing" },
  BACKEND_VERSION: { message: "The backend answered with a reason this version of the app does not know.", action: "The website and backend versions differ. Deploy the matching backend, or test against the local emulator (npm run dev:emulators).", saved: "unknown" },
  UNKNOWN: { message: "Something went wrong.", action: "Retry. If it persists, open developer details.", saved: "unknown" },
};

/**
 * Errors this module built (client codes, backend reasons, location errors). toAppError returns them unchanged, so a
 * normalized error passing through another catch keeps its code, message, action and saved status. Arbitrary thrown
 * objects with a look-alike shape are NOT trusted (they are not in this set).
 */
const normalized = new WeakSet<AppError>();
/** Marks an AppError built by app code as already normalized. */
export function appError(e: AppError): AppError { normalized.add(e); return e; }

const make = (code: string, details?: string): AppError => appError({ code, ...(CLIENT[code] ?? CLIENT.UNKNOWN), details });

const AUTH_MAP: Record<string, string> = {
  "auth/popup-blocked": "AUTH_POPUP_BLOCKED",
  "auth/popup-closed-by-user": "AUTH_POPUP_CLOSED",
  "auth/cancelled-popup-request": "AUTH_POPUP_CLOSED",
  "auth/user-cancelled": "AUTH_POPUP_CLOSED",
  "auth/credential-already-in-use": "AUTH_CREDENTIAL_IN_USE",
  "auth/provider-already-linked": "AUTH_ALREADY_LINKED",
  "auth/requires-recent-login": "AUTH_RECENT_LOGIN",
  "auth/user-disabled": "AUTH_USER_DISABLED",
  "auth/user-token-expired": "AUTH_RECENT_LOGIN",
  "auth/invalid-email": "AUTH_BAD_CREDENTIALS",
  "auth/missing-password": "AUTH_BAD_CREDENTIALS",
  "auth/invalid-login-credentials": "AUTH_BAD_CREDENTIALS",
  "auth/operation-not-allowed": "AUTH_PROVIDER_DISABLED",
  "auth/unauthorized-domain": "AUTH_DOMAIN",
  "auth/account-exists-with-different-credential": "AUTH_ACCOUNT_EXISTS",
  "auth/invalid-credential": "AUTH_BAD_CREDENTIALS",
  "auth/wrong-password": "AUTH_BAD_CREDENTIALS",
  "auth/user-not-found": "AUTH_BAD_CREDENTIALS",
  "auth/email-already-in-use": "AUTH_EMAIL_IN_USE",
  "auth/weak-password": "AUTH_WEAK_PASSWORD",
  "auth/password-does-not-meet-requirements": "AUTH_WEAK_PASSWORD",
  "auth/too-many-requests": "AUTH_TOO_MANY",
  "auth/invalid-api-key": "AUTH_API_KEY",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "AUTH_API_KEY",
  "auth/network-request-failed": "NETWORK",
};

export function toAppError(err: unknown): AppError {
  if (typeof err === "object" && err !== null && normalized.has(err as AppError)) return err as AppError;
  if (err instanceof ConfigError) return make("CONFIG_MISSING", err.missing.join(", "));
  if (typeof GeolocationPositionError !== "undefined" && err instanceof GeolocationPositionError) {
    return make(err.code === 1 ? "GEO_DENIED" : err.code === 3 ? "GEO_TIMEOUT" : "GEO_UNAVAILABLE");
  }
  if (err instanceof FirebaseError) {
    const reason = (err as FirebaseError & { details?: { reason?: string } }).details?.reason;
    if (isReason(reason)) return appError({ code: reason, ...REASONS[reason], details: `${err.code}` });
    // e.g. an older deployed backend's INVALID_MODE: keep the server's reason visible instead of a bare UNKNOWN.
    if (typeof reason === "string" && /^[A-Z_]{2,40}$/.test(reason)) return make("BACKEND_VERSION", `${err.code} · ${reason}`);
    if (err.code.startsWith("auth/")) return make(AUTH_MAP[err.code] ?? "UNKNOWN", err.code);
    if (err.code === "functions/not-found") return make("FUNCTION_NOT_DEPLOYED", err.code);
    if (err.code === "functions/unavailable" || err.code === "functions/deadline-exceeded" || err.code === "functions/internal" && /network|fetch/i.test(err.message)) return make("NETWORK", err.code);
    if (err.code === "PERMISSION_DENIED" || err.code === "permission-denied" || /permission_denied/i.test(err.message)) return make("PERMISSION_DENIED", err.code);
    if (err.code.startsWith("appCheck/")) return make("APP_CHECK", err.code);
    return make("UNKNOWN", err.code);
  }
  if (err && typeof err === "object" && "reason" in err && isReason((err as { reason: unknown }).reason)) {
    const r = (err as { reason: keyof typeof REASONS }).reason;
    return appError({ code: r, ...REASONS[r] });
  }
  if (err instanceof TypeError && /fetch|network/i.test(err.message)) return make("NETWORK");
  if (err instanceof Error && /permission_denied/i.test(err.message)) return make("PERMISSION_DENIED");
  return make("UNKNOWN", err instanceof Error ? err.name : undefined);
}

export const clientError = make;

/** Device location failures happen before any backend call: callers title them apart from backend failures. */
export const isLocationError = (e: AppError) => e.code.startsWith("GEO_") || e.code === "CANCELLED";
/** Title for a failure of "get my position, then call the backend". */
export const failureTitle = (e: AppError, backendTitle: string) =>
  isLocationError(e) ? "Your location is not available — nothing was sent" : backendTitle;
