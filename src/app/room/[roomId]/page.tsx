"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { LOCATION_STALE_MS, MAX_ACCURACY_M } from "@shared/constants";
import { formatAge } from "@shared/guidance";
import { hostFixAgeMs } from "@shared/rules";
import { AppShell } from "@/components/AppShell";
import { Button, Card, ErrorNotice, Notice, Pill, Spinner, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { usePresence, useRoomLocationSharing, type Position } from "@/features/locations/useLocation";
import { GuidanceOverlay, useNavSession } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { computeRecovery, ConvoyRoutePanel, InitialRouteForm, personalReroute, type PersonalNav } from "@/features/navigation/RoutePanel";
import { PUSH_TEXT, usePush } from "@/features/notifications/usePush";
import { HostPanel, InviteCard } from "@/features/rooms/HostPanel";
import { MembersPanel } from "@/features/rooms/MembersPanel";
import { useOwnParticipation, useRoomData } from "@/features/rooms/useRoom";
import { SosPanel } from "@/features/sos/SosPanel";
import { VotingPanel } from "@/features/voting/VotingPanel";
import { WalkiePanel } from "@/features/walkie-talkie/WalkiePanel";
import { useNow, useServerTimeOffset } from "@/hooks/useRtdb";
import type { SharedRoute } from "@shared/types";
import { roomsCmd } from "@/lib/repositories/commands";

function useWakeLock() {
  const [on, setOn] = useState(false);
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  useEffect(() => {
    if (!on || !supported) return;
    let lock: WakeLockSentinel | null = null;
    const acquire = () => navigator.wakeLock.request("screen").then((l) => { lock = l; }).catch(() => setOn(false));
    void acquire();
    const again = () => { if (document.visibilityState === "visible") void acquire(); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void lock?.release().catch(() => undefined); };
  }, [on, supported]);
  return { on, setOn, supported };
}

const IDLE_MAP = "h-[42vh] lg:h-[calc(100dvh-7rem)]";
const NAV_MAP = "h-[62vh] min-h-[420px] lg:h-[calc(100dvh-7rem)]";

/** Room map: plain overview, or in-app navigation for the convoy route / an active personal route (recovery, SOS). */
function RoomMap({ markers, uid, shared, personal, following, position, paused, setPersonal, setFollowing }: {
  markers: MapMarker[]; uid: string; shared: SharedRoute | null; personal: PersonalNav | null; following: boolean;
  position: Position | null; paused: boolean; setPersonal: (p: PersonalNav | null) => void; setFollowing: (f: boolean) => void;
}) {
  if (!personal && !(following && shared)) {
    return <MapView markers={markers} polyline={shared?.polyline} center={position} className={IDLE_MAP} />;
  }
  // key: switching between convoy and a personal purpose starts fresh progress and camera state
  return <RoomNav key={personal ? `p-${personal.purpose}` : "convoy"} {...{ markers, uid, shared, personal, position, paused, setPersonal, setFollowing }} />;
}

function RoomNav({ markers, uid, shared, personal, position, paused, setPersonal, setFollowing }: {
  markers: MapMarker[]; uid: string; shared: SharedRoute | null; personal: PersonalNav | null;
  position: Position | null; paused: boolean; setPersonal: (p: PersonalNav | null) => void; setFollowing: (f: boolean) => void;
}) {
  const route = personal ? personal.geometry : shared!;
  const nav = useNavSession<PersonalNav>({
    route, position, initialMode: "follow",
    // Following the shared convoy route never switches to a personal route by itself; the user taps Reroute.
    autoReroute: !!personal,
    // Rerouting is always personal: following the convoy route and going off it yields "my own route", never a convoy change.
    fetch: personal ? personalReroute(personal, shared) : shared ? (o, aheadOf) => computeRecovery(shared, "ownRoute", o, aheadOf) : undefined,
    apply: setPersonal,
  });
  const live: MapMarker[] = [
    ...markers.filter((m) => m.id !== `m-${uid}`),
    ...(position ? [{ id: "me-live", position, label: "You", kind: "me" as const, heading: nav.heading }] : []),
  ];
  const title = personal ? `${personal.label} — convoy route unchanged` : `Convoy route v${shared!.version}`;
  const destinationName = personal?.purpose === "toSos" ? "SOS location" : personal?.purpose === "returnToConvoy" ? "the convoy route" : shared?.destination.name;
  return (
    <MapView markers={live} polyline={shared?.polyline} personalPolyline={personal?.geometry.polyline} center={position} nav={nav.mapNav} className={NAV_MAP}>
      <GuidanceOverlay session={nav} title={title} destinationName={destinationName} paused={paused}
        onStop={() => (personal ? setPersonal(null) : setFollowing(false))} />
    </MapView>
  );
}

function Room() {
  const { roomId } = useParams<{ roomId: string }>();
  const search = useSearchParams();
  const focusSos = search.get("sos");
  const { user } = useAuth();
  const uid = user!.uid;
  const { part, request } = useOwnParticipation(roomId, uid);
  const activeMember = part.status === "ready" && part.value?.status === "active";
  const room = useRoomData(roomId, activeMember);
  const v = room.values;
  const offset = useServerTimeOffset();
  const now = useNow(1000) + offset;
  const [sharing, setSharing] = useState(false);
  const [personal, setPersonal] = useState<PersonalNav | null>(null);
  const [following, setFollowing] = useState(false);
  const loc = useRoomLocationSharing(roomId, uid, sharing && activeMember);
  const connected = usePresence(roomId, uid, activeMember);
  const push = usePush(uid);
  const wake = useWakeLock();
  const cmd = useCommand();
  const isHost = !!v.meta && v.meta.hostUid === uid;

  const markers = useMemo<MapMarker[]>(() => {
    const out: MapMarker[] = [];
    for (const [u, l] of Object.entries(v.locations)) {
      const p = v.participants[u];
      if (!p || p.status !== "active") continue;
      const stale = hostFixAgeMs(l, now) > LOCATION_STALE_MS;
      out.push({ id: `m-${u}`, position: l, label: `${p.displayName}${stale ? ` (${formatAge(hostFixAgeMs(l, now))})` : ""}`, kind: u === uid ? "me" : stale ? "stale" : p.role === "host" ? "host" : "member" });
    }
    for (const [id, inc] of Object.entries(v.sos)) {
      if (inc.status !== "active") continue;
      if (inc.activationLocation) out.push({ id: `sa-${id}`, position: inc.activationLocation, label: `SOS ${inc.senderName} (activation)`, kind: "sosActivation" });
      const live = v.locations[inc.senderUid];
      if (live) out.push({ id: `sl-${id}`, position: live, label: `SOS ${inc.senderName} (live)`, kind: "sos" });
    }
    if (v.route) {
      v.route.stops.forEach((s, i) => out.push({ id: `stop-${i}`, position: s, label: s.name, kind: "stop" }));
      out.push({ id: "dest", position: v.route.destination, label: v.route.destination.name, kind: "destination" });
    }
    return out;
    // `now` changes every second; markers only need to refresh as data changes or ages cross thresholds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.locations, v.participants, v.sos, v.route, uid, Math.floor(now / 5000)]);

  // ----- Non-active states -----
  if (part.status === "loading") return <AppShell title="Room"><Spinner label="Loading room…" /></AppShell>;
  if (part.status === "error") return <AppShell title="Room"><ErrorNotice error={part.error} /></AppShell>;
  if (!part.value) {
    const req = request.status === "ready" ? request.value : null;
    return (
      <AppShell title="Room">
        {req?.status === "pending" ? (
          <Notice tone="wait" title="Waiting for the host to approve you">Keep this page open. You will enter automatically once approved.</Notice>
        ) : (
          <Notice tone="info" title="You are not a member of this room">Join with the room code or an invite link while within 100 m of the host. <Link className="underline" href="/convoy">Go to Convoy</Link></Notice>
        )}
      </AppShell>
    );
  }
  if (part.value.status === "left") {
    return (
      <AppShell title="Room" subtitle="You left this room">
        <div className="flex flex-col gap-3">
          <Notice tone="info" title="You left this room">Your verification is kept. Rejoin from anywhere — no distance check or approval needed. While away you cannot see the room&apos;s live data.</Notice>
          <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => roomsCmd.rejoin(roomId))}>Rejoin room</Button>
          {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
        </div>
      </AppShell>
    );
  }
  if (room.meta.status === "error") return <AppShell title="Room"><ErrorNotice error={room.meta.error} /></AppShell>;
  if (!v.meta) return <AppShell title="Room"><Spinner label="Loading room…" /></AppShell>;
  if (v.meta.status === "ended") {
    return <AppShell title={v.meta.name}><Notice tone="info" title="This room has ended">Its shared data is being deleted. <Link className="underline" href="/convoy">Create or join another room</Link></Notice></AppShell>;
  }

  const hostOnline = v.presence[v.meta.hostUid]?.state === "connected" && v.participants[v.meta.hostUid]?.status === "active";

  return (
    <AppShell title={v.meta.name} subtitle={`Code ${v.meta.code} · host ${v.meta.hostDisplayName}`} wide
      actions={isHost ? <Pill symbol="✓">Host</Pill> : null}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="flex flex-col gap-4 lg:sticky lg:top-20 lg:self-start">
          <RoomMap markers={markers} uid={uid} shared={v.route} personal={personal} following={following} position={loc.position}
            paused={loc.paused} setPersonal={setPersonal} setFollowing={setFollowing} />
        </div>
        <div className="flex flex-col gap-4">
          {!hostOnline ? <Notice tone="wait" title="Host offline">The room continues and timed votes still close. Host-only actions wait until the host returns.</Notice> : null}
          {!connected ? <Notice tone="wait" title="You are offline">Showing the last data received. Nothing you tap is confirmed until the connection returns.</Notice> : null}

          <Card aria-labelledby="share-h">
            <h2 id="share-h" className="text-heading font-bold">Your location</h2>
            <p className="text-sm text-secondary">Shared only with active members of this room, latest position only, about every 4 seconds while this page is open and visible.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="lg" variant={sharing ? "outline" : "primary"} onClick={() => setSharing((s) => !s)} aria-pressed={sharing}>{sharing ? "Stop sharing location" : "Start sharing location"}</Button>
              {wake.supported ? <Button variant="ghost" aria-pressed={wake.on} onClick={() => wake.setOn(!wake.on)}>{wake.on ? "Allow screen to sleep" : "Keep screen on"}</Button> : null}
            </div>
            {sharing ? (
              loc.paused ? <p className="mt-2"><Pill tone="amber" symbol="‖">Paused — page hidden</Pill></p>
                : loc.lastSentAt ? <p className="mt-2"><Pill symbol="◎">Live · sent {formatAge(Date.now() - loc.lastSentAt)}</Pill></p>
                : <p className="mt-2"><Pill tone="neutral" symbol="…">Waiting for GPS</Pill></p>
            ) : null}
            {sharing && loc.position && loc.position.accuracy > MAX_ACCURACY_M ? (
              <div className="mt-2"><Notice tone="wait" title={`Location accuracy about ±${Math.round(loc.position.accuracy)} m — room checks need ±${MAX_ACCURACY_M} m or better`}>
                Your position is still shared, but people cannot join near you and new routes cannot start from it until accuracy improves. Turn on precise location and Wi-Fi, move near a window or outdoors, or use a phone. The browser decides accuracy; the app cannot force GPS.
              </Notice></div>
            ) : null}
            {loc.error ? <div className="mt-2"><ErrorNotice error={loc.error} /></div> : null}
            <p className="mt-2 text-xs text-secondary">Browsers cannot share location in the background or with the screen locked. Others see your last update time.</p>
          </Card>

          <SosPanel roomId={roomId} uid={uid} isHost={isHost} v={v} serverNow={now} myPosition={loc.position} focusIncidentId={focusSos} setPersonal={setPersonal} />

          {room.route.status === "invalid" ? <Notice tone="error" title="The convoy route data could not be read">Nothing is shown as a route until valid data arrives. Details: {room.route.problem}.</Notice>
            : v.route ? <ConvoyRoutePanel route={v.route} position={loc.position} personal={personal} setPersonal={setPersonal} following={following} setFollowing={setFollowing} />
            : isHost ? <InitialRouteForm roomId={roomId} position={loc.position} />
            : <Notice tone="info" title="Waiting for the host to set the destination" />}
          {personal && !v.route ? <Button variant="ghost" onClick={() => setPersonal(null)}>Stop personal route</Button> : null}

          <VotingPanel roomId={roomId} uid={uid} isHost={isHost} route={v.route} activeRoundId={v.meta.activeRoundId} serverNow={now} position={loc.position} />
          <MembersPanel v={v} now={now} myUid={uid} />
          <WalkiePanel roomId={roomId} uid={uid} isHost={isHost} voice={v.voice} />

          <Card aria-labelledby="push-h">
            <h2 id="push-h" className="text-heading font-bold">SOS notifications</h2>
            <p className="text-sm">{PUSH_TEXT[push.status]}</p>
            {push.status === "default" || push.status === "error" ? <Button className="mt-2" variant="outline" onClick={() => void push.enable()}>Enable SOS notifications</Button> : null}
            {push.error ? <div className="mt-2"><ErrorNotice error={push.error} /></div> : null}
          </Card>

          <Card aria-labelledby="music-h">
            <h2 id="music-h" className="text-heading font-bold">Your music</h2>
            <p className="text-sm text-secondary">Personal Spotify — you control only your own account. The host has no control over anyone&apos;s music.</p>
            <Link href="/music" className="mt-2 inline-flex min-h-12 items-center font-semibold text-primary underline">Open my music</Link>
          </Card>

          <InviteCard roomId={roomId} code={v.meta.code} />
          {isHost ? <HostPanel roomId={roomId} v={v} /> : null}

          <Card aria-label="Leave room">
            <Button variant="dangerOutline" size="lg" busy={cmd.busy} onClick={async () => { setSharing(false); await cmd.run(() => roomsCmd.leave(roomId)); }}>Leave room</Button>
            <p className="mt-1 text-xs text-secondary">Leaving keeps your verification and votes; you can rejoin without a distance check.{isHost ? " As host, leaving does not end the room." : ""}</p>
            {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
          </Card>
        </div>
      </div>
    </AppShell>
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
