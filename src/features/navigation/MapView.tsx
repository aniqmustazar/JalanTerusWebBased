"use client";
import { AdvancedMarker, APIProvider, Map, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { decodePolyline } from "@shared/geo";
import type { LatLng } from "@shared/types";
import { Notice } from "@/components/ui";
import { publicEnv } from "@/lib/config/env";
import type { Position } from "@/features/locations/useLocation";
import type { NavCamera } from "./useNavigation";
import { watchUserGestures } from "./cameraGestures";

export interface MapMarker {
  id: string;
  position: LatLng;
  label: string;
  kind: "me" | "member" | "stale" | "host" | "sos" | "sosActivation" | "destination" | "stop";
  /** Travel heading for the "me" marker (degrees from north); null keeps the neutral dot. */
  heading?: number | null;
}

/** Camera-controlled navigation map (follow / overview / free exploration). */
export interface MapNav {
  camera: NavCamera;
  position: Position | null;
  heading: number | null;
  path: LatLng[];
}

const DEFAULT_CENTER = { lat: 3.139, lng: 101.6869 }; // Kuala Lumpur — initial camera only, never shown as anyone's position
const FOLLOW_ZOOM = 17;
// Room for the top manoeuvre banner and bottom journey bar when fitting the route.
const OVERLAY_PADDING = { top: 150, bottom: 190, left: 40, right: 40 };

/** Loads the Maps JavaScript API once. Without a browser key the rest of the app keeps working. */
export function MapsProvider({ children }: { children: ReactNode }) {
  if (!publicEnv.mapsApiKey) return <>{children}</>;
  return <APIProvider apiKey={publicEnv.mapsApiKey} libraries={["places", "marker"]} region="MY" language="en">{children}</APIProvider>;
}

/** Wide screens keep Google's zoom buttons; phones use pinch/double-tap so controls never collide with the rails. */
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function MapView({ markers, polyline, personalPolyline, center, className = "h-[45vh] md:h-full", nav, immersive, children }: {
  markers: MapMarker[];
  /** Shared (convoy) route. */
  polyline?: string | null;
  /** Personal route (Solo, Co-Pilot, recovery, SOS). */
  personalPolyline?: string | null;
  center?: LatLng | null;
  className?: string;
  nav?: MapNav | null;
  /** Full-bleed map inside MapShell: no rounded frame, Google's default buttons off (our rails replace them). */
  immersive?: boolean;
  /** Overlays drawn on top of the map (absolute-positioned by the caller). */
  children?: ReactNode;
}) {
  const [mapHeading, setMapHeading] = useState(0);
  const wide = useWide();
  const frame = immersive ? "h-full" : `rounded-card border border-outline ${className}`;
  if (!publicEnv.mapsApiKey) {
    return (
      <div className={`relative flex flex-col justify-center gap-3 bg-[#E8EFE8] p-4 ${frame}`}>
        <Notice tone="wait" title="Map unavailable: NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not set">
          Routes, votes, SOS and member lists still work. See docs/setup/03-GOOGLE-MAPS-AND-KEY-RESTRICTIONS.md.
        </Notice>
        {children}
      </div>
    );
  }
  return (
    <div className={`relative overflow-hidden ${frame}`}>
      <div className="absolute inset-0" role="region" aria-label="Map. Positions, the route and the next manoeuvre are also given as text on this page.">
        {/* I2-03 flat 2D map: vector (heading-up follow + Advanced Markers) with tilt fixed at 0 and tilt gestures off, so
            buildings stay flat footprints. Turning 3D buildings off for every zoom is a Map ID style setting (see README). */}
        <Map mapId={publicEnv.mapsMapId} renderingType="VECTOR" defaultCenter={center ?? DEFAULT_CENTER} defaultZoom={center ? 15 : 11}
          defaultTilt={0} tiltInteractionEnabled={false} gestureHandling="greedy" disableDefaultUI={!!nav || immersive} zoomControl={immersive ? wide : undefined} clickableIcons={false}>
          {markers.map((m) => (
            <AdvancedMarker key={m.id} position={m.position} title={m.label} zIndex={m.kind === "me" ? 1000 : undefined}>
              <MarkerPin kind={m.kind} label={m.label} rotation={m.kind === "me" && m.heading != null ? m.heading - mapHeading : null} />
            </AdvancedMarker>
          ))}
          {/* Personal drawn under shared when both exist, so the convoy line stays visible. Both solid with a dark casing. */}
          <RouteLine encoded={personalPolyline ?? null} color="#D9822B" />
          <RouteLine encoded={polyline ?? null} color="#0A9C83" />
          <HeadingWatcher onHeading={setMapHeading} />
          {nav ? <NavCameraControl nav={nav} /> : <FitTo markers={markers} encoded={polyline ?? personalPolyline ?? null} />}
        </Map>
      </div>
      {children}
    </div>
  );
}

function MarkerPin({ kind, label, rotation }: { kind: MapMarker["kind"]; label: string; rotation: number | null }) {
  if (kind === "me") {
    return (
      <div className="flex size-9 items-center justify-center rounded-full border-[3px] border-white bg-primary shadow-lg" aria-label={label}>
        {rotation === null
          ? <span aria-hidden className="size-3 rounded-full bg-white" />
          : <svg aria-hidden viewBox="0 0 24 24" className="size-6 text-white" style={{ transform: `rotate(${rotation}deg)` }}><path d="M12 2l7 19-7-4-7 4z" fill="currentColor" /></svg>}
      </div>
    );
  }
  const style: Record<Exclude<MapMarker["kind"], "me">, string> = {
    host: "bg-ink text-white border-white",
    member: "bg-white text-primary border-primary",
    stale: "bg-pale-warning text-warning border-warning",
    sos: "bg-danger text-white border-white",
    sosActivation: "bg-pale-danger text-danger border-danger",
    destination: "bg-danger text-white border-white",
    stop: "bg-white text-ink border-ink",
  };
  const sym: Record<Exclude<MapMarker["kind"], "me">, string> = { host: "★", member: "●", stale: "◌", sos: "!", sosActivation: "!", destination: "⚑", stop: "◆" };
  return (
    <div className={`flex max-w-40 items-center gap-1 rounded-full border-2 px-2 py-0.5 text-xs font-bold shadow ${style[kind]}`}>
      <span aria-hidden>{sym[kind]}</span><span className="truncate">{label}</span>
    </div>
  );
}

function RouteLine({ encoded, color }: { encoded: string | null; color: string }) {
  const map = useMap();
  const path = useMemo(() => (encoded ? decodePolyline(encoded) : []), [encoded]);
  useEffect(() => {
    if (!map || path.length < 2) return;
    const casing = new google.maps.Polyline({ path, map, strokeColor: "#0B2E28", strokeOpacity: 0.9, strokeWeight: 10, zIndex: 1, clickable: false });
    const core = new google.maps.Polyline({ path, map, strokeColor: color, strokeOpacity: 1, strokeWeight: 6, zIndex: 2, clickable: false });
    return () => { casing.setMap(null); core.setMap(null); };
  }, [map, path, color]);
  return null;
}

/** Tracks this map's rotation so the own-position arrow points along the travel direction on screen. */
function HeadingWatcher({ onHeading }: { onHeading: (h: number) => void }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    // heading_changed fires every frame of a follow glide or rotate gesture; whole degrees let React skip the
    // identical updates instead of re-rendering the map and every marker per frame.
    const l = map.addListener("heading_changed", () => onHeading(Math.round(map.getHeading() ?? 0)));
    return () => l.remove();
  }, [map, onHeading]);
  return null;
}

function FitTo({ markers, encoded }: { markers: MapMarker[]; encoded: string | null }) {
  const map = useMap();
  // Fit once per route change (not on every location tick, so users can pan freely).
  const key = encoded ?? markers.map((m) => m.id).sort().join(",");
  useEffect(() => {
    if (!map) return;
    const pts = [...(encoded ? decodePolyline(encoded) : []), ...markers.map((m) => m.position)];
    if (pts.length === 0) return;
    if (pts.length === 1) { map.setCenter(pts[0]); map.setZoom(15); return; }
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    map.fitBounds(b, 48);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

/**
 * Applies the camera intent to THIS map only. Follow = close camera that tracks each fresh fix (heading-up and
 * flat on vector maps, north-up fallback on raster). Preview/overview = fit the route once on entry or route change.
 * A user gesture switches to free exploration (no snapping back) until Recenter.
 */
function NavCameraControl({ nav }: { nav: MapNav }) {
  const map = useMap();
  const { camera, position, heading, path } = nav;
  const anim = useRef<number | null>(null);
  const onUserMove = camera.onUserMove;

  useEffect(() => (map ? watchUserGestures(map, onUserMove) : undefined), [map, onUserMove]);

  // Preview / overview: fit route + own position, north-up, once per entry or route replacement.
  useEffect(() => {
    if (!map || (camera.mode !== "preview" && camera.mode !== "overview")) return;
    const pts = [...path, ...(position ? [position] : [])];
    if (pts.length === 0) return;
    if (map.getRenderingType() === "VECTOR") { map.setHeading(0); map.setTilt(0); }
    if (pts.length === 1) { map.setCenter(pts[0]); map.setZoom(15); return; }
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    map.fitBounds(b, OVERLAY_PADDING);
    // position deliberately excluded: never fitBounds on every location update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, camera.mode, path]);

  // Follow: smooth move to each fresh fix.
  useEffect(() => {
    if (!map || camera.mode !== "follow" || !position) return;
    if (map.getRenderingType() !== "VECTOR") {
      // Raster fallback: no rotation/tilt available, keep north-up; the arrow marker shows the heading instead.
      map.panTo(position);
      if (map.getZoom() !== FOLLOW_ZOOM) map.setZoom(FOLLOW_ZOOM);
      return;
    }
    const from = { c: map.getCenter()?.toJSON() ?? position, h: map.getHeading() ?? 0, z: map.getZoom() ?? FOLLOW_ZOOM };
    const to = { lat: position.lat, lng: position.lng, h: heading ?? from.h };
    const dh = ((to.h - from.h + 540) % 360) - 180; // shortest rotation
    const start = performance.now(), DURATION = 650;
    if (anim.current !== null) cancelAnimationFrame(anim.current);
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / DURATION), e = 1 - (1 - k) ** 3;
      map.moveCamera({
        center: { lat: from.c.lat + (to.lat - from.c.lat) * e, lng: from.c.lng + (to.lng - from.c.lng) * e },
        heading: (from.h + dh * e + 360) % 360, tilt: 0, zoom: from.z + (FOLLOW_ZOOM - from.z) * e,
      });
      anim.current = k < 1 ? requestAnimationFrame(step) : null;
    };
    anim.current = requestAnimationFrame(step);
    // Leaving follow (gesture, Overview, Stop) or a newer fix stops this glide; it never fights the next camera intent.
    return () => { if (anim.current !== null) { cancelAnimationFrame(anim.current); anim.current = null; } };
  }, [map, camera.mode, position, heading]);

  return null;
}
