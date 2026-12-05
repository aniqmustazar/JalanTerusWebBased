"use client";
import { limitToLast, orderByChild, query, ref, startAt } from "firebase/database";
import { useCallback, useEffect, useRef, useState } from "react";
import { WALKIE_MAX_BYTES, WALKIE_MAX_CLIP_MS, WALKIE_TARGET_BITRATE } from "@shared/constants";
import { REASONS, isReason } from "@shared/errors";
import type { WalkieClipMeta } from "@shared/types";
import { auth, db } from "@/lib/firebase/client";
import { walkieMediaUrl } from "@/lib/config/env";
import { clientError, toAppError, type AppError } from "@/lib/errors/appError";
import { walkieCmd } from "@/lib/repositories/commands";
import { registerSignOutCleanup } from "@/features/auth/AuthProvider";
import { useRtdbValue } from "@/hooks/useRtdb";

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export function pickRecorderMime(): string | null {
  if (typeof window === "undefined" || typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

const reasonError = (reason: string): AppError =>
  isReason(reason) ? { code: reason, ...REASONS[reason] } : { code: reason, message: "Walkie Talkie request failed.", action: "Retry.", saved: "nothing" };

type Phase = "idle" | "preparing" | "recording" | "uploading";

/**
 * Hold to record · release to send. Each gesture has an id; every async completion (permission,
 * admission, capture, upload) checks that its gesture is still the live, pressed one. Cancel, blur,
 * hidden page, unmount, sign-out or loss of permission discards unsent audio and stops the mic.
 */
export function useWalkieRecorder(roomId: string, canSend: boolean) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<AppError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const g = useRef({ id: 0, state: "idle" as "idle" | "pressing" | "released" | "cancelled" });
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const startedAt = useRef(0);

  const stopTracks = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
  };

  const cancel = useCallback((why?: string) => {
    if (g.current.state !== "pressing") return;
    g.current.state = "cancelled";
    chunks.current = [];
    try { if (rec.current && rec.current.state !== "inactive") rec.current.stop(); } catch { /* ignore */ }
    rec.current = null;
    stopTracks();
    setPhase("idle");
    if (why) setNotice(`${why} — nothing was sent.`);
  }, []);

  const upload = useCallback(async (blob: Blob, mime: string) => {
    setPhase("uploading");
    try {
      if (blob.size > WALKIE_MAX_BYTES) throw reasonError("CLIP_INVALID");
      const url = walkieMediaUrl();
      if (!url) throw clientError("CONFIG_MISSING", "NEXT_PUBLIC_FIREBASE_PROJECT_ID / NEXT_PUBLIC_WALKIE_MEDIA_URL");
      const token = await auth().currentUser?.getIdToken();
      if (!token) throw reasonError("AUTH_REQUIRED");
      const res = await fetch(`${url}?roomId=${encodeURIComponent(roomId)}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": mime.split(";")[0] }, body: blob, credentials: "omit", referrerPolicy: "no-referrer",
      });
      if (!res.ok) throw reasonError(((await res.json().catch(() => ({}))) as { reason?: string }).reason ?? "PROVIDER_UNAVAILABLE");
      setNotice("Sent. Delivery to others is best effort; a received clip is not proof it was heard.");
    } catch (e) {
      setError(e && typeof e === "object" && "code" in e ? (e as AppError) : toAppError(e));
    } finally {
      setPhase("idle");
    }
  }, [roomId]);

  const press = useCallback(async () => {
    if (g.current.state === "pressing" || phase === "uploading") return;
    setError(null); setNotice(null);
    if (!canSend) { setNotice("Sending is not allowed right now."); return; }
    const mime = pickRecorderMime();
    if (!mime) { setError({ code: "RECORDING_UNSUPPORTED", message: "This browser cannot record audio clips.", action: "Use current Chrome, Edge or Safari over HTTPS. Text and buttons still work.", saved: "nothing" }); return; }
    const id = ++g.current.id;
    g.current.state = "pressing";
    setPhase("preparing");
    const live = () => g.current.id === id && g.current.state === "pressing";
    try {
      await walkieCmd.admit(roomId); // UX admission; the upload is re-checked server-side
      if (!live()) return;
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!live()) { s.getTracks().forEach((t) => t.stop()); return; } // permission resolved after release/cancel
      stream.current = s;
      chunks.current = [];
      const r = new MediaRecorder(s, { mimeType: mime, audioBitsPerSecond: WALKIE_TARGET_BITRATE });
      rec.current = r;
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        const sendIt = g.current.id === id && g.current.state === "released";
        const blob = new Blob(chunks.current, { type: mime });
        chunks.current = [];
        stopTracks();
        rec.current = null;
        if (sendIt) { g.current.state = "idle"; void upload(blob, mime); } // submits exactly once per gesture
        else setPhase("idle");
      };
      r.start(250);
      startedAt.current = Date.now();
      setPhase("recording");
      // Hard cap: at the maximum length the clip is sent as if released.
      timer.current = window.setTimeout(() => { if (live()) { g.current.state = "released"; r.stop(); setNotice("Maximum clip length reached."); } }, WALKIE_MAX_CLIP_MS);
    } catch (e) {
      if (g.current.id !== id) return;
      g.current.state = "idle";
      stopTracks();
      setPhase("idle");
      const name = (e as { name?: string }).name;
      setError(name === "NotAllowedError" ? clientError("MIC_DENIED")
        : name === "NotFoundError" ? { code: "MIC_MISSING", message: "No microphone found.", action: "Connect a microphone or use text and buttons.", saved: "nothing" }
        : toAppError(e));
    }
  }, [canSend, phase, roomId, upload]);

  const release = useCallback(() => {
    if (g.current.state !== "pressing") return;
    const r = rec.current;
    if (!r || r.state !== "recording" || Date.now() - startedAt.current < 300) { cancel("Too short — hold the button while you speak"); return; }
    g.current.state = "released";
    r.stop();
  }, [cancel]);

  // Lifecycle stops: hidden page, window blur, unmount, sign-out, losing permission mid-hold.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState !== "visible") cancel("Page hidden"); };
    const onBlur = () => cancel("Window lost focus");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("blur", onBlur);
    const unreg = registerSignOutCleanup(() => cancel());
    return () => { document.removeEventListener("visibilitychange", onHide); window.removeEventListener("blur", onBlur); unreg(); cancel(); };
  }, [cancel]);
  useEffect(() => { if (!canSend) cancel("Sending permission changed"); }, [canSend, cancel]);

  return { phase, error, notice, press, release, cancel, supported: pickRecorderMime() !== null };
}

// ---------- Receiving ----------

/** Tiny silent WAV used only to unlock audio playback inside a user gesture (autoplay policies). */
function silentWav(): string {
  const n = 800, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, "data"); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  let bin = ""; new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
  return `data:audio/wav;base64,${btoa(bin)}`;
}

export interface Heard { clipId: string; from: string; at: number; status: "played" | "expired" | "failed" | "skipped" }

/**
 * Plays clips delivered after joining, one at a time, deduplicated, never the user's own clip.
 * Fetches through the authenticated media adapter into a Blob URL (no public URLs) and revokes it after.
 */
export function useWalkiePlayer(roomId: string, uid: string, receiveMuted: boolean, serverOffset: number) {
  const since = useRef(Date.now() + serverOffset);
  const clips = useRtdbValue<Record<string, WalkieClipMeta>>(`rooms/${roomId}/walkie`,
    (p) => query(ref(db(), p), orderByChild("createdAt"), startAt(since.current), limitToLast(20)));
  const seen = useRef(new Set<string>());
  const queue = useRef<Array<{ id: string; meta: WalkieClipMeta }>>([]);
  const audio = useRef<HTMLAudioElement | null>(null);
  const playing = useRef(false);
  const [unlocked, setUnlocked] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [nowPlaying, setNowPlaying] = useState<string | null>(null);
  const [history, setHistory] = useState<Heard[]>([]);
  const mutedRef = useRef(receiveMuted);
  mutedRef.current = receiveMuted;

  const blockedRef = useRef(false);
  blockedRef.current = blocked;

  const log = (h: Heard) => setHistory((x) => [h, ...x].slice(0, 5));

  const pump = useCallback(async () => {
    if (playing.current) return;
    const next = queue.current.shift();
    if (!next) return;
    if (mutedRef.current) { log({ clipId: next.id, from: next.meta.senderName, at: Date.now(), status: "skipped" }); void pump(); return; }
    if (next.meta.expiresAt <= Date.now() + serverOffset) { log({ clipId: next.id, from: next.meta.senderName, at: Date.now(), status: "expired" }); void pump(); return; }
    playing.current = true;
    let objectUrl: string | null = null;
    try {
      const token = await auth().currentUser?.getIdToken();
      const res = await fetch(`${walkieMediaUrl()}?roomId=${encodeURIComponent(roomId)}&clipId=${encodeURIComponent(next.id)}`, {
        headers: { Authorization: `Bearer ${token}` }, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      });
      if (!res.ok) { log({ clipId: next.id, from: next.meta.senderName, at: Date.now(), status: res.status === 410 || res.status === 404 ? "expired" : "failed" }); return; }
      objectUrl = URL.createObjectURL(await res.blob());
      const a = (audio.current ??= new Audio());
      a.src = objectUrl;
      setNowPlaying(next.meta.senderName);
      try {
        await a.play();
      } catch (e) {
        if ((e as { name?: string }).name === "NotAllowedError") { setBlocked(true); queue.current.unshift(next); return; }
        throw e;
      }
      await new Promise<void>((resolve) => { a.onended = () => resolve(); a.onerror = () => resolve(); });
      log({ clipId: next.id, from: next.meta.senderName, at: Date.now(), status: "played" });
    } catch {
      log({ clipId: next.id, from: next.meta.senderName, at: Date.now(), status: "failed" });
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setNowPlaying(null);
      playing.current = false;
      if (!blockedRef.current) void pump();
    }
  }, [roomId, serverOffset]);

  useEffect(() => {
    if (clips.status !== "ready" || !clips.value) return;
    const fresh = Object.entries(clips.value).sort(([, a], [, b]) => a.createdAt - b.createdAt)
      .filter(([id, m]) => !seen.current.has(id) && m.senderUid !== uid);
    fresh.forEach(([id]) => seen.current.add(id));
    queue.current.push(...fresh.map(([id, meta]) => ({ id, meta })));
    if (unlocked && !blocked) void pump();
  }, [clips, uid, unlocked, blocked, pump]);

  /** Deliberate user action that unlocks audio for this page. */
  const enableAudio = useCallback(async () => {
    const a = (audio.current ??= new Audio());
    a.src = silentWav();
    try { await a.play(); setUnlocked(true); setBlocked(false); blockedRef.current = false; void pump(); }
    catch { setBlocked(true); }
  }, [pump]);

  useEffect(() => () => { audio.current?.pause(); audio.current = null; queue.current = []; }, []);

  return { unlocked, blocked, enableAudio, nowPlaying, history, queueError: clips.status === "error" ? clips.error : null };
}
