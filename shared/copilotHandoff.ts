// Solo ⇄ Co-Pilot handoff decisions (pure; the backend stays the authority for the session route).
import { stopsAhead, type Track } from "./guidance";
import type { CopilotRoute, Place, TravelMode } from "./types";

export interface Journey { destination: Place; stops: Place[]; travelMode: TravelMode }

/** The journey still ahead: same destination and travel mode, only stops not yet passed, in their order. */
export function remainingJourney(j: Journey, track: Track, alongM: number | null): Journey {
  return { destination: j.destination, travelMode: j.travelMode, stops: stopsAhead(j.stops, track, alongM) };
}

const sameJourney = (a: Journey, b: Journey) =>
  a.destination.placeId === b.destination.placeId && a.travelMode === b.travelMode
  && a.stops.length === b.stops.length && a.stops.every((s, i) => s.placeId === b.stops[i].placeId);

export type HandoffStep =
  | { kind: "setRoute"; baseVersion: number } // empty session (new, or an earlier attempt that never set a route)
  | { kind: "resume" } // this journey is already there (e.g. an earlier attempt whose response was lost)
  | { kind: "conflict"; existing: CopilotRoute }; // a different live journey: the driver must choose, never silent

/** What to do with the live session `create` returned, given its current route. */
export function handoffStep(sessionRoute: CopilotRoute | null, journey: Journey): HandoffStep {
  if (!sessionRoute) return { kind: "setRoute", baseVersion: 0 };
  return sameJourney(sessionRoute, journey) ? { kind: "resume" } : { kind: "conflict", existing: sessionRoute };
}
