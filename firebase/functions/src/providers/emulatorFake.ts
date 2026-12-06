// LOCAL EMULATOR ONLY (FUNCTIONS_EMULATOR=true, demo-* project; see core/admin.ts). Deterministic stand-ins for
// Google Places/Routes so local testing never sends a provider request or spends quota. Never used in production.
import { distanceM } from "../../../../shared/geo";
import type { LatLng, Place, RouteGeometry, TravelMode } from "../../../../shared/types";

/** Same place id -> same fake point within ~10 km of Kuala Lumpur (real coordinates are unknown without Places). */
export function fakePlace(placeId: string): Place {
  let h = 2166136261;
  for (const c of placeId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = ((h >>> 0) % 10_000) / 10_000, b = (((h >>> 0) / 10_000) % 10_000) / 10_000;
  return { placeId, name: `Emulator place ${placeId.slice(-6)}`, lat: 3.139 + (a - 0.5) * 0.18, lng: 101.687 + (b - 0.5) * 0.18 };
}

function encode(points: LatLng[]): string {
  let out = "", plat = 0, plng = 0;
  const num = (v: number) => { let s = v < 0 ? ~(v << 1) : v << 1; while (s >= 0x20) { out += String.fromCharCode((0x20 | (s & 0x1f)) + 63); s >>= 5; } out += String.fromCharCode(s + 63); };
  for (const p of points) {
    const lat = Math.round(p.lat * 1e5), lng = Math.round(p.lng * 1e5);
    num(lat - plat); num(lng - plng);
    plat = lat; plng = lng;
  }
  return out;
}

type Waypoint = { placeId: string } | LatLng;
const at = (w: Waypoint): LatLng => ("placeId" in w ? fakePlace(w.placeId) : w);

/** Straight segments origin -> stops -> destination, one step per segment. */
export function fakeRoute(origin: LatLng, destination: Waypoint, stops: Waypoint[], travelMode: TravelMode): RouteGeometry {
  const pts = [origin, ...stops.map(at), at(destination)];
  const steps = pts.slice(1).map((end, i) => ({ instruction: `Emulator leg ${i + 1}: head straight`, maneuver: "STRAIGHT", distanceM: Math.round(distanceM(pts[i], end)), start: pts[i], end }));
  const total = steps.reduce((s, x) => s + x.distanceM, 0);
  return { polyline: encode(pts), distanceM: total, etaSec: Math.round(total / (travelMode === "TWO_WHEELER" ? 12 : 10)), steps };
}
