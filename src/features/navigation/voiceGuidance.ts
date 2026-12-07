"use client";
// I2-02 spoken turn guidance with the browser's Web Speech API (speech SYNTHESIS only: no microphone, no recognition,
// no API key, no paid voice). The text comes from the Google Routes instructions already on screen. One owner per
// mounted guidance banner = one per active journey on this device. Foreground only; voices depend on the device.
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_FIX_AGE_MS } from "@shared/constants";
import type { NavView } from "@shared/guidance";
import { maneuverWords } from "./ManeuverIcon";

/** Broadcast while a sentence is spoken so live room audio can duck under it (window event, no shared state). */
export const SPEECH_EVENT = "jt-speech";

const PREF = "jt.voiceGuidance";

/** Announcement bands, nearest last: each manoeuvre is spoken at most once per band. */
export const BANDS = [1000, 300, 60] as const;
export function bandFor(distanceM: number): number | null {
  for (let i = BANDS.length - 1; i >= 0; i--) if (distanceM <= BANDS[i]) return i;
  return null;
}

export function spokenDistance(m: number): string {
  if (m >= 950) { const km = Math.round(m / 100) / 10; return `${km} ${km === 1 ? "kilometre" : "kilometres"}`; }
  const r = m >= 100 ? Math.round(m / 50) * 50 : Math.max(10, Math.round(m / 10) * 10);
  return `${r} metres`;
}

/** Plain speech text from an instruction that may contain markup or line breaks. */
export function plainInstruction(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "and").replace(/\s+/g, " ").trim();
}

/**
 * What to say for this fix, or null. `spoken` holds "<step>:<band>" and "arrived" keys already announced for the
 * current route; replacing the route clears it (so a reroute never replays the old route's backlog).
 */
export function nextAnnouncement(view: NavView, spoken: Set<string>, where: string, targetIsStop: boolean): { key: string; text: string } | null {
  if (view.status === "arrived") {
    return spoken.has("arrived") ? null : { key: "arrived", text: targetIsStop ? `Arriving at stop ${where}.` : `You have arrived at ${where}.` };
  }
  if (view.status !== "tracking" || !view.next) return null;
  const band = bandFor(view.next.distanceM);
  if (band === null) return null;
  const key = `${view.stepIndex}:${band}`;
  // A nearer band supersedes farther ones (no "in 1 km" after "in 300 m").
  for (let b = band; b < BANDS.length; b++) if (spoken.has(`${view.stepIndex}:${b}`)) return null;
  const what = plainInstruction(view.next.instruction) || maneuverWords(view.next.maneuver);
  return { key, text: band === BANDS.length - 1 ? `${what}.` : `In ${spokenDistance(view.next.distanceM)}, ${what}.` };
}

export type VoiceState = "unsupported" | "off" | "on" | "blocked";

// English voices only. Never fall back to the phone's default voice: on many Malaysian phones that is a Malay voice
// reading English text. With no English voice, say() sends lang "en-GB" and the phone's engine picks its own.
// Some Android browsers report tags as "en_GB", so "_" counts as "-".
function pickVoice(): SpeechSynthesisVoice | null {
  const vs = window.speechSynthesis.getVoices();
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace("_", "-");
  return vs.find((v) => tag(v) === "en-GB") ?? vs.find((v) => tag(v).startsWith("en-")) ?? null;
}

const announceDucking = (on: boolean) => window.dispatchEvent(new CustomEvent(SPEECH_EVENT, { detail: on }));

export function useVoiceGuidance(o: { view: NavView | null; routeKey: unknown; active: boolean; fixAt: number | null; where: string; targetIsStop: boolean }) {
  const [state, setState] = useState<VoiceState>("off");
  const spoken = useRef(new Set<string>());
  const voice = useRef<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) { setState("unsupported"); return; }
    let pref = "on";
    try { pref = localStorage.getItem(PREF) ?? "on"; } catch { /* default on */ }
    setState(pref === "off" ? "off" : "on");
    const load = () => { voice.current = pickVoice(); };
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => { window.speechSynthesis.removeEventListener("voiceschanged", load); window.speechSynthesis.cancel(); announceDucking(false); };
  }, []);

  const say = useCallback((text: string) => {
    const u = new SpeechSynthesisUtterance(text);
    if (voice.current) { u.voice = voice.current; u.lang = voice.current.lang; } else u.lang = "en-GB";
    u.rate = 1;
    u.onstart = () => announceDucking(true);
    u.onend = () => announceDucking(false);
    u.onerror = (e) => { announceDucking(false); if (e.error === "not-allowed") setState("blocked"); };
    window.speechSynthesis.cancel(); // never a queue: only the current instruction is spoken
    window.speechSynthesis.speak(u);
  }, []);

  // New route (reroute, new leg, arrival target change): forget what was said and stop any obsolete sentence.
  useEffect(() => {
    spoken.current = new Set();
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, [o.routeKey]);

  // Not navigating (preview, paused, stopped): nothing queued, nothing playing.
  useEffect(() => { if (!o.active && typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); }, [o.active]);

  useEffect(() => {
    if (state !== "on" || !o.active || !o.view || o.fixAt === null || Date.now() - o.fixAt > MAX_FIX_AGE_MS) return;
    const a = nextAnnouncement(o.view, spoken.current, o.where, o.targetIsStop);
    if (!a) return;
    spoken.current.add(a.key);
    say(a.text);
    // one decision per fix/view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.view, state, o.active]);

  /** The tap itself is the user gesture some browsers (iOS Safari) need before speech is allowed. */
  const toggle = useCallback(() => {
    if (state === "unsupported") return;
    const next = state === "on" ? "off" : "on";
    try { localStorage.setItem(PREF, next); } catch { /* session only */ }
    setState(next);
    if (next === "off") { window.speechSynthesis.cancel(); announceDucking(false); }
    else say("Voice guidance on.");
  }, [state, say]);

  return { state, toggle };
}
