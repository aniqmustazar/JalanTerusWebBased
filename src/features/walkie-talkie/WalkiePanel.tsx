"use client";
// I2-07 room audio controls. The floating button is MY microphone (tap = unmute, tap again = mute). Incoming audio is a
// separate, personal setting in "My Walkie Talkie". Host moderation (HostPanel) can stop sending; it can never open a mic.
import { IconButton } from "@/components/icons/AppIcon";
import { Button, Notice, Pill } from "@/components/ui";
import type { LiveAudio } from "./useLiveAudio";

const MIC_LABEL = {
  off: "Walkie Talkie — microphone muted. Tap to talk",
  requesting: "Walkie Talkie — asking for the microphone…",
  live: "Walkie Talkie — microphone ON. Tap to mute",
  denied: "Walkie Talkie — microphone blocked. Tap to retry",
  unavailable: "Walkie Talkie — no microphone available",
} as const;

/** Floating mic toggle: glowing ring only while capture is really live; a pulse only while speech is detected. */
export function WalkieButton({ audio }: { audio: LiveAudio }) {
  const live = audio.mic === "live";
  const fx = live ? `mic-live ${audio.speaking ? "mic-speaking" : ""}` : audio.mic === "denied" ? "ring-4 ring-danger" : "";
  return (
    <div className="relative">
      <IconButton icon="walkie" size="lg" aria-pressed={live} busy={audio.mic === "requesting"}
        disabled={audio.link === "unsupported" || audio.link === "full"} label={MIC_LABEL[audio.mic]} onClick={audio.toggleMic} className={fx} />
      <span aria-hidden className={`absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-1.5 text-[0.65rem] font-bold leading-4 ${live ? "bg-primary text-white" : "bg-surface text-secondary"}`}>
        {live ? "LIVE" : "MUTED"}
      </span>
    </div>
  );
}

/** "My Walkie Talkie" (member sheet above Leave, host settings above Host controls). Personal: affects this phone only. */
export function MyWalkieSettings({ audio }: { audio: LiveAudio }) {
  const status = audio.link === "unsupported" ? <Pill tone="neutral" symbol="⊘">Not supported in this browser</Pill>
    : audio.link === "full" ? <Pill tone="amber" symbol="!">Voice is full in this room</Pill>
    : audio.link === "error" ? <Pill tone="red" symbol="✕">Voice could not connect</Pill>
    : audio.link === "connecting" ? <Pill tone="neutral" symbol="…">Connecting…</Pill>
    : <Pill symbol="✓">{audio.connected} connected</Pill>;
  return (
    <section aria-labelledby="mywt-h" className="flex flex-col gap-2 rounded-card border border-outline p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="mywt-h" className="font-bold">My Walkie Talkie</h3>
        <span className="flex flex-wrap gap-1">
          {status}
          <Pill tone={audio.mic === "live" ? "teal" : "neutral"} symbol={audio.mic === "live" ? "🎙" : "🔇"}>{audio.mic === "live" ? "My mic: on" : "My mic: muted"}</Pill>
        </span>
      </div>
      <Button variant={audio.incomingMuted ? "primary" : "outline"} size="lg" aria-pressed={audio.incomingMuted} onClick={() => audio.setIncomingMuted(!audio.incomingMuted)}>
        {audio.incomingMuted ? "Unmute incoming room audio" : "Mute incoming room audio on my phone"}
      </Button>
      <p className="text-xs text-secondary">Only affects your phone. Muting incoming audio does not turn your microphone on or off — use the floating Walkie Talkie button for that.</p>
      {audio.playbackBlocked ? <Button variant="secondary" size="lg" onClick={audio.enablePlayback}>Enable room audio</Button> : null}
      {audio.link === "ready" && !audio.relay
        ? <Notice tone="wait" title="Voice relay not configured">Talking works best on the same Wi-Fi. On mobile data some phones may not connect until the app owner sets up TURN.</Notice> : null}
      {audio.notice ? <p role="status" className="text-sm">{audio.notice}</p> : null}
    </section>
  );
}
