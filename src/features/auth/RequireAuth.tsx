"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sendEmailVerification } from "firebase/auth";
import { Button, ErrorNotice, Notice, Spinner } from "@/components/ui";
import { toAppError, type AppError } from "@/lib/errors/appError";
import { useAuth } from "./AuthProvider";

const NEXT_KEY = "jt.next";
/** Set by registration when the account was created but the username could not be reserved. */
export const ONBOARDING_NOTICE_KEY = "jt.onboardingNotice";

/** Only same-origin app paths; never protocol-relative, backslash tricks or the login page itself (no loops). */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || /^\/login(?:[/?#]|$)/.test(raw)) return "/";
  return raw;
}

/** Reads and clears the remembered destination (single use). */
export function takeNextPath(): string {
  try { const v = sessionStorage.getItem(NEXT_KEY); sessionStorage.removeItem(NEXT_KEY); return safeNextPath(v); } catch { return "/"; }
}

/**
 * Client route guard for UX. Real protection is enforced by RTDB Rules and callable guards —
 * hiding a page is never the security boundary.
 */
export function RequireAuth({ children, needProfile = true, needVerified = true }: { children: ReactNode; needProfile?: boolean; needVerified?: boolean }) {
  const { status, user, profileStatus, profileError, retryProfile, error, needsVerification } = useAuth();
  const router = useRouter();
  const redirected = useRef<string | null>(null);

  useEffect(() => {
    const go = (to: string) => { if (redirected.current !== to) { redirected.current = to; router.replace(to); } };
    if (status === "signedOut") {
      // The hash may hold an invite/QR token: keep it only in sessionStorage, never in the URL query.
      try { sessionStorage.setItem(NEXT_KEY, safeNextPath(window.location.pathname + window.location.search + window.location.hash)); } catch { /* ignore */ }
      go("/login");
    } else if (status === "signedIn" && needProfile && profileStatus === "missing") {
      // Come back here (e.g. an invite link) after choosing a username.
      try { sessionStorage.setItem(NEXT_KEY, safeNextPath(window.location.pathname + window.location.search + window.location.hash)); } catch { /* ignore */ }
      go("/onboarding");
    } else {
      redirected.current = null;
    }
  }, [status, profileStatus, needProfile, router]);

  if (status === "error" && error) return <div className="p-4"><ErrorNotice error={error} /></div>;
  if (status !== "signedIn" || !user) return <div className="p-4"><Spinner label="Checking sign-in…" /></div>;
  if (needProfile && profileStatus === "error" && profileError) {
    return <div className="p-4"><ErrorNotice error={profileError} title="Your profile could not be loaded" onRetry={retryProfile} /></div>;
  }
  if (needProfile && profileStatus === "loading") return <div className="p-4"><Spinner label="Loading profile…" /></div>;
  if (needProfile && profileStatus === "missing") return <div className="p-4"><Spinner label="Opening profile setup…" /></div>;
  if (needVerified && needsVerification) return <VerifyEmail />;
  return <>{children}</>;
}

function VerifyEmail() {
  const { user, signOut, refreshUser } = useAuth();
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<AppError | null>(null);
  const [busy, setBusy] = useState<"check" | "resend" | null>(null);
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4 p-4">
      <Notice tone="wait" title="Verify your email to continue">
        We sent a link to <strong>{user?.email}</strong>. Rooms, Co-Pilot and SOS need a verified email.
      </Notice>
      {msg ? <Notice tone="info" title={msg} /> : null}
      {err ? <ErrorNotice error={err} /> : null}
      <Button busy={busy === "check"} disabled={busy !== null} onClick={async () => {
        setErr(null); setMsg(null); setBusy("check");
        try {
          await refreshUser();
          // If verified, the guard re-renders into the page; otherwise say so plainly.
          if (!user?.emailVerified) setMsg("Not verified yet. Open the link in the email, then tap again.");
        } catch (e) { setErr(toAppError(e)); } finally { setBusy(null); }
      }}>I have verified — continue</Button>
      <Button variant="outline" busy={busy === "resend"} disabled={busy !== null} onClick={async () => {
        setErr(null); setMsg(null); setBusy("resend");
        try { if (user) await sendEmailVerification(user); setMsg("Verification email sent again."); } catch (e) { setErr(toAppError(e)); } finally { setBusy(null); }
      }}>Send the email again</Button>
      <Button variant="ghost" onClick={() => signOut()}>Sign out</Button>
    </div>
  );
}
