// Username sign-in decision logic with isolated fakes (no Firebase project, no real users).
import { describe, expect, it, vi } from "vitest";
import { resolveSignin, type SigninDeps, type Verdict } from "../src/commands/signinLogic";

const PASSWORD_OK = "correct-horse-1";
function deps(over: Partial<SigninDeps> = {}) {
  const index: Record<string, string> = { "ali_rider": "uid-ali", "john,doe": "uid-john", "g_only": "uid-g", "off": "uid-off" };
  const users: Record<string, { disabled: boolean; email?: string; providerIds: string[] }> = {
    "uid-ali": { disabled: false, email: "ali@example.com", providerIds: ["password", "google.com"] },
    "uid-john": { disabled: false, email: "john@example.com", providerIds: ["password"] },
    "uid-g": { disabled: false, email: "g@example.com", providerIds: ["google.com"] },
    "uid-off": { disabled: true, email: "off@example.com", providerIds: ["password"] },
  };
  const verifyPassword = vi.fn(async (_email: string, pw: string): Promise<Verdict> => (pw === PASSWORD_OK ? "ok" : "bad"));
  const d: SigninDeps = {
    lookupUid: async (k) => index[k] ?? null,
    getUser: async (uid) => users[uid] ?? null,
    verifyPassword,
    ...over,
  };
  return { d, verifyPassword };
}

describe("username sign-in resolution", () => {
  it("returns the email only after Firebase verified the password (normalized username)", async () => {
    const { d, verifyPassword } = deps();
    expect(await resolveSignin("  Ali_Rider ", PASSWORD_OK, d)).toEqual({ verdict: "ok", email: "ali@example.com" });
    expect(verifyPassword).toHaveBeenCalledWith("ali@example.com", PASSWORD_OK);
  });
  it("resolves dotted usernames through the RTDB-safe key", async () => {
    const { d } = deps();
    expect(await resolveSignin("John.Doe", PASSWORD_OK, d)).toEqual({ verdict: "ok", email: "john@example.com" });
  });
  it("wrong password fails generically without the email", async () => {
    const { d } = deps();
    expect(await resolveSignin("ali_rider", "wrong-pass-1", d)).toEqual({ verdict: "bad" });
  });
  it("unknown username fails the same way and never checks a password", async () => {
    const { d, verifyPassword } = deps();
    expect(await resolveSignin("nobody_here", PASSWORD_OK, d)).toEqual({ verdict: "bad" });
    expect(verifyPassword).not.toHaveBeenCalled();
  });
  it("Google-only and disabled accounts fail generically without a password check", async () => {
    const { d, verifyPassword } = deps();
    expect(await resolveSignin("g_only", PASSWORD_OK, d)).toEqual({ verdict: "bad" });
    expect(await resolveSignin("off", PASSWORD_OK, d)).toEqual({ verdict: "bad" });
    expect(verifyPassword).not.toHaveBeenCalled();
  });
  it("invalid username syntax and dangling index entries fail generically", async () => {
    const { d } = deps({ lookupUid: async () => "uid-missing" });
    expect(await resolveSignin("a", PASSWORD_OK, d)).toEqual({ verdict: "bad" });
    expect(await resolveSignin("ali_rider", PASSWORD_OK, d)).toEqual({ verdict: "bad" });
  });
  it("passes provider throttling/unavailability through without an email", async () => {
    const { d } = deps({ verifyPassword: async () => "throttled" });
    expect(await resolveSignin("ali_rider", PASSWORD_OK, d)).toEqual({ verdict: "throttled" });
  });
});
