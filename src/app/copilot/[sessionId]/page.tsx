"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { MAX_FIX_AGE_MS } from "@shared/constants";
import { targetStop, withIds } from "@shared/journey";
import type { CopilotRoute } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { ImmersiveHeader, MapOverlay, MapShell } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { Button, ErrorNotice, Notice, Spinner, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { LeftoverStops, nextBase, useCopilotSession, useDriverGuideValue } from "@/features/copilot/CopilotShared";
import type { Position } from "@/features/locations/useLocation";
import { GuidanceBanner, GuidanceCard, useNavSession } from "@/features/navigation/GuidancePanel";
import { CopilotDestinationSheet, CopilotStopsSheet, routeMarkers } from "@/features/copilot/CopilotSheets";
import { LegCarousel, LegLabel, useLegSelection } from "@/features/navigation/LegCarousel";
import { MapsProvider, MapView } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { useNow, useServerTimeOffset, valueOf } from "@/hooks/useRtdb";
import { copilotCmd } from "@/lib/repositories/commands";

/**
 * I2-01: the passenger sees the DRIVER's guidance — same route, turn arrow, distance and ETA — computed by the shared
 * guidance code from the driver's published navigation position (copilotSessions/{id}/guide). The passenger's own GPS is
 * never used and the passenger never completes a stop. Stale, paused or other-version guidance shows a waiting state.
 */
function PassengerGuidance({ sessionId, route, driverName, children, rails }: {
  sessionId: string; route: CopilotRoute; driverName: string; children: React.ReactNode; rails: React.ReactNode;
}) {
  const guide = valueOf(useDriverGuideValue(sessionId));
  const offset = useServerTimeOffset();
  const now = useNow(5000) + offset;
  const fresh = !!guide && guide.routeVersion === route.version && now - guide.ts <= MAX_FIX_AGE_MS;
  const position = useMemo<Position | null>(() => (guide && guide.routeVersion === route.version
    ? { lat: guide.lat, lng: guide.lng, accuracy: guide.accuracy, heading: guide.heading ?? null, capturedAt: guide.ts - guide.ageMs - offset }
    : null), [guide, route.version, offset]);
  const nav = useNavSession<unknown>({ route, position, initialMode: "follow", autoReroute: false });
  const waiting = !guide || guide.routeVersion !== route.version ? `Waiting for ${driverName}'s guidance on this route…`
    : !fresh ? `${driverName}'s GPS update is delayed — showing the planned route`
    : !guide.following ? `${driverName} has paused navigation` : null;
  return (
    <MapView markers={[...(position ? [{ id: "driver", position, label: driverName, kind: "me" as const, heading: nav.heading }] : []), ...routeMarkers(route)]}
      personalPolyline={route.polyline} center={position} nav={nav.mapNav} immersive>
      <MapOverlay
        top={waiting ? <Notice tone="wait" title={waiting}>Turn guidance appears here as soon as the driver&apos;s phone is navigating.</Notice>
          : <GuidanceBanner session={nav} destinationName={(targetStop({ stops: withIds(route.stops), target: route.target ?? null }) ?? route.destination).name} targetIsStop={!!route.target} />}
        topLeft={rails}
        bottom={<GuidanceCard session={nav}>{children}</GuidanceCard>} />
    </MapView>
  );
}

/** Passenger view (P01): the passenger edits destination/stops and picks the driver's next leg directly. */
function Passenger() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { user } = useAuth();
  const s = useCopilotSession(sessionId);
  const meta = valueOf(s.meta);
  const route = valueOf(s.route);
  const cmd = useCommand();
  const [sheet, setSheet] = useState<"dest" | "stops" | null>(null);
  const legs = useLegSelection(async (t) => { if (route) await copilotCmd.selectTarget(sessionId, t, route.version); });

  // Leaving, removal or session end revokes read access; any later connection needs a new QR scan (CP-05/06).
  if (s.meta.status === "loading") return <AppShell title="Co-Pilot"><Spinner label="Loading session…" /></AppShell>;
  if (s.meta.status === "error" || !meta || meta.status === "ended" || meta.copilotUid !== user?.uid) {
    return (
      <AppShell title="Co-Pilot" subtitle="Passenger">
        <div className="flex flex-col gap-3">
          <Notice tone="info" title="Your Co-Pilot access has ended">The driver removed you, you left, or the session ended. Scan a new QR code to connect again.</Notice>
          <Link href="/copilot/join" className="inline-flex min-h-12 items-center font-semibold text-primary underline">Scan a new QR code</Link>
        </div>
      </AppShell>
    );
  }
  const leave = <Button variant="dangerOutline" className="min-h-11 px-3" busy={cmd.busy} onClick={() => cmd.run(() => copilotCmd.leave(sessionId))}>Leave</Button>;

  if (!route) {
    return (
      <AppShell title="Co-Pilot" subtitle={`Passenger for ${meta.driverName}`} actions={leave}>
        <div className="flex flex-col gap-3">
          {s.route.status === "invalid" ? <Notice tone="error" title="The current route could not be read">You can still set a new destination. Details: {s.route.problem}.</Notice>
            : s.route.status === "loading" ? <Notice tone="wait" title="Loading the route…" />
            : <Notice tone="info" title="No destination yet">Set one below; the driver&apos;s screen updates directly.</Notice>}
          {meta.arrived && s.route.status !== "loading" ? <Notice tone="success" title={`Arrived at ${meta.arrived.name}`}>Choose the next destination; the driver&apos;s screen updates directly.</Notice> : null}
          {s.route.status !== "loading" ? <PlaceSearch label={meta.arrived ? "Choose destination" : "Destination"} onSelect={(p) => void cmd.run(() => copilotCmd.edit(sessionId, { type: "setDestination", placeId: p.placeId }, nextBase(meta, null)))} /> : null}
          {s.route.status !== "loading" ? <LeftoverStops sessionId={sessionId} meta={meta} cmd={cmd} /> : null}
          {cmd.busy ? <Notice tone="wait" title="Updating…" /> : null}
          {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
        </div>
      </AppShell>
    );
  }

  const stops = withIds(route.stops);
  const tStop = targetStop({ stops, target: route.target ?? null });
  const sheetNode = sheet === "dest" ? <CopilotDestinationSheet sessionId={sessionId} route={route} who="passenger" near={route.destination} onClose={() => setSheet(null)} />
    : sheet === "stops" ? <CopilotStopsSheet sessionId={sessionId} route={route} near={route.destination} onClose={() => setSheet(null)} />
    : null;
  return (
    <MapShell sheet={sheetNode}
      header={<ImmersiveHeader mode="Co-Pilot" title={<LegLabel stop={tStop} destination={route.destination} bold />}
        subtitle={<span className="flex items-center gap-2">{tStop ? <LegLabel stop={null} destination={route.destination} /> : null}<span>· with {meta.driverName}</span></span>}
        actions={leave} />}>
      <PassengerGuidance sessionId={sessionId} route={route} driverName={meta.driverName} rails={<>
        <IconButton icon="changeDestination" label="Change destination" onClick={() => setSheet(sheet === "dest" ? null : "dest")} aria-expanded={sheet === "dest"} />
        <IconButton icon="editStops" label="Add or remove stops" badge={stops.length || null} onClick={() => setSheet(sheet === "stops" ? null : "stops")} aria-expanded={sheet === "stops"} />
      </>}>
        <LegCarousel stops={stops} destination={route.destination} target={route.target ?? null} pendingKey={legs.pending} onSelect={(k) => void legs.select(k)} />
        {legs.error ? <ErrorNotice error={legs.error} title="Could not route there — the driver stays on the previous leg" /> : null}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </PassengerGuidance>
    </MapShell>
  );
}

export default function Page() {
  return <RequireAuth><MapsProvider><Passenger /></MapsProvider></RequireAuth>;
}
