"use client";
import { useState } from "react";
import { MAX_STOPS } from "@shared/constants";
import { decodePolyline, nearestVertexIndex } from "@shared/geo";
import type { LatLng, Place, RouteGeometry, SharedRoute, TravelMode } from "@shared/types";
import { Button, Card, ErrorNotice, Notice, Pill, Segmented, useCommand } from "@/components/ui";
import type { Position } from "@/features/locations/useLocation";
import { routesCmd } from "@/lib/repositories/commands";
import { NoticeTravelMode, RouteSummary } from "./GuidancePanel";
import { PlaceSearch } from "./PlaceSearch";

/** Personal navigation never writes the canonical convoy route (NAV-03/04). */
export interface PersonalNav {
  purpose: "returnToConvoy" | "ownRoute" | "toSos";
  label: string;
  geometry: RouteGeometry;
  dest: LatLng;
  stops: LatLng[];
  travelMode: TravelMode;
}

/** Personal recovery route from `origin`. Reads the shared route only; never changes it. */
type AheadOf = <S extends LatLng>(stops: S[]) => S[];
const allStops: AheadOf = (stops) => stops;

export async function computeRecovery(route: SharedRoute, kind: "returnToConvoy" | "ownRoute", origin: LatLng, aheadOf: AheadOf = allStops): Promise<PersonalNav> {
  if (kind === "returnToConvoy") {
    const path = decodePolyline(route.polyline);
    const i = nearestVertexIndex(origin, path);
    const target = path[Math.min(path.length - 1, i + 1)] ?? route.destination;
    const g = await routesCmd.personal(origin, target, [], route.travelMode);
    return { purpose: kind, label: "Return to Convoy Route (personal)", geometry: g, dest: target, stops: [], travelMode: route.travelMode };
  }
  // Own route to the convoy destination through the shared stops (stop handling: see docs/DECISIONS.md, U-23).
  // aheadOf: from guidance, only the shared stops still ahead on the route being driven (none are revisited).
  const stops = aheadOf(route.stops);
  const g = await routesCmd.personal(origin, { placeId: route.destination.placeId }, stops.map((s) => ({ placeId: s.placeId })), route.travelMode);
  return { purpose: kind, label: "My own route to the convoy destination (personal)", geometry: g, dest: route.destination, stops, travelMode: route.travelMode };
}

/** Reroute for an active personal route, keeping its purpose (SOS: same target point). */
export function personalReroute(personal: PersonalNav, route: SharedRoute | null): (origin: LatLng, aheadOf: AheadOf) => Promise<PersonalNav> {
  if (personal.purpose === "returnToConvoy" && route) return (origin) => computeRecovery(route, "returnToConvoy", origin);
  // Own route / SOS: same target, only the stops still ahead on the personal route being driven.
  // shortcut: an own route keeps the stops it started with; re-select "My own route" to pick up a later convoy route change.
  return async (origin, aheadOf) => {
    const stops = aheadOf(personal.stops);
    return { ...personal, stops, geometry: await routesCmd.personal(origin, personal.dest, stops, personal.travelMode) };
  };
}

export function InitialRouteForm({ roomId, position }: { roomId: string; position: Position | null }) {
  const [destination, setDestination] = useState<Place | null>(null);
  const [stops, setStops] = useState<Place[]>([]);
  const [mode, setMode] = useState<TravelMode>("DRIVE");
  const cmd = useCommand();
  return (
    <Card aria-labelledby="init-h">
      <h2 id="init-h" className="text-heading font-bold">Set the first destination</h2>
      <p className="mb-3 text-sm text-secondary">As host you set the first route directly. Later changes need a vote.</p>
      <div className="flex flex-col gap-3">
        {!position ? <Notice tone="wait" title="Turn on location sharing first">The route starts from your current position.</Notice> : null}
        <Segmented legend="Travel mode" value={mode} onChange={setMode} options={[{ value: "DRIVE", label: "Car" }, { value: "TWO_WHEELER", label: "Motorcycle" }]} />
        {mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
        <PlaceSearch label="Destination" near={position} onSelect={setDestination} />
        {destination ? <p>Destination: <strong>{destination.name}</strong></p> : null}
        {stops.length < MAX_STOPS ? <PlaceSearch label="Add a stop (optional)" near={position} onSelect={(p) => setStops((s) => [...s, p])} /> : null}
        {stops.length ? <ol className="list-decimal pl-6">{stops.map((s, i) => <li key={i}>{s.name} <Button variant="ghost" onClick={() => setStops((x) => x.filter((_, j) => j !== i))}>Remove</Button></li>)}</ol> : null}
        <Button size="lg" disabled={!destination || !position} busy={cmd.busy}
          onClick={() => destination && cmd.run(() => routesCmd.setInitial(roomId, destination.placeId, stops.map((s) => s.placeId), mode))}>
          Set convoy route
        </Button>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </Card>
  );
}

/** Convoy route card. Guidance itself is drawn on the room map (GuidanceOverlay); this card only starts/stops it. */
export function ConvoyRoutePanel({ route, position, personal, setPersonal, following, setFollowing }: {
  route: SharedRoute; position: Position | null; personal: PersonalNav | null; setPersonal: (p: PersonalNav | null) => void;
  following: boolean; setFollowing: (f: boolean) => void;
}) {
  const cmd = useCommand();

  async function recover(kind: "returnToConvoy" | "ownRoute") {
    if (!position) { cmd.setError({ code: "GEO_NEEDED", message: "Your position is needed for a personal route.", action: "Start location sharing.", saved: "nothing" }); return; }
    const p = await cmd.run(() => computeRecovery(route, kind, { lat: position.lat, lng: position.lng }));
    if (p) { setFollowing(false); setPersonal(p); }
  }

  return (
    <Card aria-labelledby="route-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="route-h" className="text-heading font-bold">Convoy route</h2>
        <span className="flex gap-1"><Pill symbol="✓">Shared · v{route.version}</Pill><Pill tone="neutral">{route.travelMode === "TWO_WHEELER" ? "Motorcycle" : "Car"}</Pill></span>
      </div>
      <RouteSummary route={route} label="Same destination and stops for everyone" />
      <p className="mt-1 text-xs text-secondary">Planned from the host&apos;s position when the route was published. Your own path may differ by where you start.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <Button size="lg" variant={following && !personal ? "outline" : "primary"} onClick={() => { setPersonal(null); setFollowing(!(following && !personal)); }}>
          {following && !personal ? "Stop convoy guidance" : "Follow convoy route"}
        </Button>
        <Button size="lg" variant="secondary" busy={cmd.busy} onClick={() => recover("returnToConvoy")}>Return to Convoy Route</Button>
        <Button size="lg" variant="outline" busy={cmd.busy} onClick={() => recover("ownRoute")}>Use My Own Route</Button>
        {personal ? <Button size="lg" variant="ghost" onClick={() => setPersonal(null)}>Stop personal route</Button> : null}
      </div>
      {personal ? <p className="mt-2 text-sm text-secondary">Personal route active: {personal.label}. It does not change the convoy route.</p> : null}
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </Card>
  );
}
