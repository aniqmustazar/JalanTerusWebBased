"use client";
import { useState } from "react";
import { MAX_STOPS } from "@shared/constants";
import type { CopilotRoute, LatLng, Place } from "@shared/types";
import { Button, Card, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { copilotCmd, type ChangeInput } from "@/lib/repositories/commands";

/**
 * Direct Co-Pilot route edits (owner decision, 5 Dec 2026: no driver approval). Each change is sent with the route
 * version it was made on; it counts as done only when the backend accepts it, and both screens then update from
 * the shared session subscription.
 */
export function RouteEditor({ sessionId, route, near, who }: { sessionId: string; route: CopilotRoute | null; near?: LatLng | null; who: "driver" | "passenger" }) {
  const canAdd = !!route && route.stops.length < MAX_STOPS;
  const [type, setType] = useState<"setDestination" | "addStop">("setDestination");
  const [place, setPlace] = useState<Place | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const cmd = useCommand();
  const mode = type === "addStop" && canAdd ? "addStop" : "setDestination";

  async function apply(change: ChangeInput, label: string) {
    if (cmd.busy) return; // one change at a time; a second tap never sends a duplicate
    setDone(null);
    const r = await cmd.run(() => copilotCmd.edit(sessionId, change, route?.version ?? 0));
    if (r) { setDone(`${label}. Route updated (v${r.version}).`); setPlace(null); }
  }

  return (
    <Card aria-labelledby="edit-h">
      <h2 id="edit-h" className="text-heading font-bold">Change the route</h2>
      <p className="mb-2 text-sm text-secondary">
        {who === "passenger" ? "Changes apply right away for you and the driver. No approval step." : "Your passenger can also change the destination and stops directly."} Routes are planned from the driver&apos;s current position.
      </p>
      <div className="flex flex-col gap-3">
        {route?.stops.length ? (
          <ol className="flex flex-col gap-2" aria-label="Stops">
            {route.stops.map((s, i) => (
              <li key={`${s.placeId}-${i}`} className="flex items-center justify-between gap-2">
                <span>Stop {i + 1}: {s.name}</span>
                <Button variant="ghost" disabled={cmd.busy} aria-label={`Remove stop ${s.name}`} onClick={() => apply({ type: "removeStop", stopIndex: i }, `Removed ${s.name}`)}>Remove</Button>
              </li>
            ))}
          </ol>
        ) : null}
        {canAdd ? (
          <Segmented legend="Change" value={mode} onChange={setType} options={[{ value: "setDestination", label: "New destination" }, { value: "addStop", label: "Add a stop" }]} />
        ) : null}
        <PlaceSearch label={mode === "addStop" ? "Stop to add" : "New destination"} near={near} onSelect={setPlace} />
        {place ? <p>Selected: <strong>{place.name}</strong></p> : null}
        <Button size="lg" busy={cmd.busy} disabled={!place || cmd.busy} onClick={() => place && apply(
          mode === "addStop" ? { type: "addStop", placeId: place.placeId } : { type: "setDestination", placeId: place.placeId },
          mode === "addStop" ? `Added ${place.name}` : `Destination changed to ${place.name}`,
        )}>{mode === "addStop" ? "Add this stop" : "Go here instead"}</Button>
        <div aria-live="polite">
          {cmd.busy ? <Notice tone="wait" title="Updating the route…">The current route stays in use until the new one is ready.</Notice> : null}
          {done && !cmd.busy && !cmd.error ? <Notice tone="success" title={done} /> : null}
        </div>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </Card>
  );
}
