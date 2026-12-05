"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAX_STOPS } from "@shared/constants";
import { handoffStep, remainingJourney, type Journey } from "@shared/copilotHandoff";
import type { CopilotRoute, LatLng, Place, RouteGeometry, TravelMode } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { Button, Card, Dialog, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { DRIVER_SESSION_KEY, readCopilotRoute, stashCamera, takeCamera, takeSoloJourney } from "@/features/copilot/CopilotShared";
import { getFreshFix } from "@/features/locations/geo";
import { useWatchPosition, type Position } from "@/features/locations/useLocation";
import { GuidanceOverlay, NoticeTravelMode, useNavSession } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView, type MapMarker } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import type { CameraMode } from "@/features/navigation/useNavigation";
import { copilotCmd, routesCmd } from "@/lib/repositories/commands";

const NAV_MAP = "h-[calc(100dvh-12rem)] min-h-[420px] md:h-[calc(100dvh-8rem)]";

function stopMarkers(destination: Place, stops: Place[]): MapMarker[] {
  return [
    ...stops.map((s, i) => ({ id: `stop-${i}`, position: s, label: `${i + 1}. ${s.name}`, kind: "stop" as const })),
    { id: "dest", position: destination, label: destination.name, kind: "destination" as const },
  ];
}

type Conflict = { sessionId: string; existing: CopilotRoute; journey: Journey; origin: LatLng };

function SoloNav({ route, destination, stops, mode, position, paused, initialMode, onRoute, onStop }: {
  route: RouteGeometry; destination: Place; stops: Place[]; mode: TravelMode; position: Position | null; paused: boolean;
  initialMode: CameraMode; onRoute: (r: RouteGeometry) => void; onStop: () => void;
}) {
  // Stops not yet reached; a reroute drops the ones already passed so they are never revisited.
  const [ahead, setAhead] = useState(stops);
  const nav = useNavSession<{ route: RouteGeometry; stops: Place[] }>({
    route, position, initialMode,
    fetch: async (origin, aheadOf) => {
      const next = aheadOf(ahead);
      return { route: await routesCmd.personal(origin, { placeId: destination.placeId }, next.map((s) => ({ placeId: s.placeId })), mode), stops: next };
    },
    apply: (r) => { setAhead(r.stops); onRoute(r.route); },
  });

  // ---- Solo → Co-Pilot: carry this journey (destination, mode, stops still ahead) into a session. Solo guidance
  // stays on screen until the backend has accepted it; any failure leaves Solo exactly as it was.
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
  const startCopilot = () => guarded(async () => {
    const journey = remainingJourney({ destination, stops: ahead, travelMode: mode }, nav.progress.track, nav.progress.view?.alongM ?? null);
    const fix = position ?? (await getFreshFix()).fix;
    const origin = { lat: fix.lat, lng: fix.lng };
    // The backend re-resolves the places and plans from here: client-side geometry is never trusted as session data.
    const { sessionId } = await copilotCmd.create();
    const step = handoffStep(await readCopilotRoute(sessionId), journey);
    if (step.kind === "conflict") { setConflict({ sessionId, existing: step.existing, journey, origin }); return null; }
    if (step.kind === "setRoute") await copilotCmd.setRoute(sessionId, origin, destination.placeId, journey.stops.map((s) => s.placeId), mode, step.baseVersion);
    return sessionId;
  });
  const replaceExisting = (c: Conflict) => guarded(async () => {
    setConflict(null);
    await copilotCmd.setRoute(c.sessionId, c.origin, c.journey.destination.placeId, c.journey.stops.map((s) => s.placeId), c.journey.travelMode, c.existing.version);
    return c.sessionId;
  });

  const markers: MapMarker[] = [
    ...(position ? [{ id: "me", position, label: "You", kind: "me" as const, heading: nav.heading }] : []),
    ...stopMarkers(destination, ahead),
  ];
  return (
    <MapView markers={markers} personalPolyline={route.polyline} center={position} nav={nav.mapNav} className={NAV_MAP}>
      <GuidanceOverlay session={nav} title={`Solo route to ${destination.name}`} destinationName={destination.name} onStop={onStop} paused={paused}
        extra={
          <div className="flex flex-col gap-2">
            <Button variant="secondary" busy={handoff.busy} disabled={handoff.busy} onClick={startCopilot} className="self-start shadow">
              {handoff.busy ? "Starting Co-Pilot…" : "Co-Pilot: let a passenger change the route"}
            </Button>
            {handoff.error ? <ErrorNotice error={handoff.error} title="Co-Pilot did not start — your Solo navigation continues" /> : null}
          </div>
        } />
      <Dialog open={!!conflict} onClose={() => setConflict(null)} title="You already have a Co-Pilot session">
        {conflict ? (
          <>
            <p>It is going to <strong>{conflict.existing.destination.name}</strong>{conflict.existing.stops.length ? ` with ${conflict.existing.stops.length} stop(s)` : ""}. Nothing has been changed yet.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="lg" onClick={() => replaceExisting(conflict)}>Use this journey to {destination.name} instead</Button>
              <Button size="lg" variant="outline" onClick={() => { const c = conflict; setConflict(null); openCopilot(c.sessionId); }}>Open that session</Button>
              <Button size="lg" variant="ghost" onClick={() => setConflict(null)}>Cancel — stay in Solo</Button>
            </div>
          </>
        ) : null}
      </Dialog>
    </MapView>
  );
}

function Solo() {
  const [destination, setDestination] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [mode, setMode] = useState<TravelMode>("DRIVE");
  const [route, setRoute] = useState<RouteGeometry | null>(null);
  const [initialMode, setInitialMode] = useState<CameraMode>("preview");
  const { position, error: geoError, paused } = useWatchPosition(!!route);
  const cmd = useCommand();

  // Coming back from Co-Pilot: continue with its latest route (stops still ahead) and navigation mode.
  useEffect(() => {
    const j = takeSoloJourney();
    if (!j) return;
    setDestination(j.destination); setStops(j.stops); setMode(j.travelMode); setRoute(j);
    setInitialMode(takeCamera() ?? "preview");
  }, []);

  async function plan() {
    if (!destination) return;
    const r = await cmd.run(async () => {
      const origin = position ?? (await getFreshFix()).fix;
      return routesCmd.personal({ lat: origin.lat, lng: origin.lng }, { placeId: destination.placeId }, stops.map((s) => ({ placeId: s.placeId })), mode);
    });
    if (r) setRoute(r);
  }

  if (route && destination) {
    return (
      <AppShell title="Solo navigation" subtitle={destination.name} wide>
        <div className="flex flex-col gap-3">
          {/* key: a replaced route (new destination/stops) starts with fresh progress and camera state */}
          <SoloNav key={`${destination.placeId}|${stops.map((s) => s.placeId).join(",")}|${mode}`} route={route} destination={destination} stops={stops} mode={mode}
            position={position} paused={paused} initialMode={initialMode} onRoute={setRoute} onStop={() => { setRoute(null); setInitialMode("preview"); }} />
          {geoError ? <ErrorNotice error={geoError} /> : null}
        </div>
      </AppShell>
    );
  }

  const markers: MapMarker[] = destination ? stopMarkers(destination, stops) : [];
  return (
    <AppShell title="Solo navigation" subtitle="Your own route, controlled by you" wide>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_24rem]">
        <MapView markers={markers} center={position} className="h-[32vh] md:h-[calc(100dvh-8rem)]" />
        <div className="flex flex-col gap-4">
          <Card aria-label="Plan route">
            <div className="flex flex-col gap-4">
              <Notice tone="info" title="Plan while safely stopped">Search and typing are for setup. Driving actions use large single taps.</Notice>
              <Segmented legend="Travel mode" value={mode} onChange={setMode} options={[{ value: "DRIVE", label: "Car" }, { value: "TWO_WHEELER", label: "Motorcycle" }]} />
              {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
              <PlaceSearch label="Destination" near={position} onSelect={(p) => setDestination(p)} />
              {destination ? <p>Destination: <strong>{destination.name}</strong></p> : null}
              {stops.length < MAX_STOPS ? <PlaceSearch label="Add a stop (optional)" near={position} onSelect={(p) => setStops((s) => [...s, p])} /> : null}
              {stops.length ? (
                <ol className="flex flex-col gap-2">
                  {stops.map((s, i) => (
                    <li key={`${s.placeId}-${i}`} className="flex items-center justify-between gap-2">
                      <span>Stop {i + 1}: {s.name}</span>
                      <Button variant="ghost" onClick={() => setStops((x) => x.filter((_, j) => j !== i))} aria-label={`Remove stop ${s.name}`}>Remove</Button>
                    </li>
                  ))}
                </ol>
              ) : null}
              <Button size="lg" disabled={!destination} busy={cmd.busy} onClick={plan}>Show route</Button>
              {cmd.error ? <ErrorNotice error={cmd.error} onRetry={plan} /> : null}
              {geoError ? <ErrorNotice error={geoError} /> : null}
            </div>
          </Card>
          <Card aria-label="Co-Pilot">
            <p className="font-semibold">Travelling with a passenger?</p>
            <p className="text-sm text-secondary">One passenger can change the destination and stops directly. Already navigating? Tap Co-Pilot on the navigation screen to keep your journey.</p>
            <Link href="/copilot" className="mt-2 inline-flex min-h-12 items-center font-semibold text-primary underline">Start Co-Pilot</Link>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><MapsProvider><Solo /></MapsProvider></RequireAuth>;
}
