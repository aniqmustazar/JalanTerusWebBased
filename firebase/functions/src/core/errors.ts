import { HttpsError, type FunctionsErrorCode } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import type { Reason } from "../../../../shared/errors";

const CODE_FOR: Partial<Record<Reason, FunctionsErrorCode>> = {
  AUTH_REQUIRED: "unauthenticated",
  EMAIL_NOT_VERIFIED: "permission-denied",
  PROFILE_REQUIRED: "failed-precondition",
  NOT_ACTIVE_MEMBER: "permission-denied",
  NOT_VERIFIED: "permission-denied",
  NOT_HOST: "permission-denied",
  NOT_DRIVER: "permission-denied",
  NOT_COPILOT: "permission-denied",
  NOT_ELIGIBLE: "permission-denied",
  NOT_SOS_AUTHORITY: "permission-denied",
  MUTED_BY_HOST: "permission-denied",
  ROOM_NOT_FOUND: "not-found",
  ROUND_NOT_FOUND: "not-found",
  SESSION_NOT_FOUND: "not-found",
  INCIDENT_NOT_FOUND: "not-found",
  USERNAME_TAKEN: "already-exists",
  VOTE_FINAL: "already-exists",
  INVALID_FIX: "invalid-argument",
  INVALID_DURATION: "invalid-argument",
  INVALID_EXPIRY: "invalid-argument",
  INVALID_CHANGE: "invalid-argument",
  ROUTE_DATA_INVALID: "failed-precondition",
  SIGNIN_FAILED: "unauthenticated",
  INVALID_INPUT: "invalid-argument",
  USERNAME_INVALID: "invalid-argument",
  CLIP_INVALID: "invalid-argument",
  RATE_LIMITED: "resource-exhausted",
  PROVIDER_UNAVAILABLE: "unavailable",
  INTERNAL: "internal",
};

/** Throws a structured callable error with a stable reason code (see shared/errors.ts). */
export function fail(reason: Reason, extra?: Record<string, unknown>): never {
  throw new HttpsError(CODE_FOR[reason] ?? "failed-precondition", reason, { reason, ...extra });
}

/** Logs without tokens, coordinates or provider bodies. */
export function logSafe(event: string, data: Record<string, string | number | boolean | null | undefined>) {
  logger.info(event, data);
}

/** Wraps unexpected errors so raw provider/internal messages never reach the browser. */
export function wrapUnexpected(err: unknown): never {
  if (err instanceof HttpsError) throw err;
  logger.error("unexpected_error", { message: err instanceof Error ? err.message : String(err) });
  fail("INTERNAL");
}
