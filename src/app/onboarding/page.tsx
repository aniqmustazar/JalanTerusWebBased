"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { USERNAME_MAX, USERNAME_MIN } from "@shared/constants";
import { normalizeUsername } from "@shared/rules";
import { AppShell } from "@/components/AppShell";
import { Button, ErrorNotice, Field, Notice, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { ONBOARDING_NOTICE_KEY, RequireAuth, takeNextPath } from "@/features/auth/RequireAuth";
import { profileCmd } from "@/lib/repositories/commands";

function readNotice(): { username: string; message: string } | null {
  try { const raw = sessionStorage.getItem(ONBOARDING_NOTICE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function Onboarding() {
  const router = useRouter();
  const { user, profile, profileStatus, profileError, retryProfile } = useAuth();
  const [notice] = useState(readNotice);
  const [name, setName] = useState(notice?.username ?? profile?.displayName ?? user?.displayName?.replace(/[^A-Za-z0-9._]/g, "").slice(0, USERNAME_MAX) ?? "");
  const cmd = useCommand();
  const left = useRef(false);
  useEffect(() => {
    if (profile && !left.current) {
      left.current = true;
      try { sessionStorage.removeItem(ONBOARDING_NOTICE_KEY); } catch { /* ignore */ }
      router.replace(takeNextPath());
    }
  }, [profile, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!normalizeUsername(name)) { cmd.setError({ code: "USERNAME_INVALID", message: `Use ${USERNAME_MIN}–${USERNAME_MAX} letters, numbers, dot or underscore.`, action: "Edit the username.", saved: "nothing" }); return; }
    await cmd.run(() => profileCmd.claimUsername(name)); // the profile listener navigates on success
  }

  return (
    <AppShell title="Choose your username" subtitle="Shown to people in your convoy">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {notice ? (
          <Notice tone="wait" title={`Your account was created, but the username “${notice.username}” could not be saved`}>
            {notice.message} Choose a username to continue — your account and email verification are unaffected.
          </Notice>
        ) : null}
        {profileStatus === "error" && profileError ? <ErrorNotice error={profileError} title="Your profile could not be checked" onRetry={retryProfile} /> : null}
        <Field label="Username" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false}
          hint="Your sign-in account stays the same. You can sign in with this username or your email. No second password is needed." />
        <Button type="submit" busy={cmd.busy}>Save username</Button>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </form>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth needProfile={false} needVerified={false}><Onboarding /></RequireAuth>;
}
