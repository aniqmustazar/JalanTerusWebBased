"use client";
import { useCallback, useEffect, useState } from "react";
import { deleteToken, getMessaging, getToken, isSupported } from "firebase/messaging";
import { ref, remove, serverTimestamp, set } from "firebase/database";
import { db, firebaseApp } from "@/lib/firebase/client";
import { publicEnv } from "@/lib/config/env";
import { toAppError, type AppError } from "@/lib/errors/appError";
import { registerSignOutCleanup } from "@/features/auth/AuthProvider";

export type PushStatus = "checking" | "unsupported" | "notConfigured" | "default" | "denied" | "enabled" | "error";

async function tokenKey(token: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(h)).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * SOS push (FCM Web). Permission is requested only from a button. Delivery is best effort and varies by
 * browser/OS; on iPhone/iPad, web push needs the site installed to the Home Screen (iOS 16.4+).
 */
export function usePush(uid: string | undefined) {
  const [status, setStatus] = useState<PushStatus>("checking");
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator && (await isSupported().catch(() => false));
      if (cancelled) return;
      if (!ok) { setStatus("unsupported"); return; }
      if (!publicEnv.vapidKey) { setStatus("notConfigured"); return; }
      setStatus(Notification.permission === "granted" ? "enabled" : Notification.permission === "denied" ? "denied" : "default");
    })();
    return () => { cancelled = true; };
  }, []);

  const enable = useCallback(async () => {
    if (!uid) return;
    setError(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setStatus(perm === "denied" ? "denied" : "default"); return; }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const token = await getToken(getMessaging(firebaseApp()), { vapidKey: publicEnv.vapidKey, serviceWorkerRegistration: reg });
      if (!token) throw new Error("no token");
      const key = await tokenKey(token);
      await set(ref(db(), `users/${uid}/pushTokens/${key}`), { token, createdAt: serverTimestamp(), standalone: window.matchMedia("(display-mode: standalone)").matches });
      try { localStorage.setItem("jt.pushKey", key); } catch { /* ignore */ }
      setStatus("enabled");
    } catch (e) {
      setError(toAppError(e));
      setStatus("error");
    }
  }, [uid]);

  // Sign-out: remove this browser's token so the account stops receiving SOS pushes here.
  useEffect(() => {
    if (!uid) return;
    return registerSignOutCleanup(async () => {
      let key: string | null = null;
      try { key = localStorage.getItem("jt.pushKey"); localStorage.removeItem("jt.pushKey"); } catch { /* ignore */ }
      if (key) await remove(ref(db(), `users/${uid}/pushTokens/${key}`)).catch(() => undefined);
      if (await isSupported().catch(() => false)) await deleteToken(getMessaging(firebaseApp())).catch(() => undefined);
    });
  }, [uid]);

  return { status, error, enable };
}

export const PUSH_TEXT: Record<PushStatus, string> = {
  checking: "Checking notification support…",
  unsupported: "This browser does not support web push. SOS still appears in the app while it is open. On iPhone, add jalanTerus to the Home Screen first.",
  notConfigured: "Push is not configured (NEXT_PUBLIC_FIREBASE_VAPID_KEY missing). SOS still appears in the app while it is open.",
  default: "Get SOS notifications when this page is in the background. Delivery is best effort and not guaranteed.",
  denied: "Notifications are blocked for this site. Allow them in browser settings to receive SOS pushes. In-app SOS still works.",
  enabled: "SOS notifications are enabled on this browser (best effort; a closed or offline browser may not receive them).",
  error: "Could not enable notifications.",
};
