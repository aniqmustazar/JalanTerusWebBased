"use client";
import { useMemo, useRef, type ReactNode } from "react";
import { MAX_ACCURACY_M, MAX_FIX_AGE_MS } from "@shared/constants";
import { estimateRemainingSec, formatDistance, formatDuration, stopsAhead } from "@shared/guidance";
import type { LatLng, RouteGeometry } from "@shared/types";
import { Button, ErrorNotice, Notice } from "@/components/ui";
import type { Position } from "@/features/locations/useLocation";
import { useNow } from "@/hooks/useRtdb";
import { IconButton } from "@/components/icons/AppIcon";
import { ManeuverIcon, maneuverWords } from "./ManeuverIcon";
import { useVoiceGuidance } from "./voiceGuidance";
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
 * Compact top guidance (U03): next manoeuvre icon, distance and a short instruction, white on dark (never dark on dark).
 * Status chips (paused, delayed or weak GPS, off route) sit right under it. Screen readers get one sentence whenever
 * the instruction changes, not on every distance update.
 */
export function GuidanceBanner({ session, destinationName, paused, targetIsStop }: {
  session: NavSession; destinationName?: string; paused?: boolean; targetIsStop?: boolean;
}) {
  const { progress, recalc, position } = session;
  const v = progress.view;
  const now = useNow(5000);
  const stale = !!position && now - position.capturedAt > MAX_FIX_AGE_MS;
  const arrived = v?.status === "arrived";
  const next = v?.next ?? null;
  const where = destinationName ?? "destination";
  const nextText = next ? (next.instruction || maneuverWords(next.maneuver)) : `Arrive at ${where}`;
  const distance = next ? next.distanceM : v?.remainingM ?? 0;
  // I2-02: this banner owns the spoken guidance for its journey (mute is per device, independent of room audio).
  const voice = useVoiceGuidance({ view: v, routeKey: session.route, active: session.camera.mode !== "preview" && !paused, fixAt: position?.capturedAt ?? null, where, targetIsStop: !!targetIsStop });
  const sentence = !v ? "Waiting for your location to start guidance."
    : arrived ? (targetIsStop ? `Arriving at stop ${where}.` : `You have arrived at ${where}.`) : `Next: ${nextText}.`;
  return (
    <div className="flex flex-col gap-1.5">
      <section aria-label="Next instruction" className="flex items-center gap-3 rounded-card bg-driver px-3 py-2 text-white shadow-[var(--shadow-float)]">
        {v ? (
          <>
            <ManeuverIcon maneuver={arrived || !next ? "ARRIVE" : next.maneuver} className="size-10 shrink-0 text-mint" />
            <div className="min-w-0 text-white">
              {arrived ? <p className="text-heading font-bold">{targetIsStop ? "Arriving at stop" : "You have arrived"}</p>
                : <p className="text-title font-bold"><span className="sr-only">In </span>{formatDistance(distance)}</p>}
              <p className="line-clamp-2 font-semibold leading-snug">{arrived ? where : nextText}</p>
            </div>
          </>
        ) : <p className="py-1 font-semibold text-white">Waiting for your location to start guidance…</p>}
        <p className="sr-only" aria-live="polite">{sentence}</p>
      </section>
      <div className="flex items-start gap-1.5">
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5" role="status">
        {paused ? <Chip tone="amber">Paused — page hidden</Chip> : null}
        {stale && !paused ? <Chip tone="amber">GPS update delayed</Chip> : null}
        {v?.status === "weakSignal" && v.accuracyM !== null ? <Chip tone="amber">Weak GPS ±{Math.round(v.accuracyM)} m (needs ≤ {MAX_ACCURACY_M} m)</Chip> : null}
        {v?.status === "offRoute" ? <Chip tone="red">Off route{recalc.state.k === "running" ? " — rerouting…" : ""}</Chip> : null}
        {recalc.state.k === "needsFix" ? <Chip tone="amber">Rerouting needs a fresh GPS fix ≤ {MAX_ACCURACY_M} m</Chip> : null}
        {voice.state === "blocked" ? <Chip tone="amber">Tap the speaker to enable voice</Chip> : null}
      </div>
      {voice.state !== "unsupported" ? (
        <IconButton icon={voice.state === "on" ? "voiceOn" : "voiceOff"} aria-pressed={voice.state === "on"} onClick={voice.toggle}
          label={voice.state === "on" ? "Voice guidance on — tap to mute" : voice.state === "blocked" ? "Enable voice guidance" : "Voice guidance muted — tap to unmute"} />
      ) : null}
      </div>
    </div>
  );
}

/**
 * Compact bottom journey card: remaining time · distance · clock, an optional slot (title or leg carousel) and the
 * camera/route actions. Swiping the card up (or the chevron) calls onExpand when the screen offers more choices.
 */
export function GuidanceCard({ session, title, onStop, onExpand, expandLabel = "Route options", children }: {
  session: NavSession; title?: ReactNode; onStop?: () => void; onExpand?: () => void; expandLabel?: string; children?: ReactNode;
}) {
  const { progress, camera, recalc, route } = session;
  const v = progress.view;
  const now = useNow(5000);
  const remainingM = v ? v.remainingM : Math.round(progress.track.length || route.distanceM);
  const remainingSec = estimateRemainingSec(route, progress.track, remainingM);
  const swipe = useRef<number | null>(null);
  return (
    <section aria-label="Journey" className="rounded-card border border-outline bg-surface px-3 pb-3 pt-1.5 shadow-[var(--shadow-float)]"
      onPointerDown={onExpand ? (e) => { if (!(e.target as HTMLElement).closest("button")) swipe.current = e.clientY; } : undefined}
      onPointerUp={onExpand ? (e) => { if (swipe.current !== null && swipe.current - e.clientY > 36) onExpand(); swipe.current = null; } : undefined}>
      {onExpand ? (
        <button type="button" onClick={onExpand} className="press mx-auto flex min-h-8 w-full items-center justify-center" aria-label={expandLabel}>
          <span aria-hidden className="h-1.5 w-10 rounded-full bg-outline" />
        </button>
      ) : null}
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-title font-bold text-primary">
          {formatDuration(remainingSec)} <span className="text-base font-normal text-secondary">· {formatDistance(remainingM)}</span>
        </p>
        <p className="text-sm text-secondary">~{clock(now + remainingSec * 1000)} <abbr title="Estimated from the planned route duration, not live traffic">est.</abbr></p>
      </div>
      {children ?? (title ? <p className="truncate text-sm text-secondary">{title}</p> : null)}
      <div className="mt-2 flex flex-wrap gap-2">
        {camera.mode === "preview" ? <Button className="min-h-11 flex-1" onClick={() => camera.setMode("follow")}>Start navigation</Button> : null}
        {camera.mode === "free" || camera.mode === "overview" ? <Button className="min-h-11 flex-1" onClick={() => camera.setMode("follow")}>Recenter</Button> : null}
        {camera.mode === "follow" ? <Button variant="outline" className="min-h-11 flex-1" onClick={() => camera.setMode("overview")}>Overview</Button> : null}
        {recalc.available && camera.mode !== "preview" ? <Button variant="outline" className="min-h-11" busy={recalc.state.k === "running"} onClick={recalc.recalculate}>Reroute</Button> : null}
        {onStop ? <Button variant="dangerOutline" className="min-h-11" onClick={onStop}>Stop</Button> : null}
      </div>
      {recalc.state.k === "failed" ? <div className="mt-2"><ErrorNotice error={recalc.state.error} title="Could not reroute — still showing the last route" /></div> : null}
    </section>
  );
}

function Chip({ tone, children }: { tone: "amber" | "red"; children: ReactNode }) {
  return <span className={`rounded-full px-3 py-1 text-sm font-bold shadow ${tone === "red" ? "bg-danger text-white" : "bg-pale-warning text-warning"}`}>{children}</span>;
}

/** Destination + stops of a route. C03: no "(planned)" time/distance line here; live metrics live on the journey card. */
export function RouteSummary({ route, label }: { route: { destination: { name: string }; stops?: Array<{ name: string; sid?: string }> | null; etaSec: number; distanceM: number }; label: string }) {
  const stops = Array.isArray(route.stops) ? route.stops : [];
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-semibold text-secondary">{label}</p>
      <p className="text-heading font-bold">{route.destination.name}</p>
      {stops.length ? (
        <ol className="text-sm">{stops.map((s, i) => <li key={s.sid ?? i}><span aria-hidden>◆ </span>{s.name}</li>)}</ol>
      ) : <p className="text-sm text-secondary">No stops</p>}
    </div>
  );
}

export function NoticeTravelMode() {
  return <Notice tone="info" title="Motorcycle routing">Uses Google&apos;s two-wheeler mode where supported in Malaysia. If Google cannot plan it, you will see a clear message — choose Car instead.</Notice>;
}
