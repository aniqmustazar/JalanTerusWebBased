// Boundary parser for routes read back from the Realtime Database.
// RTDB never stores empty arrays: a route saved with `stops: []` or `steps: []` comes back WITHOUT that field.
// Missing/null optional lists therefore mean "empty"; anything else that is not a valid list is malformed.
import { isValidLatLng } from "./geo";
import type { Place, RouteGeometry, RouteStep } from "./types";

export type StoredRouteResult<T> = { ok: true; route: T } | { ok: false; problem: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function isPlace(v: unknown): v is Place {
  return isObj(v) && typeof v.placeId === "string" && v.placeId.length > 0 && typeof v.name === "string" && isValidLatLng(v as { lat: unknown; lng: unknown });
}

function isStep(v: unknown): v is RouteStep {
  return isObj(v) && isNum(v.distanceM) && isObj(v.start) && isObj(v.end)
    && isValidLatLng(v.start as { lat: unknown; lng: unknown }) && isValidLatLng(v.end as { lat: unknown; lng: unknown })
    && (v.instruction === undefined || typeof v.instruction === "string")
    && (v.maneuver === undefined || typeof v.maneuver === "string");
}

/** undefined/null → [] (RTDB omission). A non-array or an array with an invalid entry → problem string. */
function optionalList<T>(v: unknown, valid: (x: unknown) => x is T, name: string): T[] | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return `${name} is not a list`;
  return v.every(valid) ? v : `${name} contains an invalid entry`;
}

/**
 * Validates a stored route and restores omitted `stops`/`steps` to []. Real stops keep their order and fields.
 * Never fabricates a destination or geometry: a malformed route is reported, not repaired.
 */
export function parseStoredRoute<T extends RouteGeometry & { destination: Place; stops: Place[] }>(raw: unknown): StoredRouteResult<T> {
  if (!isObj(raw)) return { ok: false, problem: "route is not an object" };
  if (!isPlace(raw.destination)) return { ok: false, problem: "destination is missing or invalid" };
  if (typeof raw.polyline !== "string" || raw.polyline.length === 0) return { ok: false, problem: "route line is missing" };
  if (!isNum(raw.etaSec) || !isNum(raw.distanceM)) return { ok: false, problem: "route totals are invalid" };
  const stops = optionalList(raw.stops, isPlace, "stops");
  if (typeof stops === "string") return { ok: false, problem: stops };
  const steps = optionalList(raw.steps, isStep, "steps");
  if (typeof steps === "string") return { ok: false, problem: steps };
  return { ok: true, route: { ...raw, stops, steps } as unknown as T };
}
