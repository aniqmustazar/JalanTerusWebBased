"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { stopsAhead } from "@shared/guidance";
import type { CopilotRoute, Place, TravelMode } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { Button, Card, Dialog, ErrorNotice, Notice, Pill, Segmented, Spinner, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { DRIVER_SESSION_KEY, stashCamera, stashSoloJourney, takeCamera, useCopilotSession, useDriverFixSharing } from "@/features/copilot/CopilotShared";
import { RouteEditor } from "@/features/copilot/RouteEditor";
import { useWatchPosition, type Position } from "@/features/locations/useLocation";
import { GuidanceOverlay, NoticeTravelMode, RouteSummary, useNavSession } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import type { CameraMode } from "@/features/navigation/useNavigation";
import { valueOf } from "@/hooks/useRtdb";
import { appOrigin } from "@/lib/config/env";
import { copilotCmd } from "@/lib/repositories/commands";

const NAV_MAP = "h-[62vh] min-h-[420px] md:h-[calc(100dvh-8rem)]";
type Live = { ahead: Place[]; camera: CameraMode };

/**
 * Driver navigation on the session route (the single source of truth once Co-Pilot is on). Rerouting recomputes the
 * session route from here with the stops still ahead, based on the version being driven: if the passenger changed the
 * route meanwhile, the reroute is refused and the newer route arrives through the subscription instead.
 */
function DriverNav({ sessionId, route, position, paused, initialMode, live }: {
  sessionId: string; route: CopilotRoute; position: Position | null; paused: boolean; initialMode: CameraMode; live: MutableRefObject<Live | null>;
}) {
  const nav = useNavSession<unknown>({
    route, position, initialMode,
    fetch: (o, aheadOf) => copilotCmd.setRoute(sessionId, o, route.destination.placeId, aheadOf(route.stops).map((x) => x.placeId), route.travelMode, route.version),
  });
  const ahead = stopsAhead(route.stops, nav.progress.track, nav.progress.view?.alongM ?? null);
  useEffect(() => { live.current = { ahead, camera: nav.camera.mode }; }); // read when ending, to continue Solo without completed stops
  // The single-use hand-over value is re-stashed with the current mode, so a remount of this screen keeps it.
  useEffect(() => stashCamera(nav.camera.mode), [nav.camera.mode]);
  const markers: MapMarker[] = [
    ...(position ? [{ id: "me", position, label: "You", kind: "me" as const, heading: nav.heading }] : []),
    ...ahead.map((x, i) => ({ id: `stop-${i}`, position: x, label: `${i + 1}. ${x.name}`, kind: "stop" as const })),
    { id: "d", position: route.destination, label: route.destination.name, kind: "destination" },
  ];
  return (
    <MapView markers={markers} personalPolyline={route.polyline} center={position} nav={nav.mapNav} className={NAV_MAP}>
      <GuidanceOverlay session={nav} title={`Co-Pilot route v${route.version}`} destinationName={route.destination.name} paused={paused}
        onStop={nav.camera.mode === "preview" ? undefined : () => nav.camera.setMode("preview")} />
    </MapView>
  );
}

function Driver() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [initialMode, setInitialMode] = useState<CameraMode>("preview");
  const [qr, setQr] = useState<string | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [mode, setMode] = useState<TravelMode>("DRIVE");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const { position, error: geoError, paused } = useWatchPosition(!!sessionId);
  const s = useCopilotSession(sessionId);
  const meta = valueOf(s.meta);
  const route = valueOf(s.route);
  const live = useRef<Live | null>(null);
  const fixError = useDriverFixSharing(meta && meta.status !== "ended" ? sessionId : null, position);
  const cmd = useCommand();
  const qrCmd = useCommand();

  useEffect(() => {
    try { setSessionId(sessionStorage.getItem(DRIVER_SESSION_KEY)); } catch { /* ignore */ }
    const cam = takeCamera(); // navigation mode carried over from Solo
    if (cam) setInitialMode(cam);
  }, []);

  // Fresh QR whenever the slot is free and the token version changes (CP-07). Hidden while occupied (CP-02).
  useEffect(() => {
    if (!sessionId || meta?.status !== "openSlot") { setQr(null); return; }
    let cancelled = false;
    void qrCmd.run(async () => {
      const r = await copilotCmd.getToken(sessionId);
      if (cancelled || !r.joinToken) return;
      const url = `${appOrigin()}/copilot/join#s=${sessionId}&t=${r.joinToken}`;
      setQr(await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M" }));
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, meta?.status, meta?.tokenVersion]);

  function forget() { setSessionId(null); try { sessionStorage.removeItem(DRIVER_SESSION_KEY); } catch { /* ignore */ } }
  async function start() {
    const r = await cmd.run(() => copilotCmd.create());
    takeCamera(); setInitialMode("preview"); // a session started here begins with the route preview, not a leftover mode
    if (r) { setSessionId(r.sessionId); try { sessionStorage.setItem(DRIVER_SESSION_KEY, r.sessionId); } catch { /* ignore */ } }
  }
  /** Continue in Solo with the latest session route and only the stops still ahead. */
  function continueSolo(r: CopilotRoute) {
    stashSoloJourney({ ...r, stops: live.current?.ahead ?? r.stops });
    stashCamera(live.current?.camera ?? "preview");
    forget();
    router.push("/solo");
  }
  async function end(thenSolo: boolean) {
    const latest = route; // captured before the end: the route stays readable to the driver, but use what is on screen
    const ok = await cmd.run(() => copilotCmd.end(sessionId!));
    setConfirmEnd(false);
    if (ok && thenSolo && latest) continueSolo(latest);
  }
  const origin = position ? { lat: position.lat, lng: position.lng } : null;

  if (!sessionId) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="Co-Pilot is separate from convoy rooms">One passenger in your vehicle joins by scanning your QR. They can change the destination and stops directly; the route updates on both screens. Already navigating? Use the Co-Pilot button on the Solo screen to keep your journey.</Notice>
        <Button size="lg" busy={cmd.busy} onClick={start}>Start Co-Pilot session (I am driving)</Button>
        <Link href="/copilot/join" className="inline-flex min-h-12 items-center font-semibold text-primary underline">I am the passenger — scan the driver&apos;s QR</Link>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    );
  }
  if (s.meta.status === "loading") return <Spinner label="Loading session…" />;
  if (s.meta.status === "error" || !meta || meta.status === "ended") {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="info" title="This Co-Pilot session has ended" />
        {route ? <Button size="lg" onClick={() => continueSolo(route)}>Continue in Solo to {route.destination.name}</Button> : null}
        <Button variant={route ? "outline" : "primary"} onClick={forget}>Start a new session</Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_26rem]">
      {route ? (
        <DriverNav sessionId={sessionId} route={route} position={position} paused={paused} initialMode={initialMode} live={live} />
      ) : (
        <MapView markers={position ? [{ id: "me", position, label: "You", kind: "me" as const }] : []} center={position} className="h-[38vh] md:h-[calc(100dvh-8rem)]" />
      )}
      <div className="flex flex-col gap-4">
        <Card aria-labelledby="slot-h">
          <div className="flex items-center justify-between gap-2">
            <h2 id="slot-h" className="text-heading font-bold">Passenger slot</h2>
            {meta.status === "occupied" ? <Pill symbol="✓">Occupied by {meta.copilotName}</Pill> : <Pill tone="amber" symbol="○">Open</Pill>}
          </div>
          {meta.status === "openSlot" ? (
            qr ? (
              <figure className="mt-3 flex flex-col items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} width={280} height={280} alt="Co-Pilot QR code. The passenger scans it to join this session once." />
                <figcaption className="text-center text-sm text-secondary">Single-use. A new code appears whenever the slot is free. The phone that scans it must be able to reach {appOrigin()}.</figcaption>
              </figure>
            ) : qrCmd.error ? <ErrorNotice error={qrCmd.error} /> : <Spinner label="Preparing QR…" />
          ) : (
            <Button className="mt-3 w-full" variant="dangerOutline" size="lg" busy={cmd.busy} onClick={() => cmd.run(() => copilotCmd.remove(sessionId))}>Remove co-pilot</Button>
          )}
        </Card>

        {s.route.status === "invalid" ? <Notice tone="error" title="The session route could not be read">Set the destination again below. Details: {s.route.problem}.</Notice> : null}
        {route ? <Card><RouteSummary route={route} label={`Session route · v${route.version}`} /></Card> : null}
        {route ? <RouteEditor sessionId={sessionId} route={route} near={position} who="driver" /> : null}

        <Card aria-labelledby="dest-h">
          <details open={!route}>
            <summary id="dest-h" className="cursor-pointer text-heading font-bold">{route ? "Start over with a new route or travel mode" : "Set destination"}</summary>
            <p className="mb-2 text-sm text-secondary">Do this while safely stopped.{route ? " This replaces the destination and all stops." : ""}</p>
            <div className="flex flex-col gap-3">
              <Segmented legend="Travel mode" value={mode} onChange={setMode} options={[{ value: "DRIVE", label: "Car" }, { value: "TWO_WHEELER", label: "Motorcycle" }]} />
              {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
              <PlaceSearch label="Destination" near={position} onSelect={setDestination} />
              {destination ? <p>Selected: <strong>{destination.name}</strong></p> : null}
              <Button size="lg" busy={cmd.busy} disabled={!destination || !origin || cmd.busy}
                onClick={() => destination && origin && cmd.run(() => copilotCmd.setRoute(sessionId, origin, destination.placeId, [], mode, route?.version ?? 0))}>Use this destination</Button>
            </div>
          </details>
        </Card>
        {geoError ? <ErrorNotice error={geoError} /> : null}
        {fixError ? <ErrorNotice error={fixError} title="Your position could not be shared with the session — passenger changes cannot be planned until it is" /> : null}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
        <Button variant="dangerOutline" size="lg" onClick={() => setConfirmEnd(true)}>End Co-Pilot</Button>
      </div>
      <Dialog open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End Co-Pilot?" tone="danger">
        <p>The passenger loses access immediately. A new session needs a new QR scan.</p>
        <div className="flex flex-wrap gap-2">
          {route ? <Button size="lg" busy={cmd.busy} onClick={() => end(true)}>End and continue in Solo</Button> : null}
          <Button variant="danger" size="lg" busy={cmd.busy} onClick={() => end(false)}>End session</Button>
          <Button variant="outline" size="lg" onClick={() => setConfirmEnd(false)}>Back</Button>
        </div>
      </Dialog>
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <MapsProvider>
        <AppShell title="Co-Pilot" subtitle="Passenger can change destination and stops" wide><Driver /></AppShell>
      </MapsProvider>
    </RequireAuth>
  );
}
