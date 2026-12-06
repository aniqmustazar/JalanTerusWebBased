// Fixed-endpoint adapters for Google Places (New) and Routes. Never accept URLs from clients.
import { MAX_ROUTE_STEPS } from "../../../../shared/constants";
import type { LatLng, Place, RouteGeometry, RouteStep, TravelMode } from "../../../../shared/types";
import { EMULATOR, ROUTES_KEY } from "../core/admin";
import { fakePlace, fakeRoute } from "./emulatorFake";
import { fail, logSafe } from "../core/errors";

const PLACES_URL = "https://places.googleapis.com/v1/places/";
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const TIMEOUT_MS = 10_000;
const MANEUVER_RE = /^[A-Z_]{2,40}$/;

/** Node 22 fetch (undici) keeps connections alive and reuses them across invocations on a warm instance. */
async function call(provider: "places" | "routes", url: string, init: RequestInit): Promise<Response> {
  const started = Date.now();
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    // Never log the URL (it carries the place ID) or headers (API key).
    logSafe("provider_call_failed", { provider, timeout: (err as Error)?.name === "TimeoutError", durationMs: Date.now() - started });
    fail("PROVIDER_UNAVAILABLE", { provider: "google" });
  }
}

/** Resolves a Places (New) place ID to verified name and coordinates (PLACE_UNRESOLVED if unknown). */
export async function resolvePlace(placeId: string): Promise<Place> {
  if (EMULATOR) return fakePlace(placeId); // local emulator: no provider request
  const res = await call("places", PLACES_URL + encodeURIComponent(placeId), {
    headers: { "X-Goog-Api-Key": ROUTES_KEY.value(), "X-Goog-FieldMask": "id,displayName,location" },
  });
  if (res.status === 404 || res.status === 400) fail("PLACE_UNRESOLVED");
  if (!res.ok) {
    logSafe("places_error", { status: res.status });
    fail("PROVIDER_UNAVAILABLE", { provider: "places", status: res.status });
  }
  const body = (await res.json()) as { id?: string; displayName?: { text?: string }; location?: { latitude?: number; longitude?: number } };
  if (!body.id || body.location?.latitude === undefined || body.location?.longitude === undefined) fail("PLACE_UNRESOLVED");
  return {
    placeId: body.id,
    name: (body.displayName?.text || "Selected place").slice(0, 120),
    lat: body.location.latitude,
    lng: body.location.longitude,
  };
}

type Waypoint = { placeId: string } | LatLng;
const toWaypoint = (w: Waypoint) =>
  "placeId" in w ? { placeId: w.placeId } : { location: { latLng: { latitude: w.lat, longitude: w.lng } } };

interface RoutesResponse {
  routes?: Array<{
    duration?: string;
    distanceMeters?: number;
    polyline?: { encodedPolyline?: string };
    legs?: Array<{
      steps?: Array<{
        distanceMeters?: number;
        startLocation?: { latLng?: { latitude: number; longitude: number } };
        endLocation?: { latLng?: { latitude: number; longitude: number } };
        navigationInstruction?: { instructions?: string; maneuver?: string };
      }>;
    }>;
  }>;
}

/** Computes one route with the server credential. Throws PROVIDER_UNAVAILABLE / TRAVEL_MODE_UNSUPPORTED. */
export async function computeRoute(origin: LatLng, destination: Waypoint, stops: Waypoint[], travelMode: TravelMode): Promise<RouteGeometry> {
  if (EMULATOR) return fakeRoute(origin, destination, stops, travelMode); // local emulator: no provider request
  const res = await call("routes", ROUTES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": ROUTES_KEY.value(),
      "X-Goog-FieldMask": [
        "routes.duration", "routes.distanceMeters", "routes.polyline.encodedPolyline",
        "routes.legs.steps.distanceMeters", "routes.legs.steps.startLocation", "routes.legs.steps.endLocation",
        "routes.legs.steps.navigationInstruction.instructions", "routes.legs.steps.navigationInstruction.maneuver",
      ].join(","),
    },
    body: JSON.stringify({
      origin: toWaypoint(origin),
      destination: toWaypoint(destination),
      intermediates: stops.map(toWaypoint),
      travelMode,
      routingPreference: "TRAFFIC_AWARE",
      languageCode: "en",
      regionCode: "MY",
      units: "METRIC",
    }),
  });
  if (!res.ok) {
    logSafe("routes_error", { status: res.status, travelMode });
    if (res.status === 400 && travelMode === "TWO_WHEELER") fail("TRAVEL_MODE_UNSUPPORTED");
    fail("PROVIDER_UNAVAILABLE", { provider: "routes", status: res.status });
  }
  const body = (await res.json()) as RoutesResponse;
  const r = body.routes?.[0];
  if (!r?.polyline?.encodedPolyline) {
    // Empty response: no route found for this mode/region.
    fail(travelMode === "TWO_WHEELER" ? "TRAVEL_MODE_UNSUPPORTED" : "PROVIDER_UNAVAILABLE", { provider: "routes", empty: true });
  }
  const steps: RouteStep[] = [];
  for (const leg of r.legs ?? []) {
    for (const s of leg.steps ?? []) {
      const a = s.startLocation?.latLng, b = s.endLocation?.latLng;
      if (!a || !b) continue;
      steps.push({
        instruction: (s.navigationInstruction?.instructions || "").slice(0, 200),
        // Structured manoeuvre type drives the UI icon; unknown or absent values fall back to a generic arrow.
        ...(MANEUVER_RE.test(s.navigationInstruction?.maneuver ?? "") ? { maneuver: s.navigationInstruction!.maneuver } : {}),
        distanceM: s.distanceMeters ?? 0,
        start: { lat: a.latitude, lng: a.longitude },
        end: { lat: b.latitude, lng: b.longitude },
      });
    }
  }
  return {
    polyline: r.polyline.encodedPolyline,
    etaSec: Number.parseInt((r.duration || "0s").replace("s", ""), 10) || 0,
    distanceM: r.distanceMeters ?? 0,
    steps: steps.slice(0, MAX_ROUTE_STEPS),
  };
}
