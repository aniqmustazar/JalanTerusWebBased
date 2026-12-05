import { createHash } from "node:crypto";
import { getAuth } from "firebase-admin/auth";
import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { normalizeUsername, usernameKey } from "../../../../shared/rules";
import { ALLOWED_ORIGINS, callableOpts, db } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { rateLimit } from "../core/rateLimit";
import { parse } from "../core/schemas";
import { resolveSignin, type Verdict } from "./signinLogic";

/** The PUBLIC Firebase Web API key (same value as NEXT_PUBLIC_FIREBASE_API_KEY). Never the Maps/Routes server secret. */
const WEB_API_KEY = process.env.AUTH_WEB_API_KEY ?? "";
// The Auth emulator serves the same REST API under its host (used only when the emulator is running).
const VERIFY_URL = process.env.FIREBASE_AUTH_EMULATOR_HOST
  ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword`
  : "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";
/** Every outcome takes at least this long, so response time does not reveal whether a username exists. */
const MIN_RESPONSE_MS = 900;

const Input = z.object({ username: z.string().min(1).max(40), password: z.string().min(1).max(4096) });

/** Password verification is performed by Firebase Authentication itself (Identity Toolkit signInWithPassword). */
async function verifyPassword(email: string, password: string): Promise<Verdict> {
  let res: Response;
  try {
    res = await fetch(`${VERIFY_URL}?key=${encodeURIComponent(WEB_API_KEY)}`, {
      method: "POST",
      // A browser key restricted to website referrers needs a Referer; this is the app's own allowed origin.
      headers: { "Content-Type": "application/json", ...(ALLOWED_ORIGINS[0] ? { Referer: `${ALLOWED_ORIGINS[0]}/` } : {}) },
      body: JSON.stringify({ email, password, returnSecureToken: false }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return "unavailable";
  }
  if (res.ok) return "ok"; // includes accounts that then require MFA: the client SDK enforces the second factor
  const reason = String(((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? "");
  if (reason.startsWith("TOO_MANY_ATTEMPTS")) return "throttled";
  if (/INVALID_PASSWORD|EMAIL_NOT_FOUND|INVALID_LOGIN_CREDENTIALS|USER_DISABLED|INVALID_EMAIL/.test(reason)) return "bad";
  logSafe("signin_verify_unavailable", { status: res.status }); // e.g. key restricted: never log the body or the key
  return "unavailable";
}

function clientIp(req: { rawRequest?: { headers?: Record<string, unknown>; ip?: string } }): string {
  // shortcut: best-effort per-IP bucket (proxies can share or rotate IPs); the per-username bucket is the main guard.
  const xff = String(req.rawRequest?.headers?.["x-forwarded-for"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1] ?? req.rawRequest?.ip ?? "unknown";
}

const settle = (started: number) => new Promise((r) => setTimeout(r, Math.max(0, MIN_RESPONSE_MS - (Date.now() - started))));

/**
 * Username + password sign-in helper (unauthenticated). Returns the account email ONLY after Firebase Auth has
 * verified the password, so the browser can complete a normal email/password sign-in (keeping provider claims,
 * email-verification rules, disabled-account checks and MFA). Unknown username, wrong password, Google-only or
 * disabled account all return the same generic SIGNIN_FAILED. No session or token is ever issued here.
 */
export const signin = onCall(callableOpts, async (req) => {
  const started = Date.now();
  try {
    const input = parse(Input, req.data);
    const key = normalizeUsername(input.username);
    await rateLimit("signinIp", createHash("sha256").update(clientIp(req)).digest("hex").slice(0, 32));
    if (key) await rateLimit("signinUser", usernameKey(key));
    if (!WEB_API_KEY) {
      logSafe("signin_unconfigured", { missing: "AUTH_WEB_API_KEY" });
      fail("PROVIDER_UNAVAILABLE", { provider: "auth", config: "AUTH_WEB_API_KEY missing" });
    }

    const { verdict, email } = await resolveSignin(input.username, input.password, {
      lookupUid: async (k) => (await db().ref(`usernames/${k}`).get()).val(),
      getUser: async (uid) => {
        const u = await getAuth().getUser(uid).catch(() => null);
        return u ? { disabled: u.disabled, email: u.email, providerIds: u.providerData.map((p) => p.providerId) } : null;
      },
      verifyPassword,
    });
    await settle(started);
    if (verdict === "ok") return { email };
    if (verdict === "throttled") fail("RATE_LIMITED");
    if (verdict === "unavailable") fail("PROVIDER_UNAVAILABLE", { provider: "auth" });
    fail("SIGNIN_FAILED");
  } catch (e) {
    await settle(started);
    wrapUnexpected(e);
  }
});
