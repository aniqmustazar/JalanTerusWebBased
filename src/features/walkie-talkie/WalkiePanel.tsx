"use client";
import { useState } from "react";
import { REASONS } from "@shared/errors";
import { canSendWalkie } from "@shared/rules";
import type { VoiceState } from "@shared/types";
import { Button, Card, ErrorNotice, Notice, Pill } from "@/components/ui";
import { useServerTimeOffset } from "@/hooks/useRtdb";
import { useWalkiePlayer, useWalkieRecorder } from "./useWalkie";

/**
 * Walkie Talkie — Hold to record · release to send.
 * Personal send mute (default ON when joining) and receive mute are separate, local choices.
 * Unmuting only makes you eligible to use the hold button; nothing records until you press and hold.
 */
export function WalkiePanel({ roomId, uid, isHost, voice }: { roomId: string; uid: string; isHost: boolean; voice: VoiceState | null }) {
  const [sendMuted, setSendMuted] = useState(true);
  const [receiveMuted, setReceiveMuted] = useState(false);
  const permission = canSendWalkie(voice, isHost);
  const canSend = permission.ok && !sendMuted;
  const offset = useServerTimeOffset();
  const rec = useWalkieRecorder(roomId, canSend);
  const player = useWalkiePlayer(roomId, uid, receiveMuted, offset);
  const exceptions = voice?.exceptions ? Object.keys(voice.exceptions).length : 0;
  const recording = rec.phase === "recording";

  return (
    <Card aria-labelledby="wt-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="wt-h" className="text-heading font-bold">Walkie Talkie</h2>
        <span className="flex flex-wrap gap-1">
          {!voice?.enabled ? <Pill tone="neutral" symbol="⊘">Off (host)</Pill>
            : voice.muteAll && exceptions ? <Pill tone="amber" symbol="!">Mute All · voting exception</Pill>
            : voice.muteAll ? <Pill tone="amber" symbol="!">Muted by host</Pill>
            : <Pill symbol="✓">On</Pill>}
          <Pill tone={sendMuted ? "neutral" : "teal"} symbol={sendMuted ? "🔇" : "🎙"}>{sendMuted ? "You: muted" : "You: can send"}</Pill>
        </span>
      </div>
      <p className="text-sm text-secondary">Hold to record · release to send. Clips are short and expire after a few minutes. There is no recording library or replay history.</p>

      {!permission.ok ? <div className="mt-3"><Notice tone="wait" title={REASONS[permission.reason].message}>{REASONS[permission.reason].action} Buttons and text still work for every core task.</Notice></div> : null}

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Button variant={sendMuted ? "primary" : "outline"} size="lg" disabled={!permission.ok} aria-pressed={!sendMuted}
          onClick={() => setSendMuted((m) => !m)}>{sendMuted ? "Unmute (allow me to send)" : "Mute my sending"}</Button>
        <Button variant="outline" size="lg" aria-pressed={receiveMuted} onClick={() => setReceiveMuted((m) => !m)}>{receiveMuted ? "Unmute incoming clips" : "Mute incoming clips"}</Button>
      </div>

      {rec.supported ? (
        <button
          type="button"
          disabled={!canSend || rec.phase === "uploading"}
          aria-label={recording ? "Recording. Release to send. Press Escape to cancel." : "Hold to record, release to send"}
          aria-describedby="wt-help"
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); void rec.press(); }}
          onPointerUp={() => rec.release()}
          onPointerCancel={() => rec.cancel("Press interrupted")}
          onLostPointerCapture={() => rec.cancel("Press interrupted")}
          onKeyDown={(e) => {
            if (e.key === "Escape") { rec.cancel("Cancelled"); return; }
            if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); void rec.press(); }
          }}
          onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); rec.release(); } }}
          onBlur={() => rec.cancel("Button lost focus")}
          onContextMenu={(e) => e.preventDefault()}
          className={`mt-3 flex min-h-[8.5rem] w-full touch-none select-none flex-col items-center justify-center rounded-card border-4 text-driver font-bold disabled:cursor-not-allowed disabled:border-outline disabled:bg-outline disabled:text-secondary ${recording ? "border-danger bg-pale-danger text-danger" : "border-primary bg-pale-teal text-primary"}`}
        >
          <span aria-hidden className="text-3xl">{recording ? "●" : "🎙"}</span>
          {rec.phase === "preparing" ? "Getting microphone…" : recording ? "Recording — release to send" : rec.phase === "uploading" ? "Sending…" : "Hold to record · release to send"}
        </button>
      ) : (
        <div className="mt-3"><Notice tone="wait" title="This browser cannot record audio clips">You can still hear clips and use every other feature.</Notice></div>
      )}
      <p id="wt-help" className="mt-1 text-xs text-secondary">Keyboard: hold Space or Enter, release to send, Escape cancels. Switching tabs or apps cancels an unsent clip. Speak only when safely able to.</p>
      {rec.notice ? <p role="status" className="mt-2 text-sm">{rec.notice}</p> : null}
      {rec.error ? <div className="mt-2"><ErrorNotice error={rec.error} /></div> : null}

      <div className="mt-4 flex flex-col gap-2" aria-live="polite">
        {!player.unlocked || player.blocked ? (
          <Button variant="secondary" size="lg" onClick={() => void player.enableAudio()}>Tap to enable audio</Button>
        ) : <Pill symbol="🔊">Audio enabled</Pill>}
        {player.nowPlaying ? <p className="font-semibold">Playing clip from {player.nowPlaying}</p> : null}
        {player.history.length ? (
          <ul className="text-sm text-secondary">
            {player.history.map((h) => <li key={`${h.clipId}-${h.at}`}>{h.from}: {h.status === "played" ? "played on this device" : h.status === "expired" ? "expired before playback" : h.status === "skipped" ? "skipped (incoming muted)" : "could not be played"}</li>)}
          </ul>
        ) : null}
        {player.queueError ? <ErrorNotice error={player.queueError} /> : null}
      </div>
    </Card>
  );
}
