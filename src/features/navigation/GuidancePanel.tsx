"use client";
import { useMemo, type ReactNode } from "react";
import { MAX_ACCURACY_M, MAX_FIX_AGE_MS } from "@shared/constants";
import { estimateRemainingSec, formatDistance, formatDuration, stopsAhead } from "@shared/guidance";
import type { LatLng, RouteGeometry } from "@shared/types";
import { Button, ErrorNotice, Notice } from "@/components/ui";
import type { Position } from "@/features/locations/useLocation";
import { useNow } from "@/hooks/useRtdb";
import { ManeuverIcon, maneuverWords } from "./ManeuverIcon";
import type { MapNav } from "./MapView";
import { useMovementHeading, useNavCamera, useRecalculation, useRouteProgress, type CameraMode } from "./useNavigation";

/** Everything one navigation screen needs: progress, heading, camera intent and controlled recalculation. */
export function useNavSession<T>(opts: {
  route: RouteGeometry; position: Position | null; initialMode?: CameraMode;
  /** Automatic bounded rerouting when off-route (default true). Manual Reroute stays available either way. */
  autoReroute?: boolean;
  /** aheadOf(stops) keeps only the stops still ahead on the route being driven, so a reroute never revisits completed stops. */
  fetch?: (origin: LatLng, aheadOf: <S extends LatLng>(stops: S[]) => S[]) => Promise<T>; apply?: (result: T) => void;
}) {
  const progress = useRouteProgress(opts.route, opts.position);
  const heading = useMovementHeading(opts.position);
  const camera = useNavCamera(opts.initialMode ?? "follow");
  const recalc = useRecalculation<T>({
    enabled: (opts.autoReroute ?? true) && camera.mode !== "preview", offRoute: progress.view?.status === "offRoute", position: opts.position,
    fetch: opts.fetch && ((o: LatLng) => opts.fetch!(o, (stops) => stopsAhead(stops, progress.track, progress.view?.alongM ?? null))), apply: opts.apply ?? (() => undefined),
  });
  const mapNav: MapNav = useMemo(() => ({ camera, position: opts.position, heading, path: progress.path }), [camera, opts.position, heading, progress.path]);
  return { route: opts.route, position: opts.position, progress, heading, camera, recalc, mapNav };
}
export type NavSession = ReturnType<typeof useNavSession>;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * Compact map overlay: next manoeuvre icon + distance + short road label on top; remaining journey, status and
 * camera controls at the bottom. No step list, no external navigation link. Screen readers get one full sentence
 * whenever the instruction changes (not on every distance update).
 */
export function GuidanceOverlay({ session, title, destinationName, onStop, paused, extra }: {
  session: NavSession; title: string; destinationName?: string; onStop?: () => void; paused?: boolean; extra?: ReactNode;
}) {
  const { progress, camera, recalc, position, route } = session;
  const v = progress.view;
  const now = useNow(5000);
  const stale = !!position && now - position.capturedAt > MAX_FIX_AGE_MS;
  const remainingM = v ? v.remainingM : Math.round(progress.track.length || route.distanceM);
  const remainingSec = estimateRemainingSec(route, progress.track, remainingM);
  const arrived = v?.status === "arrived";
  const next = v?.next ?? null;
  const nextText = next ? (next.instruction || maneuverWords(next.maneuver)) : destinationName ? `Arrive at ${destinationName}` : "Arrive at destination";
  const distance = next ? next.distanceM : remainingM;
  // Announced only when the instruction itself changes, so screen readers are not flooded on every fix.
  const sentence = !v ? "Waiting for your location to start guidance."
    : arrived ? `You have arrived${destinationName ? ` at ${destinationName}` : ""}.`
    : `Next: ${nextText}.`;

  return (
    <>
      <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-col gap-2 md:max-w-md">
        <section aria-label={`${title}: next instruction`} className="pointer-events-auto flex items-center gap-3 rounded-card bg-driver p-3 text-white shadow-lg">
          {v ? (
            <>
              <ManeuverIcon maneuver={arrived || !next ? "ARRIVE" : next.maneuver} className="size-14 shrink-0 text-mint" />
              <div className="min-w-0">
                {arrived ? <p className="text-title font-bold">You have arrived</p>
                  : <p className="text-display font-bold leading-none"><span className="sr-only">In </span>{formatDistance(distance)}</p>}
                <p className="line-clamp-2 text-lg font-semibold">{arrived ? (destinationName ?? "Destination") : nextText}</p>
              </div>
            </>
          ) : <p className="text-lg font-semibold">Waiting for your location to start guidance…</p>}
          <p className="sr-only" aria-live="polite">{sentence}</p>
        </section>
        <div className="pointer-events-auto flex flex-wrap gap-2" role="status">
          {paused ? <Chip tone="amber">Paused — page hidden</Chip> : null}
          {stale && !paused ? <Chip tone="amber">GPS update delayed</Chip> : null}
          {v?.status === "weakSignal" && v.accuracyM !== null ? <Chip tone="amber">Weak GPS ±{Math.round(v.accuracyM)} m (needs ≤ {MAX_ACCURACY_M} m)</Chip> : null}
          {v?.status === "offRoute" ? <Chip tone="red">Off route{recalc.state.k === "running" ? " — rerouting…" : ""}</Chip> : null}
          {recalc.state.k === "needsFix" ? <Chip tone="amber">Rerouting needs a fresh GPS fix ≤ {MAX_ACCURACY_M} m</Chip> : null}
        </div>
        {recalc.state.k === "failed" ? <div className="pointer-events-auto"><ErrorNotice error={recalc.state.error} title="Could not reroute — still showing the last route" /></div> : null}
        {extra ? <div className="pointer-events-auto">{extra}</div> : null}
      </div>

      {/* bottom-7 keeps Google's logo and attribution visible below the bar */}
      <div className="absolute inset-x-2 bottom-7 z-10 rounded-card bg-surface/95 p-3 shadow-lg md:left-auto md:w-[26rem]">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-title font-bold text-primary">
            ≈ {formatDuration(remainingSec)} <span className="text-base font-normal text-secondary">· {formatDistance(remainingM)} left</span>
          </p>
          <p className="text-sm text-secondary">arrive ~{clock(now + remainingSec * 1000)} <abbr title="Estimated from the planned route duration, not live traffic">est.</abbr></p>
        </div>
        <p className="truncate text-sm text-secondary">{title}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {camera.mode === "preview" ? <Button size="lg" className="flex-1" onClick={() => camera.setMode("follow")}>Start navigation</Button> : null}
          {camera.mode === "free" || camera.mode === "overview" ? <Button className="flex-1" onClick={() => camera.setMode("follow")}>Recenter</Button> : null}
          {camera.mode === "follow" ? <Button variant="outline" className="flex-1" onClick={() => camera.setMode("overview")}>Overview</Button> : null}
          {recalc.available && camera.mode !== "preview" ? <Button variant="outline" busy={recalc.state.k === "running"} onClick={recalc.recalculate}>Reroute</Button> : null}
          {onStop ? <Button variant="dangerOutline" onClick={onStop}>Stop</Button> : null}
        </div>
      </div>
    </>
  );
}

function Chip({ tone, children }: { tone: "amber" | "red"; children: ReactNode }) {
  return <span className={`rounded-full px-3 py-1 text-sm font-bold shadow ${tone === "red" ? "bg-danger text-white" : "bg-pale-warning text-warning"}`}>{children}</span>;
}

/** Route summary that tolerates routes without stops (RTDB omits empty arrays) — callers should still pass parsed routes. */
export function RouteSummary({ route, label }: { route: { destination: { name: string }; stops?: { name: string }[] | null; etaSec: number; distanceM: number }; label: string }) {
  const stops = Array.isArray(route.stops) ? route.stops : [];
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-semibold text-secondary">{label}</p>
      <p className="text-heading font-bold">{route.destination.name}</p>
      <p className="text-title font-bold text-primary">{formatDuration(route.etaSec)} <span className="text-base font-normal text-secondary">· {formatDistance(route.distanceM)} (planned)</span></p>
      {stops.length ? (
        <ol className="list-decimal pl-6 text-sm">{stops.map((s, i) => <li key={i}>Stop: {s.name}</li>)}</ol>
      ) : <p className="text-sm text-secondary">No stops</p>}
    </div>
  );
}

export function NoticeTravelMode() {
  return <Notice tone="info" title="Motorcycle routing">Uses Google&apos;s two-wheeler mode where supported in Malaysia. If Google cannot plan it, you will see a clear message — choose Car instead.</Notice>;
}
