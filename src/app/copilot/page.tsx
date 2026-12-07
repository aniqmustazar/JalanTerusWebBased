"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { targetStop, withIds } from "@shared/journey";
import type { CopilotMeta, CopilotRoute, Place, TravelMode } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { ImmersiveHeader, MapOverlay, MapShell, Sheet } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { ICONS } from "@/components/icons/iconRegistry";
import { Button, Card, Dialog, ErrorNotice, Notice, Pill, Segmented, Spinner, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { DRIVER_SESSION_KEY, LeftoverStops, nextBase, stashCamera, stashSoloJourney, takeCamera, useCopilotSession, useDriverFixSharing, useDriverGuide } from "@/features/copilot/CopilotShared";
import { CopilotDestinationSheet, CopilotStopsSheet, routeMarkers } from "@/features/copilot/CopilotSheets";
import { useWatchPosition, type Position } from "@/features/locations/useLocation";
import { GuidanceBanner, GuidanceCard, NoticeTravelMode, useNavSession } from "@/features/navigation/GuidancePanel";
import { LegCarousel, LegLabel, useLegSelection } from "@/features/navigation/LegCarousel";
import { MapsProvider, MapView } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { useStopArrival, type CameraMode } from "@/features/navigation/useNavigation";
import { valueOf } from "@/hooks/useRtdb";
import { appOrigin } from "@/lib/config/env";
import { toAppError, type AppError } from "@/lib/errors/appError";
import { copilotCmd } from "@/lib/repositories/commands";

const MODES = [{ value: "DRIVE" as const, label: "Car" }, { value: "TWO_WHEELER" as const, label: "Motorcycle" }];
const DEST = "__destination";
type SheetKind = "qr" | "dest" | "stops" | null;

/** P02: passenger slot. Closes itself only when the backend reports an accepted passenger (status → occupied). */
function QrSheet({ sessionId, meta, onClose }: { sessionId: string; meta: CopilotMeta; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  const qrCmd = useCommand();
  const cmd = useCommand();
  const prev = useRef(meta.status);
  useEffect(() => {
    if (prev.current === "openSlot" && meta.status === "occupied") onClose();
    prev.current = meta.status;
  }, [meta.status, onClose]);
  // Fresh QR whenever the slot is free and the token version changes (CP-07). Hidden while occupied (CP-02).
  useEffect(() => {
    if (meta.status !== "openSlot") { setQr(null); return; }
    let cancelled = false;
    void qrCmd.run(async () => {
      const r = await copilotCmd.getToken(sessionId);
      if (cancelled || !r.joinToken) return;
      const url = `${appOrigin()}/copilot/join#s=${sessionId}&t=${r.joinToken}`;
      const data = await QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M" });
      if (!cancelled) setQr(data);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, meta.status, meta.tokenVersion]);
  return (
    <Sheet title="Passenger slot" onClose={onClose}>
      <div className="flex flex-col items-center gap-3" aria-live="polite">
        {meta.status === "occupied" ? (
          <>
            <Pill symbol="✓">Occupied by {meta.copilotName}</Pill>
            <Button className="w-full" variant="dangerOutline" size="lg" busy={cmd.busy} onClick={() => cmd.run(() => copilotCmd.remove(sessionId))}>Remove co-pilot</Button>
          </>
        ) : qr ? (
          <figure className="flex flex-col items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} width={232} height={232} className="size-[min(232px,30dvh)]" alt="Co-Pilot QR code. The passenger scans it to join this session once." />
            <figcaption className="text-center text-sm font-semibold text-secondary">Single-use. Passenger can change destination and stops!! A new code appears whenever the slot is free.</figcaption>
          </figure>
        ) : qrCmd.error ? <ErrorNotice error={qrCmd.error} /> : <Spinner label="Preparing QR…" />}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </Sheet>
  );
}

/**
 * Driver navigation on the session route (the single source of truth once Co-Pilot is on). The route is one leg to the
 * selected target; rerouting re-plans that leg from here based on the version being driven, so a passenger change made
 * meanwhile wins (ROUTE_CHANGED) and arrives through the subscription instead.
 */
function DriverNav({ sessionId, meta, route, position, paused, initialMode, onEnd, fixError }: {
  sessionId: string; meta: CopilotMeta; route: CopilotRoute; position: Position | null; paused: boolean; initialMode: CameraMode;
  onEnd: () => void; fixError: AppError | null;
}) {
  const stops = withIds(route.stops);
  const nav = useNavSession<unknown>({
    route, position, initialMode,
    fetch: (o) => copilotCmd.setRoute(sessionId, o, route.destination.placeId, stops.map((s) => s.placeId), route.travelMode, route.version, stops.map((s) => s.sid), route.target ?? null),
  });
  // The single-use hand-over value is re-stashed with the current mode, so a remount of this screen keeps it.
  useEffect(() => stashCamera(nav.camera.mode), [nav.camera.mode]);
  const [sheet, setSheet] = useState<SheetKind>(null);
  const tStop = targetStop({ stops, target: route.target ?? null });
  const legs = useLegSelection(async (t) => { await copilotCmd.selectTarget(sessionId, t, route.version); });
  const [arriveError, setArriveError] = useState<AppError | null>(null);
  useDriverGuide(sessionId, position, route.version, nav.camera.mode !== "preview");
  // N02: only the DRIVER's own valid fixes complete a stop; the backend re-checks that it is the active target.
  // I2-11: the main destination is reached the same way (sid null) and clears the route on both screens.
  const target = tStop ?? { ...route.destination, sid: DEST };
  const retry = useStopArrival(target, nav.progress.view, position, nav.progress.view?.remainingM ?? null, (sid) => {
    setArriveError(null);
    copilotCmd.arrive(sessionId, sid === DEST ? null : sid, { lat: position!.lat, lng: position!.lng }, route.version).catch((e) => {
      const err = toAppError(e);
      if (err.code !== "ROUTE_CHANGED") { setArriveError(err); retry(); } // ROUTE_CHANGED: a newer route arrives via the subscription
    });
  });
  const origin = position ? { lat: position.lat, lng: position.lng } : null;
  const sheetNode = sheet === "qr" ? <QrSheet sessionId={sessionId} meta={meta} onClose={() => setSheet(null)} />
    : sheet === "dest" ? <CopilotDestinationSheet sessionId={sessionId} route={route} who="driver" near={position} driverOrigin={origin} onClose={() => setSheet(null)} />
    : sheet === "stops" ? <CopilotStopsSheet sessionId={sessionId} route={route} near={position} onClose={() => setSheet(null)} />
    : null;

  return (
    <MapShell sheet={sheetNode}
      header={<ImmersiveHeader mode="Co-Pilot" title={<LegLabel stop={tStop} destination={route.destination} bold />}
        subtitle={<span className="flex items-center gap-2">{tStop ? <LegLabel stop={null} destination={route.destination} /> : null}<span>{meta.status === "occupied" ? `· ${meta.copilotName} can edit` : "· Passenger slot open"}</span></span>} />}>
      <MapView markers={[...(position ? [{ id: "me", position, label: "You", kind: "me" as const, heading: nav.heading }] : []), ...routeMarkers(route)]}
        personalPolyline={route.polyline} center={position} nav={nav.mapNav} immersive>
        <MapOverlay
          top={<>
            <GuidanceBanner session={nav} destinationName={(tStop ?? route.destination).name} paused={paused} targetIsStop={!!tStop} />
            {fixError ? <div className="mt-1.5"><ErrorNotice error={fixError} title="Your position could not be shared with the session — passenger changes cannot be planned until it is" /></div> : null}
          </>}
          topLeft={<>
            <IconButton icon="changeDestination" label="Change destination" onClick={() => setSheet(sheet === "dest" ? null : "dest")} aria-expanded={sheet === "dest"} />
            <IconButton icon="editStops" label="Add or remove stops" badge={stops.length || null} onClick={() => setSheet(sheet === "stops" ? null : "stops")} aria-expanded={sheet === "stops"} />
          </>}
          bottomLeft={<IconButton icon="endCopilot" label="End Co-Pilot" onClick={onEnd} />}
          bottomRight={<IconButton icon="passengerQr" label={meta.status === "occupied" ? `Passenger slot: ${meta.copilotName}` : "Show passenger QR code"} onClick={() => setSheet(sheet === "qr" ? null : "qr")} aria-expanded={sheet === "qr"} />}
          bottom={
            <GuidanceCard session={nav} onStop={nav.camera.mode === "preview" ? undefined : () => nav.camera.setMode("preview")}>
              <LegCarousel stops={stops} destination={route.destination} target={route.target ?? null} pendingKey={legs.pending} onSelect={(k) => void legs.select(k)} />
              {legs.error ? <ErrorNotice error={legs.error} title="Could not route there — still on the previous leg" /> : null}
              {arriveError ? <ErrorNotice error={arriveError} title="Stop reached, but the next leg is not confirmed yet" /> : null}
            </GuidanceCard>
          } />
      </MapView>
    </MapShell>
  );
}

function Driver() {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [initialMode, setInitialMode] = useState<CameraMode>("preview");
  const [destination, setDestination] = useState<Place | null>(null);
  const [mode, setMode] = useState<TravelMode>("DRIVE");
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [setupSheet, setSetupSheet] = useState(false);
  const { position, error: geoError, paused } = useWatchPosition(!!sessionId);
  const s = useCopilotSession(sessionId);
  const meta = valueOf(s.meta);
  const route = valueOf(s.route);
  const fixError = useDriverFixSharing(meta && meta.status !== "ended" ? sessionId : null, position);
  const cmd = useCommand();
  // I2-11: the next-destination planner starts in the arrived journey's travel mode (same as the passenger path).
  // Keyed by the arrival time (unchanged when a leftover stop is removed), so the driver's own choice afterwards stays.
  const arrivedAt = meta?.arrived?.at;
  const arrivedMode = meta?.arrived?.travelMode;
  useEffect(() => { if (arrivedAt !== undefined && arrivedMode) setMode(arrivedMode); }, [arrivedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try { setSessionId(sessionStorage.getItem(DRIVER_SESSION_KEY)); } catch { /* ignore */ }
    const cam = takeCamera(); // navigation mode carried over from Solo
    if (cam) setInitialMode(cam);
  }, []);

  function forget() { setSessionId(null); try { sessionStorage.removeItem(DRIVER_SESSION_KEY); } catch { /* ignore */ } }
  async function start() {
    const r = await cmd.run(() => copilotCmd.create());
    takeCamera(); setInitialMode("preview"); // a session started here begins with the route preview, not a leftover mode
    if (r) { setSessionId(r.sessionId); try { sessionStorage.setItem(DRIVER_SESSION_KEY, r.sessionId); } catch { /* ignore */ } }
  }
  /** Continue in Solo with the latest session route: its unfinished stops, selected leg and camera mode. */
  function continueSolo(r: CopilotRoute) {
    stashSoloJourney(r);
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

  const endDialog = (
    <Dialog open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End Co-Pilot?" tone="danger">
      <p>The passenger loses access immediately. A new session needs a new QR scan.</p>
      <div className="flex flex-wrap gap-2">
        {route ? <Button size="lg" busy={cmd.busy} onClick={() => end(true)}>End and continue in Solo</Button> : null}
        <Button variant="danger" size="lg" busy={cmd.busy} onClick={() => end(false)}>End session</Button>
        <Button variant="outline" size="lg" onClick={() => setConfirmEnd(false)}>Back</Button>
      </div>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </Dialog>
  );

  // P01: once the session has a route the screen is an immersive map (no app tab bar).
  if (sessionId && meta && meta.status !== "ended" && route) {
    return (
      <>
        <DriverNav sessionId={sessionId} meta={meta} route={route} position={position} paused={paused} initialMode={initialMode} onEnd={() => setConfirmEnd(true)} fixError={fixError} />
        {geoError ? <div className="fixed inset-x-2 top-20 z-40 mx-auto max-w-md"><ErrorNotice error={geoError} /></div> : null}
        {endDialog}
      </>
    );
  }

  let body;
  if (!sessionId) {
    body = (
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="Co-Pilot is separate from convoy rooms">One passenger in your vehicle joins by scanning your QR. They can change the destination and stops directly; the route updates on both screens. Already navigating? Use the Co-Pilot button on the Solo map to keep your journey.</Notice>
        <Button size="lg" busy={cmd.busy} onClick={start}>Start Co-Pilot session (I am driving)</Button>
        {/* Passenger entry: a big amber circle so it stands apart from the teal driver button. */}
        <Link href="/copilot/join" className="press mx-auto mt-2 flex flex-col items-center gap-3 rounded-card p-2 text-center">
          <span className="flex size-32 items-center justify-center rounded-full border-4 border-white bg-[#F6B531] shadow-[0_0_0_6px_rgb(217_130_43/0.35),0_8px_24px_rgb(20_46_43/0.25)] sm:size-36">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ICONS.copilot.src} width={80} height={80} alt="" aria-hidden className="pointer-events-none select-none" draggable={false} />
          </span>
          <span className="text-heading font-bold text-ink">Scan The Driver&apos;s QR</span>
        </Link>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    );
  } else if (s.meta.status === "loading") {
    body = <Spinner label="Loading session…" />;
  } else if (s.meta.status === "error" || !meta || meta.status === "ended") {
    body = (
      <div className="flex flex-col gap-3">
        <Notice tone="info" title="This Co-Pilot session has ended" />
        {route ? <Button size="lg" onClick={() => continueSolo(route)}>Continue in Solo to {route.destination.name}</Button> : null}
        <Button variant={route ? "outline" : "primary"} onClick={forget}>Start a new session</Button>
      </div>
    );
  } else {
    // Session without a route yet: set the first destination (the QR stays available meanwhile).
    body = (
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_26rem]">
        <MapView markers={position ? [{ id: "me", position, label: "You", kind: "me" as const }] : []} center={position} className="h-[32vh] md:h-[calc(100dvh-8rem)]" />
        <div className="flex flex-col gap-4">
          {s.route.status === "invalid" ? <Notice tone="error" title="The session route could not be read">Set the destination again below. Details: {s.route.problem}.</Notice> : null}
          {meta.arrived ? <Notice tone="success" title={`Arrived at ${meta.arrived.name}`}>Choose your next destination below. The passenger can set one too.</Notice> : null}
          <Card aria-labelledby="dest-h">
            <h2 id="dest-h" className="text-heading font-bold">{meta.arrived ? "Choose destination" : "Set destination"}</h2>
            <p className="mb-3 text-sm text-secondary">Do this while safely stopped.</p>
            <div className="flex flex-col gap-3">
              <Segmented legend="Travel mode" value={mode} onChange={setMode} options={MODES} />
              {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
              <PlaceSearch label="Destination" near={position} onSelect={setDestination} />
              {destination ? <p>Selected: <strong>{destination.name}</strong></p> : null}
              <Button size="lg" busy={cmd.busy} disabled={!destination || !origin || cmd.busy}
                onClick={() => destination && origin && cmd.run(() => {
                  // Leftover bypassed stops keep their sids and stay bypassed (target null = straight to the new destination).
                  const left = withIds(meta.arrived?.stops ?? []);
                  return copilotCmd.setRoute(sessionId, origin, destination.placeId, left.map((x) => x.placeId), mode, nextBase(meta, null), left.map((x) => x.sid), null);
                })}>Use this destination</Button>
            </div>
          </Card>
          <LeftoverStops sessionId={sessionId} meta={meta} cmd={cmd} />
          <Card aria-labelledby="slot-h" className="flex items-center justify-between gap-3">
            <div>
              <h2 id="slot-h" className="text-heading font-bold">Passenger slot</h2>
              <p className="text-sm text-secondary">{meta.status === "occupied" ? `${meta.copilotName} joined.` : "Open — show the QR to your passenger."}</p>
            </div>
            <IconButton icon="passengerQr" label="Show passenger QR code" onClick={() => setSetupSheet(true)} />
          </Card>
          {geoError ? <ErrorNotice error={geoError} /> : null}
          {fixError ? <ErrorNotice error={fixError} title="Your position could not be shared with the session — passenger changes cannot be planned until it is" /> : null}
          {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
          <Button variant="dangerOutline" size="lg" onClick={() => setConfirmEnd(true)}>End Co-Pilot</Button>
        </div>
        {setupSheet ? <div className="fixed inset-x-0 bottom-0 z-40 md:inset-x-auto md:right-4 md:w-[26rem]"><QrSheet sessionId={sessionId} meta={meta} onClose={() => setSetupSheet(false)} /></div> : null}
      </div>
    );
  }

  return (
    <AppShell title="Co-Pilot" subtitle="You drive, one passenger edits the route" wide>
      {body}
      {endDialog}
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><MapsProvider><Driver /></MapsProvider></RequireAuth>;
}
