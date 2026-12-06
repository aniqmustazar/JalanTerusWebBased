"use client";
// P01 editors for the Co-Pilot session route. Direct edits (owner decision, 5 Dec 2026: no driver approval): each
// change carries the route version it was made on and counts only when the backend accepts it; both screens then
// update from the shared session subscription. Routes are always planned from the driver's position.
import { useState } from "react";
import { MAX_STOPS } from "@shared/constants";
import { withIds } from "@shared/journey";
import type { CopilotRoute, LatLng, Place, TravelMode } from "@shared/types";
import { Sheet } from "@/components/MapShell";
import { Button, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { LegLabel } from "@/features/navigation/LegCarousel";
import type { MapMarker } from "@/features/navigation/MapView";
import { NoticeTravelMode } from "@/features/navigation/GuidancePanel";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { copilotCmd } from "@/lib/repositories/commands";

/** Unfinished stops (▶ marks the active leg target) and the destination. */
export function routeMarkers(route: CopilotRoute): MapMarker[] {
  return [
    ...withIds(route.stops).map((s) => ({ id: `stop-${s.sid}`, position: s, label: `${s.sid === route.target ? "▶ " : ""}${s.name}`, kind: "stop" as const })),
    { id: "d", position: route.destination, label: route.destination.name, kind: "destination" as const },
  ];
}

const MODES = [{ value: "DRIVE" as const, label: "Car" }, { value: "TWO_WHEELER" as const, label: "Motorcycle" }];

/**
 * Change destination. The driver may also change travel mode (a full re-plan from the driver's own position that keeps
 * the unfinished stops and the selected leg); the passenger changes the destination only, as before.
 */
export function CopilotDestinationSheet({ sessionId, route, who, near, driverOrigin, onClose }: {
  sessionId: string; route: CopilotRoute; who: "driver" | "passenger"; near?: LatLng | null; driverOrigin?: LatLng | null; onClose: () => void;
}) {
  const [mode, setMode] = useState<TravelMode>(route.travelMode);
  const [place, setPlace] = useState<Place | null>(null);
  const cmd = useCommand();
  const modeChanged = who === "driver" && mode !== route.travelMode;
  async function submit() {
    if (modeChanged && !driverOrigin) {
      cmd.setError({ code: "GEO_NEEDED", message: "Your position is needed to re-plan the route.", action: "Wait for a GPS fix, then retry.", saved: "nothing" });
      return;
    }
    const ok = await cmd.run(async () => {
      if (modeChanged && driverOrigin) {
        const stops = withIds(route.stops);
        await copilotCmd.setRoute(sessionId, driverOrigin, (place ?? route.destination).placeId, stops.map((s) => s.placeId), mode, route.version, stops.map((s) => s.sid), route.target ?? null);
      } else if (place) {
        await copilotCmd.edit(sessionId, { type: "setDestination", placeId: place.placeId }, route.version);
      }
      return true;
    });
    if (ok) onClose();
  }
  return (
    <Sheet title="Change destination" onClose={onClose}
      footer={<Button size="lg" className="w-full" busy={cmd.busy} disabled={!place && !modeChanged} onClick={() => void submit()}>Start Navigation</Button>}>
      <div className="flex flex-col gap-3">
        {who === "driver" ? <Segmented legend="Travel mode" value={mode} onChange={setMode} options={MODES} /> : null}
        {who === "driver" && mode === "TWO_WHEELER" ? <NoticeTravelMode /> : null}
        <PlaceSearch label="New destination" near={near} onSelect={setPlace} />
        <p className="text-sm text-secondary">Now: <strong className="text-ink">{route.destination.name}</strong>{place ? <> → <strong className="text-ink">{place.name}</strong></> : null}</p>
        {cmd.error ? <ErrorNotice error={cmd.error} title="Not changed — the current route continues" /> : null}
      </div>
    </Sheet>
  );
}

/** Add / remove unfinished stops. Stops the driver reaches disappear by themselves. */
export function CopilotStopsSheet({ sessionId, route, near, onClose }: { sessionId: string; route: CopilotRoute; near?: LatLng | null; onClose: () => void }) {
  const cmd = useCommand();
  const [done, setDone] = useState<string | null>(null);
  const stops = withIds(route.stops);
  async function apply(change: Parameters<typeof copilotCmd.edit>[1], label: string) {
    if (cmd.busy) return; // one change at a time; a second tap never sends a duplicate
    setDone(null);
    const r = await cmd.run(() => copilotCmd.edit(sessionId, change, route.version));
    if (r) setDone(`${label}. Route updated (v${r.version}).`);
  }
  return (
    <Sheet title="Add / remove stops" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {stops.length < MAX_STOPS
          ? <PlaceSearch label="Add a stop" near={near} onSelect={(p) => void apply({ type: "addStop", placeId: p.placeId }, `Added ${p.name}`)} />
          : <Notice tone="info" title={`Up to ${MAX_STOPS} stops`} />}
        {stops.length ? (
          <ol className="flex flex-col divide-y divide-outline rounded-small border border-outline" aria-label="Stops not yet visited">
            {stops.map((s, i) => (
              <li key={s.sid} className="flex min-h-12 items-center justify-between gap-2 px-3">
                <LegLabel stop={s} destination={route.destination} bold={s.sid === route.target} />
                <Button variant="ghost" disabled={cmd.busy} aria-label={`Remove stop ${s.name}`} onClick={() => void apply({ type: "removeStop", stopIndex: i }, `Removed ${s.name}`)}>Remove</Button>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-secondary">No stops. Reached stops are removed automatically.</p>}
        <div aria-live="polite">
          {cmd.busy ? <Notice tone="wait" title="Updating the route…">The current route stays in use until the new one is ready.</Notice> : null}
          {done && !cmd.busy && !cmd.error ? <Notice tone="success" title={done} /> : null}
        </div>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </Sheet>
  );
}
