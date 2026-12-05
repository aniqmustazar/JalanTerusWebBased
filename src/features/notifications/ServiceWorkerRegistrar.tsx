"use client";
import { useEffect } from "react";

/** Registers the single service worker (/sw.js) where supported. Push permission is requested separately, on a user action. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}
