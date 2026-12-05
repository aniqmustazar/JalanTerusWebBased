"use client";
// Deterministic, user-initiated speech commands (UX-01, VOTE-05/06). One utterance per button press,
// no ambient listening, no LLM. Results go through the same backend commands and checks as buttons.
// Note: Chrome's Web Speech API may send audio to a cloud speech service; this is disclosed in the UI.

export type VoiceCommand =
  | { kind: "duration"; seconds: number }
  | { kind: "mode"; mode: "timed" | "free" }
  | { kind: "doneVote" }
  | { kind: "unknown"; heard: string };

const WORDS: Record<string, number> = {
  fifteen: 15, "lima belas": 15, thirty: 30, "tiga puluh": 30, sixty: 60, "enam puluh": 60, "one minute": 60, "satu minit": 60,
  ninety: 90, "sembilan puluh": 90, "one hundred twenty": 120, "a hundred twenty": 120, "two minutes": 120, "dua minit": 120,
};

export function parseVoiceCommand(raw: string): VoiceCommand {
  const t = raw.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/\b(done vote|end voting|end vote|tamat undi|habis undi)\b/.test(t)) return { kind: "doneVote" };
  if (/\bfree control\b|\bkawalan bebas\b/.test(t)) return { kind: "mode", mode: "free" };
  if (/\btimed\b|\bberjadual\b/.test(t)) return { kind: "mode", mode: "timed" };
  const num = /\b(\d{2,3})\b/.exec(t);
  if (num) return { kind: "duration", seconds: Number(num[1]) };
  for (const [w, s] of Object.entries(WORDS)) if (t.includes(w)) return { kind: "duration", seconds: s };
  return { kind: "unknown", heard: raw };
}

type SR = { lang: string; interimResults: boolean; maxAlternatives: number; start(): void; abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null };

export function speechSupported(): boolean {
  return typeof window !== "undefined" && !!((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);
}

/** Listens for exactly one phrase. Returns an abort function. */
export function listenOnce(onText: (text: string) => void, onError: (msg: string) => void, onEnd: () => void): () => void {
  const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  if (!Ctor) { onError("Speech recognition is not supported in this browser. Use the buttons."); onEnd(); return () => undefined; }
  const r = new Ctor();
  r.lang = "en-MY";
  r.interimResults = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => onText(e.results[0]?.[0]?.transcript ?? "");
  r.onerror = (e) => onError(e.error === "not-allowed" ? "Microphone permission was denied. Use the buttons." : `Speech recognition error (${e.error}). Use the buttons.`);
  r.onend = onEnd;
  r.start();
  return () => r.abort();
}
