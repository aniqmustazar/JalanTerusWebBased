"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { onValue, ref } from "firebase/database";
import type { Profile } from "@shared/types";
import { auth, db } from "@/lib/firebase/client";
import { toAppError, type AppError } from "@/lib/errors/appError";

/** loading = not received yet · missing = no profile (onboarding needed) · error = read failed (retryable) · ready. */
export type ProfileStatus = "loading" | "missing" | "error" | "ready";

interface AuthState {
  status: "loading" | "signedOut" | "signedIn" | "error";
  user: User | null;
  profile: Profile | null;
  profileStatus: ProfileStatus;
  /** True once the profile read has settled (ready, missing or error). */
  profileLoaded: boolean;
  profileError: AppError | null;
  retryProfile: () => void;
  error: AppError | null;
  /** Password accounts must verify email before room actions (Google accounts are verified). */
  needsVerification: boolean;
  /** Re-reads the Firebase user (verification, linked providers) without reloading the page. */
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const cleanups = new Set<() => void | Promise<void>>();

/** Features register cleanup (stop GPS, mic, push token, timers) to run before sign-out. */
export function registerSignOutCleanup(fn: () => void | Promise<void>): () => void {
  cleanups.add(fn);
  return () => { cleanups.delete(fn); };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [error, setError] = useState<AppError | null>(null);
  // The profile is stored WITH the uid it belongs to, so another user's profile can never be shown after a switch.
  const [prof, setProf] = useState<{ uid: string; status: ProfileStatus; value: Profile | null; error: AppError | null } | null>(null);
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [userVersion, setUserVersion] = useState(0);

  useEffect(() => {
    try {
      return onAuthStateChanged(auth(), (u) => {
        setError(null);
        setUser(u);
        setStatus(u ? "signedIn" : "signedOut");
      }, (e) => { setError(toAppError(e)); setStatus("error"); });
    } catch (e) {
      setError(toAppError(e));
      setStatus("error");
    }
  }, []);

  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!uid) { setProf(null); return; }
    setProf({ uid, status: "loading", value: null, error: null });
    try {
      return onValue(ref(db(), `profiles/${uid}`),
        (s) => { const v = s.val() as Profile | null; setProf({ uid, status: v ? "ready" : "missing", value: v, error: null }); },
        (e) => setProf({ uid, status: "error", value: null, error: toAppError(e) }));
    } catch (e) {
      setProf({ uid, status: "error", value: null, error: toAppError(e) });
    }
  }, [uid, profileAttempt]);

  const retryProfile = useCallback(() => setProfileAttempt((n) => n + 1), []);

  const refreshUser = useCallback(async () => {
    const u = auth().currentUser;
    if (!u) return;
    await u.reload();
    await u.getIdToken(true); // fresh claims (email_verified, providers) for the backend
    setUserVersion((n) => n + 1);
  }, []);

  const signOut = useCallback(async () => {
    for (const fn of Array.from(cleanups)) {
      try { await fn(); } catch { /* cleanup must not block sign-out */ }
    }
    await fbSignOut(auth());
    try { sessionStorage.clear(); } catch { /* storage may be disabled */ }
  }, []);

  const value = useMemo<AuthState>(() => {
    const mine = prof && user && prof.uid === user.uid ? prof : null;
    const profileStatus: ProfileStatus = mine?.status ?? "loading";
    const provider = user?.providerData.map((p) => p.providerId) ?? [];
    const needsVerification = !!user && !user.emailVerified && provider.includes("password") && !provider.includes("google.com");
    return {
      status, user, error, needsVerification, signOut, refreshUser, retryProfile,
      profile: mine?.value ?? null, profileStatus, profileLoaded: profileStatus !== "loading", profileError: mine?.error ?? null,
    };
    // userVersion: the User object is mutated in place by reload(); recompute derived fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, user, prof, error, signOut, refreshUser, retryProfile, userVersion]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
