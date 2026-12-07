"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAX_STOPS } from "@shared/constants";
import { handoffStep, type Journey } from "@shared/copilotHandoff";
import { addStopTo, firstTarget, newStopId, normalizeTarget, removeStopFrom, completeStop, targetStop, withIds, type Leg, type Stop } from "@shared/journey";
import type { CopilotRoute, LatLng, Place, RouteGeometry, TravelMode } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { ImmersiveHeader, MapOverlay, MapShell, Sheet } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { ICONS } from "@/components/icons/iconRegistry";
import { Button, Card, Dialog, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { DRIVER_SESSION_KEY, readCopilotRoute, stashCamera, takeCamera, takeSoloJourney } from "@/features/copilot/CopilotShared";
import { getFreshFix } from "@/features/locations/geo";
import { useWatchPosition, type Position } from "@/features/locations/useLocation";
import { GuidanceBanner, GuidanceCard, NoticeTravelMode, useNavSession } from "@/features/navigation/GuidancePanel";
import { LegCarousel, LegLabel, useLegSelection } from "@/features/navigation/LegCarousel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { useStopArrival, type CameraMode } from "@/features/navigation/useNavigation";
import { failureTitle, toAppError, type AppError } from "@/lib/errors/appError";
import { copilotCmd, routesCmd } from "@/lib/repositories/commands";

/** A Solo journey: destination, the unfinished stops (occurrences) and which one is being driven to. */
interface SoloJourney extends Leg { destination: Place; mode: TravelMode }

function stopMarkers(destination: Place, stops: Stop[], target: string | null): MapMarker[] {
  return [
    ...stops.map((s) => ({ id: `stop-${s.sid}`, position: s, label: `${s.sid === target ? "▶ " : ""}${s.name}`, kind: "stop" as const })),
    { id: "dest", position: destination, label: destination.name, kind: "destination" as const },
  ];
}

const legTo = (j: Leg & { destination: Place }) => targetStop(j) ?? j.destination;
const planLeg = (origin: LatLng, j: SoloJourney) => routesCmd.personal(origin, { placeId: legTo(j).placeId }, [], j.mode);
const MODES = [{ value: "DRIVE" as const, label: "Car" }, { value: "TWO_WHEELER" as const, label: "Motorcycle" }];

type Conflict = { sessionId: string; existing: CopilotRoute; journey: Journey; origin: LatLng };
type SheetKind = "dest" | "stops" | null;

const DEST = "__destination";

function SoloNav({ journey, setJourney, route, setRoute, position, paused, initialMode, onStop, onArrived }: {
  journey: SoloJourney; setJourney: (j: SoloJourney) => void; route: RouteGeometry; setRoute: (r: RouteGeometry) => void;
  position: Position | null; paused: boolean; initialMode: CameraMode; onStop: () => void; onArrived: () => void;
}) {
  const live = useRef(journey);
  live.current = journey;
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [legError, setLegError] = useState<AppError | null>(null);
  const originOf = async () => { const p = position ?? (await getFreshFix()).fix; return { lat: p.lat, lng: p.lng }; };

  /** Routes `next` for real; only a successful result replaces the journey + geometry together (a failure keeps both). */
  async function commit(next: SoloJourney) {
    const g = await planLeg(await originOf(), next);
    setJourney(next);
    setRoute(g);
  }

  const nav = useNavSession<{ key: string; g: RouteGeometry }>({
    route, position, initialMode,
    // Reroute keeps the current leg target; a result for a target that changed meanwhile is dropped.
    fetch: async (origin) => { const j = live.current; return { key: `${j.target}|${j.destination.placeId}|${j.mode}`, g: await planLeg(origin, j) }; },
    apply: (r) => { const j = live.current; if (r.key === `${j.target}|${j.destination.placeId}|${j.mode}`) setRoute(r.g); },
  });
  const legs = useLegSelection(async (target) => commit({ ...live.current, target }));
  const tStop = targetStop(journey);

  // N01: reaching the active stop removes it for good and continues to the next stop after it (or the destination).
  // I2-11: reaching the main destination (same confirmation rules) ends the journey and clears its route.
  useStopArrival(tStop ?? { ...journey.destination, sid: DEST }, nav.progress.view, position, nav.progress.view?.remainingM ?? null, (sid) => {
    if (sid === DEST) { onArrived(); return; }
    const next = { ...live.current, ...completeStop(live.current, sid) };
    setJourney(next); // completion is local and immediate; the next leg is routed below
    setLegError(null);
    void planLeg({ lat: position!.lat, lng: position!.lng }, next).then(
      (g) => { if (live.current.target === next.target) setRoute(g); },
      (e) => setLegError(toAppError(e)),
    );
  });

  // ---- Solo → Co-Pilot: carry this journey (destination, mode, unfinished stops, leg target) into a session. Solo
  // guidance stays on screen until the backend has accepted it; any failure leaves Solo exactly as it was.
  const router = useRouter();
  const handoff = useCommand();
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const inFlight = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function openCopilot(sessionId: string) {
    if (!alive.current) return; // Solo was stopped meanwhile: a late result never switches screens
    try { sessionStorage.setItem(DRIVER_SESSION_KEY, sessionId); } catch { /* the Co-Pilot screen then offers to resume */ }
    stashCamera(nav.camera.mode);
    router.push("/copilot");
  }
  async function guarded(fn: () => Promise<string | null | undefined>) {
    if (inFlight.current) return; // repeated taps never start a second handoff
    inFlight.current = true;
    try { const sid = await handoff.run(fn); if (sid) openCopilot(sid); } finally { inFlight.current = false; }
  }
  const publish = (sessionId: string, origin: LatLng, j: SoloJourney, base: number) =>
    copilotCmd.setRoute(sessionId, origin, j.destination.placeId, j.stops.map((s) => s.placeId), j.mode, base, j.stops.map((s) => s.sid), j.target);
  const startCopilot = () => guarded(async () => {
    const j = live.current;
    const origin = await originOf();
    // The backend re-resolves the places and plans from here: client-side geometry is never trusted as session data.
    const { sessionId } = await copilotCmd.create();
    const journeyNow: Journey = { destination: j.destination, stops: j.stops, travelMode: j.mode };
    const step = handoffStep(await readCopilotRoute(sessionId), journeyNow);
    if (step.kind === "conflict") { setConflict({ sessionId, existing: step.existing, journey: journeyNow, origin }); return null; }
    if (step.kind === "setRoute") await publish(sessionId, origin, j, step.baseVersion);
    return sessionId;
  });
  const replaceExisting = (c: Conflict) => guarded(async () => {
    setConflict(null);
    await publish(c.sessionId, c.origin, live.current, c.existing.version);
    return c.sessionId;
  });

  const markers: MapMarker[] = [
    ...(position ? [{ id: "me", position, label: "You", kind: "me" as const, heading: nav.heading }] : []),
    ...stopMarkers(journey.destination, journey.stops, journey.target),
  ];
  const sheetNode = sheet === "dest" ? <DestinationSheet journey={journey} near={position} onClose={() => setSheet(null)} onSubmit={commit} />
    : sheet === "stops" ? <StopsSheet journey={journey} near={position} onClose={() => setSheet(null)} onSubmit={commit} />
    : null;

  return (
    <MapShell sheet={sheetNode}
      header={<ImmersiveHeader mode="Solo" title={<LegLabel stop={tStop} destination={journey.destination} bold />}
        subtitle={tStop ? <LegLabel stop={null} destination={journey.destination} /> : journey.stops.length ? `${journey.stops.length} stop${journey.stops.length > 1 ? "s" : ""} not visited` : undefined} />}>
      <MapView markers={markers} personalPolyline={route.polyline} center={position} nav={nav.mapNav} immersive>
        <MapOverlay
          top={<>
            <GuidanceBanner session={nav} destinationName={legTo(journey).name} paused={paused} targetIsStop={!!tStop} />
            {handoff.error ? <div className="mt-1.5"><ErrorNotice error={handoff.error} title={failureTitle(handoff.error, "Co-Pilot did not start — your Solo navigation continues")} /></div> : null}
          </>}
          topLeft={<>
            <IconButton icon="changeDestination" label="Change destination" onClick={() => setSheet(sheet === "dest" ? null : "dest")} aria-expanded={sheet === "dest"} />
            <IconButton icon="editStops" label="Add or remove stops" badge={journey.stops.length || null} onClick={() => setSheet(sheet === "stops" ? null : "stops")} aria-expanded={sheet === "stops"} />
          </>}
          topRight={<IconButton icon="copilot" label="Start Co-Pilot (let a passenger change the route)" busy={handoff.busy} onClick={startCopilot} />}
          bottom={
            <GuidanceCard session={nav} onStop={onStop}>
              <LegCarousel stops={journey.stops} destination={journey.destination} target={journey.target} pendingKey={legs.pending} onSelect={(k) => void legs.select(k)} />
              {legs.error ? <ErrorNotice error={legs.error} title={failureTitle(legs.error, "Could not route there — still on the previous leg")} /> : null}
              {legError ? <ErrorNotice error={legError} title="Stop reached, but the next leg could not be planned" onRetry={() => { setLegError(null); nav.recalc.recalculate(); }} /> : null}
            </GuidanceCard>
          } />
      </MapView>
      <Dialog open={!!conflict} onClose={() => setConflict(null)} title="You already have a Co-Pilot session">
        {conflict ? (
          <>
            <p>It is going to <strong>{conflict.existing.destination.name}</strong>{conflict.existing.stops.length ? ` with ${conflict.existing.stops.length} stop(s)` : ""}. Nothing has been changed yet.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="lg" onClick={() => replaceExisting(conflict)}>Use this journey to {journey.destination.name} instead</Button>
              <Button size="lg" variant="outline" onClick={() => { const c = conflict; setConflict(null); openCopilot(c.sessionId); }}>Open that session</Button>
              <Button size="lg" variant="ghost" onClick={() => setConflict(null)}>Cancel — stay in Solo</Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </MapShell>
  );
}

/** S01: destination + travel mode, then Start Navigation. Closing without starting keeps the current journey. */
function DestinationSheet({ journey, near, onClose, onSubmit }: { journey: SoloJourney; near: Position | null; onClose: () => void; onSubmit: (j: SoloJourney) => Promise<void> }) {
  const [mode, setMode] = useState<TravelMode>(journey.mode);
  const [place, setPlace] = useState<Place | null>(null);
  const cmd = useCommand();
  const changed = !!place || mode !== journey.mode;
  return (
    <Sheet title="Change destination" onClose={onClose}
      footer={<Button size="lg" className="w-full" busy={cmd.busy} disabled={!changed} onClick={async () => {
        const ok = await cmd.run(() => onSubmit({ ...journey, mode, destination: place ?? journey.destination }).then(() => true));
        if (ok) onClose();
      }}>Start Navigation</Button>}>
      <div className="flex flex-col gap-3">
        <Segmented legend="Travel mode" value={mode} onChange={setMode} options={MODES} />
        {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
        <PlaceSearch label="New destination" near={near} onSelect={setPlace} />
        <p className="text-sm text-secondary">Now: <strong className="text-ink">{journey.destination.name}</strong>{place ? <> → <strong className="text-ink">{place.name}</strong></> : null}</p>
        {cmd.error ? <ErrorNotice error={cmd.error} title={failureTitle(cmd.error, "Not changed — your current route continues")} /> : null}
      </div>
    </Sheet>
  );
}

/** S01: add stops and remove unfinished ones. Reached stops disappear on their own (no manual Remove needed). */
function StopsSheet({ journey, near, onClose, onSubmit }: { journey: SoloJourney; near: Position | null; onClose: () => void; onSubmit: (j: SoloJourney) => Promise<void> }) {
  const cmd = useCommand();
  const change = (leg: Leg) => cmd.run(() => onSubmit({ ...journey, ...leg }));
  return (
    <Sheet title="Add / remove stops" onClose={onClose}>
      <div className="flex flex-col gap-3" aria-live="polite">
        {journey.stops.length < MAX_STOPS
          ? <PlaceSearch label="Add a stop" near={near} onSelect={(p) => void change(addStopTo(journey, { ...p, sid: newStopId() }))} />
          : <Notice tone="info" title={`Up to ${MAX_STOPS} stops`} />}
        {cmd.busy ? <Notice tone="wait" title="Updating the route…">The current route stays until the new one is ready.</Notice> : null}
        {journey.stops.length ? (
          <ol className="flex flex-col divide-y divide-outline rounded-small border border-outline" aria-label="Stops not yet visited">
            {journey.stops.map((s) => (
              <li key={s.sid} className="flex min-h-12 items-center justify-between gap-2 px-3">
                <LegLabel stop={s} destination={journey.destination} bold={s.sid === journey.target} />
                <Button variant="ghost" disabled={cmd.busy} aria-label={`Remove stop ${s.name}`} onClick={() => void change(removeStopFrom(journey, s.sid))}>Remove</Button>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-secondary">No stops. Reached stops are removed automatically.</p>}
        {cmd.error ? <ErrorNotice error={cmd.error} title={failureTitle(cmd.error, "Not changed — your current route continues")} /> : null}
      </div>
    </Sheet>
  );
}

function Solo() {
  const [destination, setDestination] = useState<Place | null>(null);
  const [stops, setStops] = useState<Stop[]>([]);
  const [mode, setMode] = useState<TravelMode>("DRIVE");
  const [journey, setJourney] = useState<SoloJourney | null>(null);
  const [route, setRoute] = useState<RouteGeometry | null>(null);
  const [initialMode, setInitialMode] = useState<CameraMode>("preview");
  const [arrived, setArrived] = useState<string | null>(null);
  const { position, error: geoError, paused } = useWatchPosition(!!route);
  const cmd = useCommand();

  // Coming back from Co-Pilot: continue with its latest route (unfinished stops, leg target) and navigation mode.
  useEffect(() => {
    const j = takeSoloJourney();
    if (!j) return;
    const leg = { stops: withIds(j.stops), target: j.target ?? null };
    setJourney({ destination: j.destination, mode: j.travelMode, stops: leg.stops, target: normalizeTarget(leg) });
    setRoute(j);
    setInitialMode(takeCamera() ?? "preview");
  }, []);

  async function plan() {
    if (!destination) return;
    const j: SoloJourney = { destination, mode, stops, target: firstTarget(stops) };
    const r = await cmd.run(async () => {
      const origin = position ?? (await getFreshFix()).fix;
      return planLeg({ lat: origin.lat, lng: origin.lng }, j);
    });
    if (r) { setJourney(j); setRoute(r); setArrived(null); }
  }

  if (route && journey) {
    return (
      <>
        <SoloNav journey={journey} setJourney={setJourney} route={route} setRoute={setRoute} position={position} paused={paused} initialMode={initialMode}
          onStop={() => {
            setDestination(journey.destination); setStops(journey.stops); setMode(journey.mode);
            setRoute(null); setJourney(null); setInitialMode("preview");
          }}
          onArrived={() => {
            // Route, guidance and speech end here; unfinished (bypassed) stops stay listed for the next journey.
            setArrived(journey.destination.name); setDestination(null); setStops(journey.stops); setMode(journey.mode);
            setRoute(null); setJourney(null); setInitialMode("preview");
          }} />
        {geoError ? <div className="fixed inset-x-2 top-20 z-40 mx-auto max-w-md"><ErrorNotice error={geoError} /></div> : null}
      </>
    );
  }

  const markers: MapMarker[] = destination ? stopMarkers(destination, stops, null) : [];
  return (
    <AppShell title="Solo" subtitle="Your own route, controlled by you" wide>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_24rem]">
        <MapView markers={markers} center={position} className="h-[32vh] md:h-[calc(100dvh-8rem)]" />
        <div className="flex flex-col gap-4">
          <Card aria-label="Plan route">
            <div className="flex flex-col gap-4">
              {arrived ? <Notice tone="success" title={`You have arrived at ${arrived}`}>Choose a destination or add a stop to start a new journey.</Notice>
                : <Notice tone="info" title="Plan while safely stopped">Search and typing are for setup. Driving actions use large single taps.</Notice>}
              <Segmented legend="Travel mode" value={mode} onChange={setMode} options={MODES} />
              {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
              <PlaceSearch label={arrived ? "Choose destination" : "Destination"} near={position} onSelect={(p) => setDestination(p)} />
              {destination ? <p>Destination: <strong>{destination.name}</strong></p> : null}
              {stops.length < MAX_STOPS ? <PlaceSearch label="Add a stop (optional)" near={position} onSelect={(p) => setStops((s) => [...s, { ...p, sid: newStopId() }])} /> : null}
              {stops.length ? (
                <ol className="flex flex-col gap-2">
                  {stops.map((s) => (
                    <li key={s.sid} className="flex items-center justify-between gap-2">
                      <LegLabel stop={s} destination={destination ?? s} />
                      <Button variant="ghost" onClick={() => setStops((x) => x.filter((y) => y.sid !== s.sid))} aria-label={`Remove stop ${s.name}`}>Remove</Button>
                    </li>
                  ))}
                </ol>
              ) : null}
              <Button size="lg" disabled={!destination} busy={cmd.busy} onClick={plan}>Show route</Button>
              {cmd.error ? <ErrorNotice error={cmd.error} title={failureTitle(cmd.error, "Could not plan the route")} onRetry={plan} /> : null}
              {geoError ? <ErrorNotice error={geoError} /> : null}
            </div>
          </Card>
          <Card aria-label="Co-Pilot">
            <p className="font-semibold">Travelling with a passenger?</p>
            <p className="text-sm text-secondary">One passenger can change the destination and stops directly. Already navigating? Tap the Co-Pilot button on the map to keep your journey.</p>
            {/* Same amber Co-Pilot circle as the Co-Pilot passenger button, medium size for this card. */}
            <Link href="/copilot" className="press mx-auto mt-3 flex w-fit flex-col items-center gap-2 rounded-card p-2 text-center">
              <span className="flex size-20 items-center justify-center rounded-full border-[3px] border-white bg-[#F6B531] shadow-[0_0_0_4px_rgb(217_130_43/0.35),0_6px_16px_rgb(20_46_43/0.22)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ICONS.copilot.src} width={48} height={48} alt="" aria-hidden className="pointer-events-none select-none" draggable={false} />
              </span>
              <span className="font-bold text-ink">Start Co-Pilot</span>
            </Link>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><MapsProvider><Solo /></MapsProvider></RequireAuth>;
}
