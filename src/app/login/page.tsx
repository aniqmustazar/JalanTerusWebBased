"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword, getRedirectResult, GoogleAuthProvider, sendEmailVerification,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect,
} from "firebase/auth";
import { USERNAME_MAX, USERNAME_MIN } from "@shared/constants";
import { normalizeUsername, parseSignInIdentifier } from "@shared/rules";
import { Wordmark } from "@/components/AppShell";
import { Button, ErrorNotice, Field, Notice, Segmented } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { ONBOARDING_NOTICE_KEY, takeNextPath } from "@/features/auth/RequireAuth";
import { auth } from "@/lib/firebase/client";
import { clientError, toAppError, type AppError } from "@/lib/errors/appError";
import { profileCmd, signinCmd } from "@/lib/repositories/commands";

const PASSWORD_HINT = "At least 8 characters, with letters and numbers.";
const passwordOk = (p: string) => p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
/** UI stops waiting after this; the SDK operation itself is not cancelled, and a late success still signs you in. */
const UI_TIMEOUT_MS = 90_000;

type Op = "google" | "googleRedirect" | "email";
const formError = (code: string, message: string, action: string): AppError => ({ code, message, action, saved: "nothing" });

// Empty and badly formatted emails get different messages; Firebase still makes the final check.
const emailError = (email: string, emptyMessage: string, action: string): AppError | null =>
  !email.trim() ? formError("EMAIL_REQUIRED", emptyMessage, action)
  : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? formError("EMAIL_INVALID", "That email address doesn't look valid. Check it and try again.", action)
  : null;

export default function LoginPage() {
  const router = useRouter();
  const { status, error: authError } = useAuth();
  const [mode, setMode] = useState<"signin" | "register" | "reset">("signin");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [username, setUsername] = useState("");
  const [op, setOp] = useState<Op | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [offerRedirect, setOfferRedirect] = useState(false);
  const attempt = useRef(0);
  const timer = useRef<number | null>(null);
  const redirected = useRef(false);

  // Navigate once to the remembered (validated) screen when signed in and no operation is still finishing.
  useEffect(() => {
    if (status === "signedIn" && op === null && !redirected.current) { redirected.current = true; router.replace(takeNextPath()); }
  }, [status, op, router]);

  // Finish a returning Google redirect once; this also pre-loads Firebase's popup helper so a later popup opens at once.
  useEffect(() => {
    let alive = true;
    try { getRedirectResult(auth()).catch((e) => { if (alive) setError(toAppError(e)); }); }
    catch (e) { setError(toAppError(e)); }
    return () => { alive = false; };
  }, []);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  function begin(o: Op): number {
    const id = ++attempt.current;
    setOp(o); setError(null); setInfo(null); setOfferRedirect(false);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (attempt.current !== id) return;
      attempt.current++; // later results no longer drive this UI; a late success still signs in via auth state
      setOp(null);
      setError(clientError("AUTH_TIMEOUT"));
    }, UI_TIMEOUT_MS);
    return id;
  }
  /** Ends attempt `id`; returns false if it was superseded or timed out (its result must not touch the UI). */
  function settle(id: number): boolean {
    if (attempt.current !== id) return false;
    attempt.current++;
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    setOp(null);
    return true;
  }
  function stopWaiting() {
    attempt.current++;
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
    setOp(null);
    setInfo("Stopped waiting. If the Google window still completes, you will be signed in automatically.");
  }

  // Called directly from the click: nothing is awaited before the popup opens, so the browser keeps the user gesture.
  function google() {
    if (op) return;
    const id = begin("google");
    let pending: Promise<unknown>;
    try { pending = signInWithPopup(auth(), new GoogleAuthProvider()); }
    catch (e) { settle(id); setError(toAppError(e)); return; }
    pending.then(() => { settle(id); }, (e) => {
      if (!settle(id)) return;
      const err = toAppError(e);
      if (err.code === "AUTH_POPUP_BLOCKED") setOfferRedirect(true);
      setError(err);
    });
  }

  function googleRedirect() {
    if (op) return;
    const id = begin("googleRedirect");
    try {
      signInWithRedirect(auth(), new GoogleAuthProvider()).catch((e) => { if (settle(id)) setError(toAppError(e)); });
    } catch (e) { settle(id); setError(toAppError(e)); }
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (op) return;
    setError(null); setInfo(null);
    if (mode === "reset") {
      const bad = emailError(email, "Enter the email address of your account.", "Password reset links are sent by email; usernames cannot be used here.");
      if (bad) { setError(bad); return; }
    } else if (mode === "register") {
      if (!normalizeUsername(username)) { setError(formError("USERNAME_INVALID", `Username must be ${USERNAME_MIN}–${USERNAME_MAX} letters, numbers, dot or underscore.`, "Edit the username.")); return; }
      const bad = emailError(email, "Enter your email address.", "It is used for verification and password reset.");
      if (bad) { setError(bad); return; }
      if (!passwordOk(password)) { setError(formError("AUTH_WEAK_PASSWORD", "Password is too weak.", PASSWORD_HINT)); return; }
      if (password !== confirm) { setError(formError("PASSWORD_MISMATCH", "Passwords do not match.", "Type the same password twice.")); return; }
    } else if (!parseSignInIdentifier(identifier) || !password) {
      setError(formError("SIGNIN_INCOMPLETE", "Enter your email or username, and your password.", "Usernames are 3–20 letters, numbers, dot or underscore.")); return;
    }

    const id = begin("email");
    try {
      if (mode === "reset") {
        await sendPasswordResetEmail(auth(), email.trim());
        if (settle(id)) setInfo("If an account exists for that email, a reset link is on its way.");
        return;
      }
      if (mode === "register") {
        const cred = await createUserWithEmailAndPassword(auth(), email.trim(), password);
        await sendEmailVerification(cred.user).catch(() => undefined); // can be re-sent from the verification screen
        try {
          await profileCmd.claimUsername(username);
        } catch (e) {
          // The account exists; say so truthfully and let onboarding pick another username.
          try { sessionStorage.setItem(ONBOARDING_NOTICE_KEY, JSON.stringify({ username: username.trim(), message: toAppError(e).message })); } catch { /* ignore */ }
        }
        settle(id);
        return;
      }
      const ident = parseSignInIdentifier(identifier)!;
      // Username: the backend lets Firebase Auth verify the password first and only then returns the email.
      const signInEmail = ident.kind === "email" ? ident.email : (await signinCmd.resolveUsername(ident.username, password)).email;
      if (attempt.current !== id) return;
      await signInWithEmailAndPassword(auth(), signInEmail, password);
      settle(id);
    } catch (e) {
      if (settle(id)) setError(toAppError(e));
    } finally {
      setPassword(""); setConfirm("");
    }
  }

  const busyOther = (o: Op) => op !== null && op !== o;
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-4">
      <div className="flex flex-col items-center gap-2 text-center">
        <Wordmark />
        <p className="text-secondary">Travel together with your convoy</p>
      </div>
      {status === "error" && authError ? <ErrorNotice error={authError} /> : null}
      <div className="flex flex-col gap-2">
        <Button size="lg" onClick={google} busy={op === "google"} disabled={busyOther("google")}>Continue with Google</Button>
        {op === "google" ? <Button variant="ghost" onClick={stopWaiting}>Stop waiting</Button> : null}
        {offerRedirect ? <Button variant="outline" onClick={googleRedirect} busy={op === "googleRedirect"} disabled={busyOther("googleRedirect")}>Continue with Google in this tab instead</Button> : null}
      </div>
      <div className="flex items-center gap-3 text-secondary"><hr className="flex-1 border-outline" /><span>or use email</span><hr className="flex-1 border-outline" /></div>
      <Segmented legend="Email account" value={mode} onChange={(m) => { if (op) return; setMode(m); setError(null); setInfo(null); }}
        options={[{ value: "signin", label: "Sign in" }, { value: "register", label: "Register" }, { value: "reset", label: "Reset password" }]} />
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {mode === "signin" ? (
          <Field label="Email or username" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
        ) : null}
        {mode === "register" ? <Field label="Username" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} hint={`${USERNAME_MIN}–${USERNAME_MAX} letters, numbers, dot or underscore. Shown to your convoy; you can also sign in with it.`} required /> : null}
        {mode !== "signin" ? <Field label={mode === "reset" ? "Email address of your account" : "Email"} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /> : null}
        {mode !== "reset" ? <Field label="Password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} hint={mode === "register" ? PASSWORD_HINT : undefined} required /> : null}
        {mode === "register" ? <Field label="Confirm password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /> : null}
        <Button type="submit" busy={op === "email"} disabled={busyOther("email")}>{mode === "signin" ? "Sign in" : mode === "register" ? "Create account" : "Send reset link"}</Button>
      </form>
      {info ? <Notice tone="info" title={info} /> : null}
      {error ? <ErrorNotice error={error} /> : null}
      <p className="text-center text-sm text-secondary">Google sign-in and Spotify are separate. Your password is checked by Firebase Authentication and never stored by jalanTerus.</p>
    </main>
  );
}
