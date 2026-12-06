"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { LOCATION_STALE_MS, MAX_ACCURACY_M } from "@shared/constants";
import { isExpired } from "@shared/expiry";
import { formatAge } from "@shared/guidance";
import { withIds, type Stop } from "@shared/journey";
import { hostFixAgeMs } from "@shared/rules";
import type { SharedRoute } from "@shared/types";
import { BackButton, ImmersiveHeader, MapOverlay, MapShell, Sheet } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { Button, ErrorNotice, Notice, Pill, Spinner, useCommand } from "@/components/ui";
import { BrandMark, FloatingNav } from "@/components/AppShell";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { usePresence, type Position } from "@/features/locations/useLocation";
import { GuidanceBanner, GuidanceCard, useNavSession } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { computeRecovery, ConvoyRoutePanel, InitialRouteForm, personalReroute, type PersonalNav } from "@/features/navigation/RoutePanel";
import { useStopArrival } from "@/features/navigation/useNavigation";
import { expiryText } from "@/features/rooms/RejoinRooms";
import { HostPanel } from "@/features/rooms/HostPanel";
import { MembersPanel } from "@/features/rooms/MembersPanel";
import { useActiveRoom } from "@/features/rooms/ActiveRoom";
import { useOwnParticipation, useRoomData } from "@/features/rooms/useRoom";
import { SosDialogs, SosSheet, useSosAlerts, type SosStep } from "@/features/sos/SosPanel";
import { useSosSender } from "@/features/sos/useSosSender";
import { roundInPlay, useLatestRound, VoteSheet, type VoteStep } from "@/features/voting/VotingPanel";
import { useLiveAudio } from "@/features/walkie-talkie/useLiveAudio";
import { MyWalkieSettings, WalkieButton } from "@/features/walkie-talkie/WalkiePanel";
import { useNow, useServerTimeOffset } from "@/hooks/useRtdb";
import { appOrigin } from "@/lib/config/env";
import { roomsCmd } from "@/lib/repositories/commands";

type RoomSheet =
  | { k: "invite" } | { k: "code" } | { k: "firstDest" } | { k: "route"; back?: boolean } | { k: "members" } | { k: "music" } | { k: "leave" }
  | { k: "sos"; step: SosStep; back?: boolean } | { k: "vote"; step: VoteStep; back?: boolean };

/** Keeps the screen awake while in the room (best effort; unsupported browsers just ignore it). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = () => navigator.wakeLock.request("screen").then((l) => { lock = l; }).catch(() => undefined);
    void acquire();
    const again = () => { if (document.visibilityState === "visible") void acquire(); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void lock?.release().catch(() => undefined); };
  }, [on]);
}

/** Convoy stops are shared, but reaching one is personal: each member's reached stops live in this tab only. */
function useDoneStops(roomId: string, uid: string) {
  const key = `jt.doneStops.${roomId}.${uid}`;
  const [done, setDone] = useState<Set<string>>(new Set());
  useEffect(() => { try { setDone(new Set(JSON.parse(sessionStorage.getItem(key) ?? "[]") as string[])); } catch { /* ignore */ } }, [key]);
  const add = (sid: string) => setDone((d) => {
    const n = new Set(d).add(sid);
    try { sessionStorage.setItem(key, JSON.stringify([...n])); } catch { /* ignore */ }
    return n;
  });
  return { done, add };
}

type Rails = Pick<Parameters<typeof MapOverlay>[0], "topLeft" | "topRight" | "bottomLeft" | "bottomRight">;

/** Navigation on the convoy route or a personal route (recovery, SOS): banner on top, compact card that expands to route choice. */
function RoomNav({ shared, personal, position, paused, markers, rails, setPersonal, stopGuidance, onExpand, nextStop, onStopReached, onPersonalArrived }: {
  shared: SharedRoute | null; personal: PersonalNav | null; position: Position | null; paused: boolean; markers: MapMarker[]; rails: Rails;
  setPersonal: (p: PersonalNav | null) => void; stopGuidance: () => void; onExpand: () => void;
  nextStop: Stop | null; onStopReached: (sid: string) => void; onPersonalArrived: (p: PersonalNav) => void;
}) {
  const route = personal ? personal.geometry : shared!;
  const nav = useNavSession<PersonalNav>({
    route, position, initialMode: "follow",
    // Following the shared convoy route never switches to a personal route by itself; the user taps Reroute.
    autoReroute: !!personal,
    fetch: personal ? personalReroute(personal, shared) : shared ? (o, aheadOf) => computeRecovery(shared, "ownRoute", o, aheadOf) : undefined,
    apply: setPersonal,
  });
  // The convoy polyline spans every stop, so a stop counts by straight-line distance only (legRemainingM = null); the
  // convoy destination and a personal route's end also count along the route (I2-11). Reaching them is personal.
  const target: Stop | null = personal ? { ...personal.dest, placeId: "personal", name: "personal", sid: "personal" }
    : nextStop ?? (shared ? { ...shared.destination, sid: destKey(shared) } : null);
  useStopArrival(target, nav.progress.view, position, personal || !nextStop ? nav.progress.view?.remainingM ?? null : null,
    (sid) => (personal && sid === "personal" ? onPersonalArrived(personal) : onStopReached(sid)));
  const destinationName = personal?.purpose === "toSos" ? "SOS location" : personal?.purpose === "returnToConvoy" ? "the convoy route" : (nextStop ?? shared!.destination).name;
  return (
    <MapView markers={[...markers, ...(position ? [{ id: "me", position, label: "You", kind: "me" as const, heading: nav.heading }] : [])]}
      polyline={shared?.polyline} personalPolyline={personal?.geometry.polyline} center={position} nav={nav.mapNav} immersive>
      <MapOverlay {...rails}
        top={<GuidanceBanner session={nav} destinationName={destinationName} paused={paused} targetIsStop={!personal && !!nextStop} />}
        bottom={<GuidanceCard session={nav} title={personal ? `${personal.label} — convoy route unchanged` : `Convoy route v${shared!.version}`}
          onStop={() => (personal ? setPersonal(null) : stopGuidance())} onExpand={onExpand} expandLabel="Route choices" />} />
    </MapView>
  );
}

const destKey = (r: SharedRoute) => `dest:${r.routeId}`;

/**
 * I2-09: the invite link is prepared BEFORE the tap (fetched once per room/entry mode), so the copy button writes the
 * clipboard inside the tap itself — browsers (Safari especially) refuse clipboard writes after an async gap. Without a
 * prepared link, ClipboardItem with a promise keeps the gesture where supported. "Copied" appears only after success.
 */
function useInviteLink(roomId: string, enabled: boolean, entryMode: string | undefined) {
  const [link, setLink] = useState<{ url: string | null; error: boolean } | null>(null);
  const load = useMemo(() => async (): Promise<string | null> => {
    const r = await roomsCmd.getInvite(roomId);
    return r.inviteToken ? `${appOrigin()}/join/${r.code}#invite=${r.inviteToken}` : null;
  }, [roomId]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setLink(null);
    load().then((url) => { if (live) setLink({ url, error: false }); }, () => { if (live) setLink({ url: null, error: true }); });
    return () => { live = false; };
  }, [enabled, entryMode, load]);
  /** Call directly from the click handler. Resolves to the link and whether the clipboard accepted it. */
  const copy = async (): Promise<{ url: string | null; copied: boolean }> => {
    if (link && !link.error) {
      if (!link.url) return { url: null, copied: false };
      try { await navigator.clipboard.writeText(link.url); return { url: link.url, copied: true }; } catch { return { url: link.url, copied: false }; }
    }
    const pending = load();
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": pending.then((u) => { if (!u) throw new Error("no link"); return new Blob([u], { type: "text/plain" }); }) })]);
        return { url: await pending, copied: true };
      } catch { /* fall through to the visible link */ }
    }
    const url = await pending.catch(() => null);
    return { url, copied: false };
  };
  return { copy };
}

type InviteResult = { k: "busy" } | { k: "done"; url: string | null; copied: boolean } | { k: "error" };

function InviteSheet({ result, onClose }: { result: InviteResult; onClose: () => void }) {
  const [manual, setManual] = useState<boolean | null>(null);
  const copied = (result.k === "done" && result.copied) || manual === true;
  // A confirmed copy closes itself after ~5 s; a manual-copy link stays until dismissed.
  useEffect(() => { if (!copied) return; const t = window.setTimeout(onClose, 5000); return () => window.clearTimeout(t); }, [copied, onClose]);
  return (
    <Sheet title="Invite link" onClose={onClose}>
      <div aria-live="polite" className="flex flex-col gap-2">
        {result.k === "busy" ? <Spinner label="Copying invite link…" /> : null}
        {result.k === "done" && result.url ? (
          copied ? <Notice tone="success" title="Invite link copied">Paste it in any chat. Closing in a few seconds.</Notice> : (
            <Notice tone="info" title="Your browser did not allow automatic copying">
              <span className="block select-all break-all">{result.url}</span>
              <Button variant="outline" className="mt-2" onClick={() => navigator.clipboard.writeText(result.url!).then(() => setManual(true), () => setManual(false))}>Copy link</Button>
              {manual === false ? <span className="mt-1 block">Still blocked — press and hold the link above to copy it.</span> : null}
            </Notice>
          )
        ) : null}
        {result.k === "done" && !result.url ? <Notice tone="info" title="Link access is disabled for this room">Share the room code instead.</Notice> : null}
        {result.k === "error" ? <Notice tone="error" title="No invite link — share the room code instead">The link could not be loaded. Check your connection.</Notice> : null}
        <p className="text-sm text-secondary">New people still need to be within 100 m of the host.</p>
      </div>
    </Sheet>
  );
}

function Room() {
  const { roomId } = useParams<{ roomId: string }>();
  const router = useRouter();
  const focusSos = useSearchParams().get("sos");
  const { user } = useAuth();
  const uid = user!.uid;
  const { part, request } = useOwnParticipation(roomId, uid);
  const activeMember = part.status === "ready" && part.value?.status === "active";
  const room = useRoomData(roomId, activeMember);
  const v = room.values;
  const offset = useServerTimeOffset();
  const now = useNow(1000) + offset;
  // I2-10: location sharing is required while you are an active member — there is no Stop control. The app-wide
  // owner (ActiveRoom) keeps it requested across app tabs; Leave/end/expiry/sign-out stop it.
  const active = useActiveRoom();
  const enterRoom = active.enter;
  const roomName = v.meta?.name;
  useEffect(() => { if (activeMember && roomName) enterRoom({ roomId, name: roomName }); }, [activeMember, roomName, roomId, enterRoom]);
  const own = active.room?.roomId === roomId;
  const loc = own ? active.loc : { position: null, error: null, paused: false, lastSentAt: null };
  const [personal, setPersonalRaw] = useState<PersonalNav | null>(null);
  const [following, setFollowing] = useState(false);
  const [sheet, setSheet] = useState<RoomSheet | null>(null);
  const [invite, setInvite] = useState<InviteResult>({ k: "busy" });
  const [arrivalNote, setArrivalNote] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const connected = usePresence(roomId, uid, activeMember);
  useWakeLock(activeMember);
  const sender = useSosSender(roomId, uid, loc.position);
  const alerts = useSosAlerts(roomId, uid, v);
  const latestRound = useLatestRound(roomId, activeMember);
  const latest = latestRound.value;
  const doneStops = useDoneStops(roomId, uid);
  const cmd = useCommand();
  const isHost = !!v.meta && v.meta.hostUid === uid;
  const inviteLink = useInviteLink(roomId, activeMember && isHost, v.meta?.entryMode);
  // I2-07: one live-audio owner for the whole visit (also while host settings are open); muted mic on entry.
  const audio = useLiveAudio({ roomId, uid, active: activeMember, voice: v.voice, isHost, participants: v.participants, hostUid: v.meta?.hostUid ?? null });
  const setPersonal = (p: PersonalNav | null) => { setPersonalRaw(p); if (p) { setFollowing(false); setArrivalNote(null); } };

  const stops = v.route ? withIds(v.route.stops) : [];
  const nextStop = stops.find((s) => !doneStops.done.has(s.sid)) ?? null;
  // I2-11: this member reached the convoy destination of THIS route version: their view drops its line and markers.
  // The shared plan stays for everyone still travelling; a newly approved route (new routeId) shows again.
  const arrivedHere = !!v.route && doneStops.done.has(destKey(v.route));
  const onStopReached = (sid: string) => {
    doneStops.add(sid);
    if (v.route && sid === destKey(v.route)) { setFollowing(false); setArrivalNote(`You have arrived at ${v.route.destination.name}`); }
  };
  const onPersonalArrived = (p: PersonalNav) => {
    if (p.purpose === "ownRoute" && v.route) { onStopReached(destKey(v.route)); setPersonalRaw(null); return; }
    setPersonalRaw(null);
    if (p.purpose === "returnToConvoy") { setFollowing(true); return; }
    setArrivalNote("You reached the SOS location. The SOS stays open until its sender or the host ends it.");
  };

  // ---- Automatic sheets (each fires once; the user can always close them) ----
  const autoFirst = useRef(false);
  useEffect(() => {
    if (!autoFirst.current && isHost && v.meta && room.route.status === "ready" && !v.route) { autoFirst.current = true; setSheet({ k: "firstDest" }); }
  }, [isHost, v.meta, v.route, room.route.status]);
  // First route published: slide horizontally from the first-destination step to route choice.
  useEffect(() => { if (v.route) setSheet((s) => (s?.k === "firstDest" ? { k: "route" } : s)); }, [v.route]);
  const seenRound = useRef<string | null>(null);
  useEffect(() => {
    if (!latest || latest.round.status !== "open" || seenRound.current === latest.roundId) return;
    seenRound.current = latest.roundId;
    if (latest.round.proposerUid !== uid) setSheet({ k: "vote", step: "active" });
  }, [latest, uid]);
  // A finished round the sheet is showing moves on to its result.
  useEffect(() => {
    if (latest && !roundInPlay(latest.round)) setSheet((s) => (s?.k === "vote" && s.step === "active" ? { k: "vote", step: "result" } : s));
  }, [latest]);
  const sosShown = useRef<string | null>(null);
  useEffect(() => {
    const id = focusSos && v.sos[focusSos] ? focusSos : alerts.alertId;
    if (!id || sosShown.current === id) return;
    sosShown.current = id;
    setSheet({ k: "sos", step: { k: "incident", id } });
  }, [alerts.alertId, focusSos, v.sos]);

  // ---- Leaving the room screen when the room is gone ----
  const wasActive = useRef(false);
  if (activeMember) wasActive.current = true;
  const gone = (v.meta && (v.meta.status === "ended" || isExpired(v.meta, now))) || (wasActive.current && part.status === "ready" && !part.value);
  useEffect(() => { if (gone) router.replace("/"); }, [gone, router]);

  const markers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    for (const [u, l] of Object.entries(v.locations)) {
      const p = v.participants[u];
      if (!p || p.status !== "active" || u === uid) continue;
      const stale = hostFixAgeMs(l, now) > LOCATION_STALE_MS;
      out.push({ id: `m-${u}`, position: l, label: `${p.displayName}${stale ? ` (${formatAge(hostFixAgeMs(l, now))})` : ""}`, kind: stale ? "stale" : p.role === "host" ? "host" : "member" });
    }
    for (const [id, inc] of Object.entries(v.sos)) {
      if (inc.status !== "active") continue;
      if (inc.activationLocation) out.push({ id: `sa-${id}`, position: inc.activationLocation, label: `SOS ${inc.senderName} (activation)`, kind: "sosActivation" });
      const live = v.locations[inc.senderUid];
      if (live) out.push({ id: `sl-${id}`, position: live, label: `SOS ${inc.senderName} (live)`, kind: "sos" });
    }
    if (v.route && !doneStops.done.has(destKey(v.route))) {
      withIds(v.route.stops).filter((s) => !doneStops.done.has(s.sid)).forEach((s) => out.push({ id: `stop-${s.sid}`, position: s, label: s.name, kind: "stop" }));
      out.push({ id: "dest", position: v.route.destination, label: v.route.destination.name, kind: "destination" });
    }
    return out;
    // `now` changes every second; markers only need to refresh as data changes or ages cross thresholds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.locations, v.participants, v.sos, v.route, uid, doneStops.done, Math.floor(now / 5000)]);

  // ----- Non-active states -----
  // `nav = false` for the post-leave receipt (UI Improve 1): its own Rejoin / Back to Home are the exits.
  const plain = (title: string, body: React.ReactNode, nav = true) => (
    <>
      <main id="main" className={`mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6 ${nav ? "pb-32" : ""}`}>
        <div className="flex items-center gap-2"><BrandMark size={32} /><h1 className="text-title font-bold">{title}</h1></div>
        {body}
      </main>
      {nav ? <FloatingNav /> : null}
    </>
  );
  if (gone) return plain("Room closed", <Spinner label="Going home…" />);
  if (part.status === "loading") return plain("Room", <Spinner label="Loading room…" />);
  if (part.status === "error") return plain("Room", <ErrorNotice error={part.error} />);
  if (!part.value) {
    const req = request.status === "ready" ? request.value : null;
    return plain("Room", req?.status === "pending"
      ? <Notice tone="wait" title="Waiting for the host to approve you">Keep this page open. You will enter automatically once approved.</Notice>
      : <Notice tone="info" title="You are not a member of this room">Join with the room code or an invite link while within 100 m of the host. <Link className="underline" href="/convoy">Go to Convoy</Link></Notice>);
  }
  if (part.value.status === "left") {
    return plain("You left this room", (
      <>
        <p className="text-secondary">Your verification is kept. Rejoin without a distance check or approval while the room is valid.</p>
        <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => roomsCmd.rejoin(roomId))}>Rejoin</Button>
        <Link href="/" className="press inline-flex min-h-12 items-center justify-center rounded-button border border-outline font-semibold text-primary">Back to Home</Link>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </>
    ), false);
  }
  if (room.meta.status === "error") return plain("Room", <ErrorNotice error={room.meta.error} />);
  if (!v.meta) return plain("Room", <Spinner label="Loading room…" />);
  const meta = v.meta;

  // Leave stops sharing through the protected lifecycle: the backend marks you Left and deletes your location.
  const leave = async () => { await cmd.run(() => roomsCmd.leave(roomId)); };
  const leaveButton = (
    <>
      <Button variant="dangerOutline" size="lg" className="w-full" busy={cmd.busy} onClick={() => void leave()}>Leave room</Button>
      <p className="text-xs text-secondary">Leaving keeps your verification and votes; you can rejoin without a distance check.{isHost ? " As host, leaving does not end the room." : ""}</p>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </>
  );

  // U03: host settings are a dedicated screen with Back.
  if (settings && isHost) {
    return (
      <main id="main" className="mx-auto flex min-h-dvh max-w-2xl animate-push-in flex-col gap-4 p-4">
        <div className="flex items-center gap-1">
          <BackButton onClick={() => setSettings(false)} className="-ml-2" />
          <h1 className="min-w-0 truncate text-title font-bold">Room settings</h1>
        </div>
        <p className="text-sm text-secondary">{expiryText(meta)}</p>
        <MyWalkieSettings audio={audio} />
        <HostPanel roomId={roomId} v={v} />
        {leaveButton}
      </main>
    );
  }

  const hostOnline = v.presence[meta.hostUid]?.state === "connected" && v.participants[meta.hostUid]?.status === "active";
  const navigating = !!personal || (following && !!v.route);
  const close = () => setSheet(null);
  const toggle = (s: RoomSheet) => setSheet((cur) => (cur?.k === s.k ? null : s));

  let sheetNode: React.ReactNode = null;
  if (sheet) {
    switch (sheet.k) {
      case "invite": sheetNode = <InviteSheet key={invite.k} result={invite} onClose={close} />; break;
      case "code": sheetNode = (
        <Sheet title="Room code" onClose={close}>
          <p className="text-center text-display font-bold tracking-[0.3em]" aria-label={`Room code ${meta.code.split("").join(" ")}`}>{meta.code}</p>
          <p className="text-center text-sm text-secondary">Joining needs this code and being within 100 m of the host.</p>
        </Sheet>
      ); break;
      case "firstDest": sheetNode = (
        <Sheet title="Set the first destination" step="first" onClose={close}>
          <InitialRouteForm roomId={roomId} position={loc.position} />
        </Sheet>
      ); break;
      case "route": sheetNode = (
        <Sheet title="Route" step="route" back={sheet.back} onClose={close}>
          {room.route.status === "invalid" ? <Notice tone="error" title="The convoy route data could not be read">Details: {room.route.problem}.</Notice>
            : v.route ? <ConvoyRoutePanel route={v.route} position={loc.position} personal={personal}
                setPersonal={(p) => { setPersonal(p); if (p) close(); }} following={following} setFollowing={(f) => { setFollowing(f); if (f) close(); }} />
            : isHost ? <InitialRouteForm roomId={roomId} position={loc.position} />
            : <Notice tone="info" title="Waiting for the host to set the destination" />}
        </Sheet>
      ); break;
      case "members": sheetNode = <Sheet title="Members" onClose={close}><MembersPanel v={v} now={now} myUid={uid} /></Sheet>; break;
      case "music": sheetNode = (
        <Sheet title="Music" onClose={close}>
          <p className="text-center text-title font-extrabold tracking-wide text-[#1DB954]">COMING SOON</p>
          <p className="text-center text-sm text-secondary">Personal music only — the host never controls anyone&apos;s music.</p>
        </Sheet>
      ); break;
      case "leave": sheetNode = <Sheet title="Room" onClose={close}><div className="flex flex-col gap-2"><p className="text-sm text-secondary">{expiryText(meta)}</p><MyWalkieSettings audio={audio} />{leaveButton}</div></Sheet>; break;
      case "sos": sheetNode = (
        <SosSheet step={sheet.step} back={sheet.back} setStep={(step, back) => setSheet({ k: "sos", step, back })} onClose={close}
          roomId={roomId} uid={uid} isHost={isHost} v={v} serverNow={now} myPosition={loc.position} sender={sender} alerts={alerts}
          onSeen={() => { if (v.route && !personal) setFollowing(true); }} setPersonal={setPersonal} />
      ); break;
      case "vote": sheetNode = (
        <VoteSheet step={sheet.step} back={sheet.back} setStep={(step, back) => setSheet({ k: "vote", step, back })} onClose={close}
          roomId={roomId} uid={uid} isHost={isHost} route={v.route} latest={latestRound} activeRoundId={meta.activeRoundId} serverNow={now} position={loc.position} />
      ); break;
    }
  }

  /** Copy runs inside the tap (I2-09); the sheet then shows the truthful result. */
  const copyInvite = async () => {
    if (sheet?.k === "invite") { close(); return; }
    setInvite({ k: "busy" });
    setSheet({ k: "invite" });
    try { const r = await inviteLink.copy(); setInvite({ k: "done", ...r }); } catch { setInvite({ k: "error" }); }
  };

  const voteOpen = !!latest && latest.round.status === "open";
  const header = (
    <ImmersiveHeader mode="Convoy" title={meta.name}
      subtitle={isHost ? <span className="font-semibold text-primary">✓ Host</span> : <>Code {meta.code} · host {meta.hostDisplayName}</>}
      actions={isHost ? <>
        <IconButton icon="copyInvite" label="Copy invite link" onClick={() => void copyInvite()} aria-expanded={sheet?.k === "invite"} />
        <IconButton icon="showRoomCode" label="Show room code" onClick={() => toggle({ k: "code" })} aria-expanded={sheet?.k === "code"} />
      </> : undefined} />
  );
  const notices = (
    <div className="flex flex-col gap-1.5">
      {!connected ? <Notice tone="wait" title="You are offline">Showing the last data received. Nothing you tap is confirmed until the connection returns.</Notice> : null}
      {!hostOnline ? <Notice tone="wait" title="Host offline">Timed votes still close. Host-only actions wait.</Notice> : null}
      {loc.position && loc.position.accuracy > MAX_ACCURACY_M
        ? <Notice tone="wait" title={`Location about ±${Math.round(loc.position.accuracy)} m — room checks need ±${MAX_ACCURACY_M} m`}>Turn on precise location, move outdoors, or use a phone.</Notice> : null}
      {loc.error ? <ErrorNotice error={loc.error} title="Your location is not being shared — being in a room shares it. Allow location for this site, or Leave from Room options." /> : null}
      {arrivalNote ? <Notice tone="success" title={arrivalNote}>{arrivedHere ? "Propose a new destination or stop with the vote button." : null}</Notice> : null}
    </div>
  );
  const rails: Rails = {
    topLeft: <>
      <IconButton icon="settings" label={isHost ? "Room settings" : "Room options"} onClick={() => (isHost ? setSettings(true) : toggle({ k: "leave" }))} />
      <IconButton icon="members" label="Members" onClick={() => toggle({ k: "members" })} aria-expanded={sheet?.k === "members"} />
    </>,
    topRight: <>
      <IconButton icon="music" label="Music" onClick={() => toggle({ k: "music" })} aria-expanded={sheet?.k === "music"} />
      <IconButton icon="sos" tone="danger" label={alerts.active.length ? `SOS — ${alerts.active.length} active` : "SOS"} badge={alerts.active.length || null}
        onClick={() => toggle({ k: "sos", step: alerts.active.length && alerts.active[0][1].senderUid !== uid ? { k: "incident", id: alerts.active[0][0] } : { k: "compose" } })} aria-expanded={sheet?.k === "sos"} />
    </>,
    bottomLeft: <>
      <IconButton icon="vote" label={voteOpen ? "Vote in progress" : "Propose a change"} badge={voteOpen ? "!" : null}
        onClick={() => toggle({ k: "vote", step: latest && roundInPlay(latest.round) ? "active" : "propose" })} aria-expanded={sheet?.k === "vote"} />
      <WalkieButton audio={audio} />
    </>,
    bottomRight: v.route && !navigating && !arrivedHere ? <IconButton icon="routeChoice" label="Route choices" onClick={() => toggle({ k: "route" })} aria-expanded={sheet?.k === "route"} /> : undefined,
  };

  return (
    <MapShell header={header} sheet={sheetNode}>
      {navigating ? (
        <RoomNav key={personal ? `p-${personal.purpose}` : "convoy"} shared={v.route} personal={personal} position={loc.position} paused={loc.paused}
          markers={markers} rails={rails} setPersonal={setPersonal} stopGuidance={() => setFollowing(false)} onExpand={() => setSheet({ k: "route" })}
          nextStop={nextStop} onStopReached={onStopReached} onPersonalArrived={onPersonalArrived} />
      ) : (
        <MapView markers={[...markers, ...(loc.position ? [{ id: "me", position: loc.position, label: "You", kind: "me" as const }] : [])]}
          polyline={arrivedHere ? null : v.route?.polyline} center={loc.position} immersive>
          <MapOverlay top={notices} {...rails}
            bottom={arrivedHere ? <Button size="lg" className="w-full" onClick={() => setSheet({ k: "vote", step: latest && roundInPlay(latest.round) ? "active" : "propose" })}>Choose destination / Add stop (vote)</Button>
              : !v.route ? (isHost ? <Button size="lg" className="w-full" onClick={() => setSheet({ k: "firstDest" })}>Set the first destination</Button>
              : <Notice tone="info" title="Waiting for the host to set the destination" />) : undefined} />
        </MapView>
      )}
      <SosDialogs roomId={roomId} sender={sender} />
    </MapShell>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <MapsProvider>
        <Suspense fallback={<Spinner label="Loading room…" />}><Room /></Suspense>
      </MapsProvider>
    </RequireAuth>
  );
}
