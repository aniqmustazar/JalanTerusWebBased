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
import { ImmersiveHeader, MapOverlay, MapShell, Sheet } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { Button, ErrorNotice, Notice, Pill, Spinner, useCommand } from "@/components/ui";
import { BrandMark } from "@/components/AppShell";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { usePresence, useRoomLocationSharing, type Position } from "@/features/locations/useLocation";
import { GuidanceBanner, GuidanceCard, useNavSession } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { computeRecovery, ConvoyRoutePanel, InitialRouteForm, personalReroute, type PersonalNav } from "@/features/navigation/RoutePanel";
import { useStopArrival } from "@/features/navigation/useNavigation";
import { expiryText } from "@/features/rooms/RejoinRooms";
import { HostPanel } from "@/features/rooms/HostPanel";
import { MembersPanel } from "@/features/rooms/MembersPanel";
import { useOwnParticipation, useRoomData } from "@/features/rooms/useRoom";
import { SosDialogs, SosSheet, useSosAlerts, type SosStep } from "@/features/sos/SosPanel";
import { useSosSender } from "@/features/sos/useSosSender";
import { roundInPlay, useLatestRound, VoteSheet, type VoteStep } from "@/features/voting/VotingPanel";
import { WalkiePanel } from "@/features/walkie-talkie/WalkiePanel";
import { useNow, useServerTimeOffset } from "@/hooks/useRtdb";
import { appOrigin } from "@/lib/config/env";
import { roomsCmd } from "@/lib/repositories/commands";

type RoomSheet =
  | { k: "invite" } | { k: "code" } | { k: "firstDest" } | { k: "route"; back?: boolean } | { k: "members" } | { k: "music" } | { k: "leave" }
  | { k: "sos"; step: SosStep; back?: boolean } | { k: "vote"; step: VoteStep; back?: boolean } | { k: "walkie" };

/** Keeps the screen awake while location sharing is on (best effort; unsupported browsers just ignore it). */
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
function RoomNav({ shared, personal, position, paused, markers, rails, setPersonal, stopGuidance, onExpand, nextStop, onStopReached }: {
  shared: SharedRoute | null; personal: PersonalNav | null; position: Position | null; paused: boolean; markers: MapMarker[]; rails: Rails;
  setPersonal: (p: PersonalNav | null) => void; stopGuidance: () => void; onExpand: () => void;
  nextStop: Stop | null; onStopReached: (sid: string) => void;
}) {
  const route = personal ? personal.geometry : shared!;
  const nav = useNavSession<PersonalNav>({
    route, position, initialMode: "follow",
    // Following the shared convoy route never switches to a personal route by itself; the user taps Reroute.
    autoReroute: !!personal,
    fetch: personal ? personalReroute(personal, shared) : shared ? (o, aheadOf) => computeRecovery(shared, "ownRoute", o, aheadOf) : undefined,
    apply: setPersonal,
  });
  // The convoy polyline spans every stop, so only the straight-line distance counts here (legRemainingM = null).
  useStopArrival(personal ? null : nextStop, nav.progress.view, position, null, onStopReached);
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

function InviteSheet({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const cmd = useCommand();
  const [state, setState] = useState<{ url: string; copied: boolean } | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void cmd.run(async () => {
      const r = await roomsCmd.getInvite(roomId);
      if (!r.inviteToken) { cmd.setError({ code: "LINKS_DISABLED", message: "Link access is disabled for this room.", action: "Share the room code instead.", saved: "nothing" }); return; }
      const url = `${appOrigin()}/join/${r.code}#invite=${r.inviteToken}`;
      let copied = false;
      try { await navigator.clipboard.writeText(url); copied = true; } catch { /* show the link to copy by hand */ }
      setState({ url, copied });
    });
  }, [cmd, roomId]);
  // A confirmed copy closes itself after ~5 s; a manual-copy link stays until dismissed.
  useEffect(() => { if (!state?.copied) return; const t = window.setTimeout(onClose, 5000); return () => window.clearTimeout(t); }, [state, onClose]);
  return (
    <Sheet title="Invite link" onClose={onClose}>
      <div aria-live="polite" className="flex flex-col gap-2">
        {cmd.busy ? <Spinner label="Copying invite link…" /> : null}
        {state ? <Notice tone={state.copied ? "success" : "info"} title={state.copied ? "Invite link copied" : "Copy this link"}><span className="break-all">{state.url}</span></Notice> : null}
        <p className="text-sm text-secondary">New people still need to be within 100 m of the host.</p>
        {cmd.error ? <ErrorNotice error={cmd.error} title="No invite link — share the room code instead" /> : null}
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
  // U02: sharing starts on entry; an explicit Stop holds for the rest of this visit.
  const [sharing, setSharing] = useState(true);
  const [personal, setPersonalRaw] = useState<PersonalNav | null>(null);
  const [following, setFollowing] = useState(false);
  const [sheet, setSheet] = useState<RoomSheet | null>(null);
  const [settings, setSettings] = useState(false);
  const loc = useRoomLocationSharing(roomId, uid, sharing && activeMember);
  const connected = usePresence(roomId, uid, activeMember);
  useWakeLock(sharing && activeMember);
  const sender = useSosSender(roomId, uid, loc.position);
  const alerts = useSosAlerts(roomId, uid, v);
  const latest = useLatestRound(roomId);
  const doneStops = useDoneStops(roomId, uid);
  const cmd = useCommand();
  const isHost = !!v.meta && v.meta.hostUid === uid;
  const setPersonal = (p: PersonalNav | null) => { setPersonalRaw(p); if (p) setFollowing(false); };

  const stops = v.route ? withIds(v.route.stops) : [];
  const nextStop = stops.find((s) => !doneStops.done.has(s.sid)) ?? null;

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
    if (v.route) {
      withIds(v.route.stops).filter((s) => !doneStops.done.has(s.sid)).forEach((s) => out.push({ id: `stop-${s.sid}`, position: s, label: s.name, kind: "stop" }));
      out.push({ id: "dest", position: v.route.destination, label: v.route.destination.name, kind: "destination" });
    }
    return out;
    // `now` changes every second; markers only need to refresh as data changes or ages cross thresholds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.locations, v.participants, v.sos, v.route, uid, doneStops.done, Math.floor(now / 5000)]);

  // ----- Non-active states -----
  const plain = (title: string, body: React.ReactNode) => (
    <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <div className="flex items-center gap-2"><BrandMark size={32} /><h1 className="text-title font-bold">{title}</h1></div>
      {body}
    </main>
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
    ));
  }
  if (room.meta.status === "error") return plain("Room", <ErrorNotice error={room.meta.error} />);
  if (!v.meta) return plain("Room", <Spinner label="Loading room…" />);
  const meta = v.meta;

  const leave = async () => { setSharing(false); await cmd.run(() => roomsCmd.leave(roomId)); };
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
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSettings(false)} className="press min-h-11 rounded-button px-2 font-semibold text-primary">‹ Back</button>
          <h1 className="text-title font-bold">Room settings</h1>
        </div>
        <p className="text-sm text-secondary">{expiryText(meta)}</p>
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
      case "invite": sheetNode = <InviteSheet roomId={roomId} onClose={close} />; break;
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
      case "leave": sheetNode = <Sheet title="Room" onClose={close}><div className="flex flex-col gap-2"><p className="text-sm text-secondary">{expiryText(meta)}</p>{leaveButton}</div></Sheet>; break;
      case "sos": sheetNode = (
        <SosSheet step={sheet.step} back={sheet.back} setStep={(step, back) => setSheet({ k: "sos", step, back })} onClose={close}
          roomId={roomId} uid={uid} isHost={isHost} v={v} serverNow={now} myPosition={loc.position} sender={sender} alerts={alerts}
          onSeen={() => { if (v.route && !personal) setFollowing(true); }} setPersonal={setPersonal} />
      ); break;
      case "vote": sheetNode = (
        <VoteSheet step={sheet.step} back={sheet.back} setStep={(step, back) => setSheet({ k: "vote", step, back })} onClose={close}
          roomId={roomId} uid={uid} isHost={isHost} route={v.route} latest={latest} activeRoundId={meta.activeRoundId} serverNow={now} position={loc.position} />
      ); break;
      case "walkie": break; // always mounted below so incoming clips keep playing
    }
  }
  // Walkie stays mounted for the whole visit (player + release-to-send recorder); only its visibility follows the sheet.
  const walkieSheet = (
    <div hidden={sheet?.k !== "walkie"}>
      <Sheet title="Walkie Talkie" onClose={close}>
        <p className="mb-2 text-sm font-semibold text-secondary">Use on phone for better experience</p>
        <WalkiePanel roomId={roomId} uid={uid} isHost={isHost} voice={v.voice} />
      </Sheet>
    </div>
  );

  const voteOpen = !!latest && latest.round.status === "open";
  const header = (
    <ImmersiveHeader mode="Convoy" title={meta.name}
      subtitle={isHost ? <span className="font-semibold text-primary">✓ Host</span> : <>Code {meta.code} · host {meta.hostDisplayName}</>}
      actions={isHost ? <>
        <IconButton icon="copyInvite" label="Copy invite link" onClick={() => toggle({ k: "invite" })} aria-expanded={sheet?.k === "invite"} />
        <IconButton icon="showRoomCode" label="Show room code" onClick={() => toggle({ k: "code" })} aria-expanded={sheet?.k === "code"} />
      </> : undefined} />
  );
  const notices = (
    <div className="flex flex-col gap-1.5">
      {!connected ? <Notice tone="wait" title="You are offline">Showing the last data received. Nothing you tap is confirmed until the connection returns.</Notice> : null}
      {!hostOnline ? <Notice tone="wait" title="Host offline">Timed votes still close. Host-only actions wait.</Notice> : null}
      {sharing && loc.position && loc.position.accuracy > MAX_ACCURACY_M
        ? <Notice tone="wait" title={`Location about ±${Math.round(loc.position.accuracy)} m — room checks need ±${MAX_ACCURACY_M} m`}>Turn on precise location, move outdoors, or use a phone.</Notice> : null}
      {loc.error ? <ErrorNotice error={loc.error} /> : null}
    </div>
  );
  const rails: Rails = {
    topLeft: <>
      <IconButton icon={sharing ? "stopLocation" : "shareLocation"} tone={sharing ? "danger" : "light"} aria-pressed={sharing}
        label={sharing ? (loc.paused ? "Location paused (page hidden) — stop sharing" : "Sharing location — stop sharing") : "Start sharing my location"}
        onClick={() => setSharing((s) => !s)} />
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
      <IconButton icon="walkie" size="lg" label="Walkie Talkie" onClick={() => toggle({ k: "walkie" })} aria-expanded={sheet?.k === "walkie"} />
    </>,
    bottomRight: v.route && !navigating ? <IconButton icon="routeChoice" label="Route choices" onClick={() => toggle({ k: "route" })} aria-expanded={sheet?.k === "route"} /> : undefined,
  };

  return (
    <MapShell header={header} sheet={<>{sheetNode}{walkieSheet}</>}>
      {navigating ? (
        <RoomNav key={personal ? `p-${personal.purpose}` : "convoy"} shared={v.route} personal={personal} position={loc.position} paused={loc.paused}
          markers={markers} rails={rails} setPersonal={setPersonal} stopGuidance={() => setFollowing(false)} onExpand={() => setSheet({ k: "route" })}
          nextStop={nextStop} onStopReached={doneStops.add} />
      ) : (
        <MapView markers={[...markers, ...(loc.position ? [{ id: "me", position: loc.position, label: "You", kind: "me" as const }] : [])]}
          polyline={v.route?.polyline} center={loc.position} immersive>
          <MapOverlay top={notices} {...rails}
            bottom={!v.route ? (isHost ? <Button size="lg" className="w-full" onClick={() => setSheet({ k: "firstDest" })}>Set the first destination</Button>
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
