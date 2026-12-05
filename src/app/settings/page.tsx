"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getRedirectResult, GoogleAuthProvider, linkWithPopup, linkWithRedirect } from "firebase/auth";
import { AppShell } from "@/components/AppShell";
import { Button, Card, ErrorNotice, Field, Notice, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { PUSH_TEXT, usePush } from "@/features/notifications/usePush";
import { profileCmd } from "@/lib/repositories/commands";
import { auth } from "@/lib/firebase/client";
import { clientError, toAppError, type AppError } from "@/lib/errors/appError";

const LINK_TIMEOUT_MS = 90_000;
/** While linking, an email already used by another account is the same situation as a Google credential in use. */
function linkError(e: unknown): AppError {
  const code = (e as { code?: string }).code;
  return code === "auth/email-already-in-use" || code === "auth/account-exists-with-different-credential" ? clientError("AUTH_CREDENTIAL_IN_USE") : toAppError(e);
}

/**
 * Links Google to the CURRENT Firebase user (same UID, profile, rooms and password sign-in). Never signs in as a
 * different user, merges or deletes accounts. The popup opens straight from the click; redirect is an explicit fallback.
 */
function LinkGoogle() {
  const { refreshUser } = useAuth();
  const [op, setOp] = useState<"popup" | "redirect" | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [offerRedirect, setOfferRedirect] = useState(false);
  const attempt = useRef(0);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    // Finishes a returning linkWithRedirect once (and pre-loads the popup helper so the popup opens immediately).
    try {
      getRedirectResult(auth()).then(async (r) => {
        if (!r || r.operationType !== "link") return;
        await refreshUser().catch(() => undefined);
        if (alive) setDone("Google sign-in is now linked to this account.");
      }, (e) => { if (alive) setError(linkError(e)); });
    } catch (e) { setError(toAppError(e)); }
    return () => { alive = false; if (timer.current !== null) window.clearTimeout(timer.current); };
  }, [refreshUser]);

  function finish(id: number): boolean {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    if (attempt.current !== id) return false;
    attempt.current++;
    setOp(null);
    return true;
  }

  function linkPopup() {
    if (op) return;
    const current = auth().currentUser;
    if (!current) { setError(clientError("AUTH_SIGNED_OUT")); return; }
    const id = ++attempt.current;
    setOp("popup"); setError(null); setDone(null); setOfferRedirect(false);
    timer.current = window.setTimeout(() => {
      if (attempt.current !== id) return;
      attempt.current++; setOp(null); setError(clientError("AUTH_TIMEOUT"));
    }, LINK_TIMEOUT_MS);
    linkWithPopup(current, new GoogleAuthProvider()).then(async () => {
      await refreshUser().catch(() => undefined); // a late success still updates the provider list
      if (finish(id)) setDone("Google sign-in is now linked to this account.");
    }, (e) => {
      if (!finish(id)) return;
      const err = linkError(e);
      if (err.code === "AUTH_POPUP_BLOCKED") setOfferRedirect(true);
      if (err.code === "AUTH_ALREADY_LINKED") void refreshUser().catch(() => undefined);
      setError(err);
    });
  }

  function linkRedirect() {
    if (op) return;
    const current = auth().currentUser;
    if (!current) { setError(clientError("AUTH_SIGNED_OUT")); return; }
    const id = ++attempt.current;
    setOp("redirect"); setError(null); setDone(null);
    linkWithRedirect(current, new GoogleAuthProvider()).catch((e) => { if (finish(id)) setError(linkError(e)); });
  }

  return (
    <div className="mt-3 flex flex-col gap-2">
      <Button variant="outline" busy={op === "popup"} disabled={op === "redirect"} onClick={linkPopup}>Link Google sign-in</Button>
      {offerRedirect ? <Button variant="ghost" busy={op === "redirect"} disabled={op === "popup"} onClick={linkRedirect}>Link Google in this tab instead</Button> : null}
      {done ? <Notice tone="success" title={done} /> : null}
      {error ? <ErrorNotice error={error} /> : null}
    </div>
  );
}

function Settings() {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const push = usePush(user?.uid);
  const [name, setName] = useState(profile?.displayName ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const cmd = useCommand();
  const providers = user?.providerData.map((p) => p.providerId) ?? [];

  return (
    <AppShell title="More" subtitle="Account, notifications, music and privacy">
      <div className="flex flex-col gap-4">
        <Card aria-labelledby="acct-h">
          <h2 id="acct-h" className="text-heading font-bold">Account</h2>
          <p className="mt-1">{user?.email}</p>
          <p className="text-sm text-secondary">Sign-in: {providers.map((p) => (p === "google.com" ? "Google" : p === "password" ? "Email & password" : p)).join(", ")}</p>
          <form className="mt-3 flex flex-col gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await cmd.run(() => profileCmd.claimUsername(name)); if (r) setMsg("Username updated. Rooms you join from now on show the new name."); }}>
            <Field label="Username" value={name} onChange={(e) => setName(e.target.value)} />
            <Button type="submit" variant="outline" busy={cmd.busy}>Save username</Button>
          </form>
          {!providers.includes("google.com") ? <LinkGoogle /> : null}
          {msg ? <div className="mt-2"><Notice tone="success" title={msg} /></div> : null}
          {cmd.error ? <div className="mt-2"><ErrorNotice error={cmd.error} /></div> : null}
        </Card>

        <Card aria-labelledby="ntf-h">
          <h2 id="ntf-h" className="text-heading font-bold">SOS notifications</h2>
          <p className="text-sm">{PUSH_TEXT[push.status]}</p>
          {push.status === "default" || push.status === "error" ? <Button className="mt-2" variant="outline" onClick={() => void push.enable()}>Enable on this browser</Button> : null}
          {push.error ? <ErrorNotice error={push.error} /> : null}
        </Card>

        <Card aria-labelledby="mus-h">
          <h2 id="mus-h" className="text-heading font-bold">Music</h2>
          <Link href="/music" className="inline-flex min-h-12 items-center font-semibold text-primary underline">Open my Spotify</Link>
        </Card>

        <Card aria-labelledby="priv-h">
          <h2 id="priv-h" className="text-heading font-bold">Privacy and browser limits</h2>
          <ul className="list-disc pl-6 text-sm">
            <li>Only your latest location is stored, visible to active members of the room, and deleted when you leave or the room ends.</li>
            <li>Location sharing works only while the page is open and visible; browsers do not share it in the background.</li>
            <li>Walkie Talkie clips are recorded only while you hold the button, delivered privately, and deleted within minutes. There is no replay history.</li>
            <li>SOS pushes are best effort. On iPhone, add jalanTerus to the Home Screen to receive them.</li>
            <li>Browsers cannot detect fake GPS, so the 100 m join rule protects honest users only.</li>
          </ul>
        </Card>

        <Button variant="dangerOutline" size="lg" onClick={async () => { await signOut(); router.replace("/login"); }}>Sign out</Button>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth needVerified={false}><Settings /></RequireAuth>;
}
