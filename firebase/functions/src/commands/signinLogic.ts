// Pure decision logic for username sign-in (no Firebase imports, unit-tested with fakes).
import { normalizeUsername, usernameKey } from "../../../../shared/rules";

export type Verdict = "ok" | "bad" | "throttled" | "unavailable";

export interface SigninDeps {
  /** usernames/{key} → uid, or null. */
  lookupUid: (key: string) => Promise<unknown>;
  /** Firebase Auth user record, or null if it does not exist. */
  getUser: (uid: string) => Promise<{ disabled: boolean; email?: string; providerIds: string[] } | null>;
  /** Firebase Authentication's own password check. */
  verifyPassword: (email: string, password: string) => Promise<Verdict>;
}

/**
 * Returns the email only when the username maps to an enabled password account AND Firebase Auth accepted the
 * password. Unknown usernames, Google-only and disabled accounts are "bad" without ever checking a password.
 */
export async function resolveSignin(username: string, password: string, deps: SigninDeps): Promise<{ verdict: Verdict; email?: string }> {
  const key = normalizeUsername(username);
  if (!key) return { verdict: "bad" };
  const uid = await deps.lookupUid(usernameKey(key));
  if (typeof uid !== "string" || uid.length === 0) return { verdict: "bad" };
  const user = await deps.getUser(uid);
  if (!user || user.disabled || !user.email || !user.providerIds.includes("password")) return { verdict: "bad" };
  const verdict = await deps.verifyPassword(user.email, password);
  return verdict === "ok" ? { verdict, email: user.email } : { verdict };
}
