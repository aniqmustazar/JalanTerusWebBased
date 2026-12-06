"use client";
// I2-07 live room audio: tap to unmute my microphone, tap again to mute. Real-time peer-to-peer WebRTC audio; Firebase
// RTDB only carries authenticated signalling (offer/answer/ICE) between ACTIVE members of this room (see Rules
// rooms/$r/rtc). No audio is stored or relayed by Firebase. Each phone connects to at most VOICE_MAX_PEERS others.
//
// Lifetime: one owner per room screen visit. Microphone capture starts only on a deliberate tap and stops on mute,
// page hide, permission loss, host moderation, Leave/removal/end (owner unmounts or `active` turns false), sign-out.
import { useCallback, useEffect, useRef, useState } from "react";
import { get, onChildAdded, onDisconnect, onValue, push, ref, remove, serverTimestamp, set, update } from "firebase/database";
import { VOICE_MAX_PEERS } from "@shared/constants";
import { canSendWalkie } from "@shared/rules";
import type { Participant, VoiceState } from "@shared/types";
import { registerSignOutCleanup } from "@/features/auth/AuthProvider";
import { SPEECH_EVENT } from "@/features/navigation/voiceGuidance";
import { db } from "@/lib/firebase/client";
import { walkieCmd } from "@/lib/repositories/commands";

export type MicState = "off" | "requesting" | "live" | "denied" | "unavailable";
export type LinkState = "unsupported" | "connecting" | "ready" | "full" | "error";

interface Peer { gen: string; pc: RTCPeerConnection; el: HTMLAudioElement; pendingIce: RTCIceCandidateInit[]; remoteSet: boolean }
interface Signal { from: string; fromGen: string; toGen: string; kind: "offer" | "answer" | "ice"; data: string }

const newGen = () => globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 20);
export const liveAudioSupported = () =>
  typeof window !== "undefined" && typeof RTCPeerConnection !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

export function useLiveAudio({ roomId, uid, active, voice, isHost, participants, hostUid }: {
  roomId: string; uid: string; active: boolean; voice: VoiceState | null; isHost: boolean;
  participants: Record<string, Participant>; hostUid: string | null;
}) {
  const [mic, setMic] = useState<MicState>("off");
  const [link, setLink] = useState<LinkState>(() => (liveAudioSupported() ? "connecting" : "unsupported"));
  const [relay, setRelay] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [incomingMuted, setIncomingMuted] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [connected, setConnected] = useState(0);

  const peers = useRef(new Map<string, Peer>());
  const track = useRef<MediaStreamTrack | null>(null);
  const meter = useRef<{ ctx: AudioContext; timer: number } | null>(null);
  const me = useRef({ gen: "", ice: [] as RTCIceServer[] });
  const announced = useRef<Record<string, { gen: string }>>({});
  // Latest render values for long-lived callbacks.
  const live = useRef({ voice, isHost, participants, hostUid, incomingMuted, ducked: false });
  live.current = { ...live.current, voice, isHost, participants, hostUid, incomingMuted };

  const base = `rooms/${roomId}/rtc`;
  const allowedToSend = (who: string) => canSendWalkie(live.current.voice, who === live.current.hostUid).ok;

  /** Receiver-side moderation: a member the host muted is not played on this phone even if their client misbehaves. */
  const applyPlayback = useCallback(() => {
    for (const [who, p] of peers.current) {
      p.el.muted = live.current.incomingMuted || !allowedToSend(who);
      try { p.el.volume = live.current.ducked ? 0.35 : 1; } catch { /* iOS: volume is read-only */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const countConnected = () => setConnected([...peers.current.values()].filter((p) => p.pc.connectionState === "connected").length);

  const signal = (to: string, toGen: string, kind: Signal["kind"], data: string) =>
    push(ref(db(), `${base}/inbox/${to}`), { from: uid, fromGen: me.current.gen, toGen, kind, data, ts: serverTimestamp() }).catch(() => undefined);

  const closePeer = (who: string) => {
    const p = peers.current.get(who);
    if (!p) return;
    peers.current.delete(who);
    p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = null;
    p.pc.close();
    p.el.srcObject = null;
    p.el.remove();
    countConnected();
  };

  const play = (el: HTMLAudioElement) => el.play().then(() => setPlaybackBlocked(false), () => setPlaybackBlocked(true));

  const openPeer = (who: string, gen: string): Peer => {
    closePeer(who);
    const pc = new RTCPeerConnection({ iceServers: me.current.ice });
    const el = document.createElement("audio");
    el.autoplay = true;
    el.setAttribute("playsinline", "");
    el.hidden = true;
    document.body.appendChild(el); // attached: some mobile browsers only play MediaStreams from in-document elements
    const peer: Peer = { gen, pc, el, pendingIce: [], remoteSet: false };
    peers.current.set(who, peer);
    pc.onicecandidate = (e) => { if (e.candidate) void signal(who, gen, "ice", JSON.stringify(e.candidate.toJSON())); };
    pc.ontrack = (e) => { el.srcObject = e.streams[0] ?? new MediaStream([e.track]); applyPlayback(); void play(el); };
    pc.onconnectionstatechange = () => {
      countConnected();
      // The offerer rebuilds a failed link (e.g. network switch); the answerer waits for the new offer.
      if (pc.connectionState === "failed" && uid < who && peers.current.get(who)?.pc === pc) {
        window.setTimeout(() => { if (peers.current.get(who)?.pc === pc) void offer(who, gen); }, 1500);
      }
    };
    applyPlayback();
    return peer;
  };

  const attachTrack = async (p: Peer) => {
    const t = p.pc.getTransceivers()[0];
    if (!t) return;
    t.direction = "sendrecv";
    await t.sender.replaceTrack(track.current).catch(() => undefined);
  };

  async function offer(who: string, gen: string) {
    const p = openPeer(who, gen);
    p.pc.addTransceiver("audio", { direction: "sendrecv" });
    await attachTrack(p);
    const o = await p.pc.createOffer();
    await p.pc.setLocalDescription(o);
    void signal(who, gen, "offer", JSON.stringify(o));
  }

  async function onSignal(s: Signal) {
    if (s.toGen !== me.current.gen || s.from === uid) return;
    if (live.current.participants[s.from]?.status !== "active") return;
    let p = peers.current.get(s.from);
    if (s.kind === "offer") {
      if (uid < s.from) return; // I am the offerer for this pair; a glaring offer is ignored
      p = openPeer(s.from, s.fromGen);
      await p.pc.setRemoteDescription(JSON.parse(s.data) as RTCSessionDescriptionInit);
      p.remoteSet = true;
      await attachTrack(p);
      const a = await p.pc.createAnswer();
      await p.pc.setLocalDescription(a);
      void signal(s.from, s.fromGen, "answer", JSON.stringify(a));
    } else if (!p || p.gen !== s.fromGen) {
      return; // stale generation: the peer rejoined or this link was replaced
    } else if (s.kind === "answer") {
      if (p.pc.signalingState !== "have-local-offer") return;
      await p.pc.setRemoteDescription(JSON.parse(s.data) as RTCSessionDescriptionInit);
      p.remoteSet = true;
    } else {
      const c = JSON.parse(s.data) as RTCIceCandidateInit;
      if (!p.remoteSet) { p.pendingIce.push(c); return; }
      await p.pc.addIceCandidate(c).catch(() => undefined);
      return;
    }
    for (const c of p.pendingIce.splice(0)) await p.pc.addIceCandidate(c).catch(() => undefined);
  }

  /** Connect to every announced ACTIVE member, drop everyone else. Runs on peer and participant changes. */
  function syncPeers() {
    if (!me.current.gen) return;
    const all = announced.current;
    for (const who of [...peers.current.keys()]) {
      if (!all[who] || live.current.participants[who]?.status !== "active") closePeer(who);
    }
    for (const [who, p] of Object.entries(all)) {
      if (who === uid || live.current.participants[who]?.status !== "active") continue;
      const cur = peers.current.get(who);
      if (cur && cur.gen === p.gen) continue;
      if (uid < who) void offer(who, p.gen).catch(() => undefined);
      else if (cur) closePeer(who); // the peer rejoined: wait for its new offer
    }
  }

  // ---- Microphone ----
  const stopMeter = () => { if (meter.current) { window.clearInterval(meter.current.timer); void meter.current.ctx.close().catch(() => undefined); meter.current = null; } setSpeaking(false); };
  const micOff = useCallback((why?: string, state: MicState = "off") => {
    track.current?.stop();
    track.current = null;
    stopMeter();
    for (const p of peers.current.values()) void attachTrack(p);
    setMic(state);
    if (why) setNotice(why);
    if (me.current.gen) void update(ref(db(), `${base}/peers/${uid}`), { mic: false, ts: serverTimestamp() }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, uid]);

  const micOn = useCallback(async () => {
    const c = canSendWalkie(live.current.voice, live.current.isHost);
    if (!c.ok) { setNotice(c.reason === "MUTED_BY_HOST" ? "The host has muted members." : "Room audio is turned off by the host."); return; }
    if (link === "unsupported") { setMic("unavailable"); return; }
    setNotice(null);
    setMic("requesting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
      setMic(denied ? "denied" : "unavailable");
      setNotice(denied ? "Microphone blocked. Allow it in your browser's site settings, then tap again." : "No microphone is available on this device.");
      return;
    }
    const t = stream.getAudioTracks()[0];
    track.current = t;
    t.onended = () => micOff("Microphone stopped (device changed or permission removed). Tap to talk again.");
    for (const p of peers.current.values()) await attachTrack(p);
    // Cheap speech detector: one analyser sampled 6×/s (no animation loop), only while live.
    try {
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(new MediaStream([t])).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const timer = window.setInterval(() => {
        an.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        setSpeaking(peak > 14);
      }, 160);
      meter.current = { ctx, timer };
    } catch { /* level pulse is optional */ }
    setMic("live");
    void update(ref(db(), `${base}/peers/${uid}`), { mic: true, ts: serverTimestamp() }).catch(() => undefined);
  }, [base, uid, link, micOff]);

  const toggleMic = useCallback(() => { if (mic === "live" || mic === "requesting") micOff(); else void micOn(); }, [mic, micOn, micOff]);

  // Host moderation turns my microphone off promptly (receivers also stop playing me).
  useEffect(() => {
    applyPlayback();
    if (mic === "live" && !canSendWalkie(voice, isHost).ok) micOff("The host turned off sending. Your microphone is off.");
  }, [voice, isHost, mic, micOff, applyPlayback, incomingMuted]);

  // Leaving the foreground ends capture; we come back muted (no hidden microphone).
  useEffect(() => {
    const on = () => {
      if (document.visibilityState === "hidden" && track.current) micOff("Microphone muted while the app was in the background.");
      if (document.visibilityState === "visible") for (const p of peers.current.values()) if (p.el.paused && p.el.srcObject) void play(p.el);
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [micOff]);

  // Navigation speech ducks incoming room audio.
  useEffect(() => {
    const on = (e: Event) => { live.current.ducked = !!(e as CustomEvent<boolean>).detail; applyPlayback(); };
    window.addEventListener(SPEECH_EVENT, on);
    return () => window.removeEventListener(SPEECH_EVENT, on);
  }, [applyPlayback]);

  // ---- Join / leave the room's audio mesh ----
  useEffect(() => {
    if (!active || !liveAudioSupported()) return;
    let stopped = false;
    const unsubs: Array<() => void> = [];
    const peerRef = ref(db(), `${base}/peers/${uid}`);
    setLink("connecting");
    (async () => {
      const ice = await walkieCmd.ice(roomId);
      const others = (await get(ref(db(), `${base}/peers`))).val() as Record<string, unknown> | null;
      if (stopped) return;
      // shortcut: the peer cap is enforced by each client, not Rules; a modified client could exceed it. Upgrade: SFU.
      if (Object.keys(others ?? {}).filter((k) => k !== uid).length >= VOICE_MAX_PEERS) { setLink("full"); return; }
      await remove(ref(db(), `${base}/inbox/${uid}`)); // old signals belong to an older generation
      await onDisconnect(peerRef).remove();
      if (stopped) return;
      // A new generation per visit: rejoining never reuses an old pairing, and stale signals are ignored.
      me.current = { gen: newGen(), ice: ice.iceServers as RTCIceServer[] };
      setRelay(ice.relay);
      const gen = me.current.gen;
      await set(peerRef, { gen, mic: false, ts: serverTimestamp() });
      if (stopped) { if (me.current.gen === gen || !me.current.gen) void remove(peerRef).catch(() => undefined); return; }
      setLink("ready");
      const inbox = ref(db(), `${base}/inbox/${uid}`);
      unsubs.push(onChildAdded(inbox, (snap) => {
        void remove(snap.ref).catch(() => undefined);
        void onSignal(snap.val() as Signal).catch(() => undefined);
      }));
      unsubs.push(onValue(ref(db(), `${base}/peers`), (snap) => {
        announced.current = (snap.val() ?? {}) as Record<string, { gen: string }>;
        syncPeers();
      }, () => setLink("error")));
    })().catch(() => { if (!stopped) setLink("error"); });

    const teardown = () => {
      stopped = true;
      unsubs.forEach((u) => u());
      for (const who of [...peers.current.keys()]) closePeer(who);
      track.current?.stop();
      track.current = null;
      stopMeter();
      setMic("off");
      void onDisconnect(peerRef).cancel().catch(() => undefined);
      void remove(peerRef).catch(() => undefined);
      me.current.gen = "";
      announced.current = {};
    };
    const unreg = registerSignOutCleanup(teardown);
    return () => { unreg(); teardown(); };
    // offer/onSignal/closePeer read refs only; re-running on their identity would tear the mesh down every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, roomId, uid, base]);

  // Members who stop being active (Leave, removal) are dropped right away; newly loaded members are connected.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => syncPeers(), [participants]);

  const enablePlayback = () => { for (const p of peers.current.values()) void play(p.el); };

  return { mic, toggleMic, link, relay, notice, incomingMuted, setIncomingMuted, playbackBlocked, enablePlayback, speaking, connected };
}
export type LiveAudio = ReturnType<typeof useLiveAudio>;
