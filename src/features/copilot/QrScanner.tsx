"use client";
import { useEffect, useRef, useState } from "react";
import { Notice } from "@/components/ui";

/** Camera QR scanner (@zxing/browser). Releases the camera on result, error or unmount. Not an authorization step. */
export function QrScanner({ onResult }: { onResult: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    let controls: { stop: () => void } | null = null;
    let cancelled = false;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setError("Camera scanning needs HTTPS (or 127.0.0.1) and a supported browser. You can open the QR link with your phone camera instead."); return; }
    (async () => {
      try {
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        if (cancelled || !video.current) return;
        controls = await new BrowserQRCodeReader().decodeFromVideoDevice(undefined, video.current, (result, _err, c) => {
          if (result && !done.current) { done.current = true; c.stop(); onResult(result.getText()); }
        });
        if (cancelled) controls.stop();
      } catch (e) {
        const name = (e as { name?: string }).name;
        setError(name === "NotAllowedError" ? "Camera permission was denied. Allow the camera for this site, or open the QR link with your phone camera." : "Could not start the camera.");
      }
    })();
    return () => { cancelled = true; controls?.stop(); };
  }, [onResult]);

  return (
    <div className="flex flex-col gap-2">
      <video ref={video} className="aspect-square w-full max-w-sm rounded-card bg-ink object-cover" muted playsInline aria-label="Camera preview for scanning the driver's QR code" />
      {error ? <Notice tone="error" title={error} /> : <p className="text-sm text-secondary">Point the camera at the driver&apos;s QR code.</p>}
    </div>
  );
}

/** Parses `https://{origin}/copilot/join#s={sessionId}&t={token}`; only same-origin links are accepted. */
export function parseCopilotLink(text: string, origin: string): { sessionId: string; token: string } | null {
  try {
    const u = new URL(text);
    if (u.origin !== origin || u.pathname !== "/copilot/join") return null;
    return parseCopilotHash(u.hash);
  } catch { return null; }
}

export function parseCopilotHash(hash: string): { sessionId: string; token: string } | null {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const s = p.get("s"), t = p.get("t");
  return s && t && /^[A-Za-z0-9_-]{6,64}$/.test(s) && /^[A-Za-z0-9_-]{32,64}$/.test(t) ? { sessionId: s, token: t } : null;
}
