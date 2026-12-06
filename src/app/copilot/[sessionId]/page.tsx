"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { formatDistance, formatDuration } from "@shared/guidance";
import { targetStop, withIds } from "@shared/journey";
import { AppShell } from "@/components/AppShell";
import { ImmersiveHeader, MapOverlay, MapShell } from "@/components/MapShell";
import { IconButton } from "@/components/icons/AppIcon";
import { Button, ErrorNotice, Notice, Spinner, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { useCopilotSession } from "@/features/copilot/CopilotShared";
import { CopilotDestinationSheet, CopilotStopsSheet, routeMarkers } from "@/features/copilot/CopilotSheets";
import { LegCarousel, LegLabel, useLegSelection } from "@/features/navigation/LegCarousel";
import { MapsProvider, MapView } from "@/features/navigation/MapView";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { valueOf } from "@/hooks/useRtdb";
import { copilotCmd } from "@/lib/repositories/commands";

/**
 * Passenger view (P01): same map shell as the driver. The passenger edits destination/stops and picks the driver's next
 * leg directly; the passenger's own GPS is never used (only the driver's progress completes stops).
 */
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
          {s.route.status !== "loading" ? <PlaceSearch label="Destination" onSelect={(p) => void cmd.run(() => copilotCmd.edit(sessionId, { type: "setDestination", placeId: p.placeId }, 0))} /> : null}
          {cmd.busy ? <Notice tone="wait" title="Setting the destination…" /> : null}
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
      <MapView markers={routeMarkers(route)} personalPolyline={route.polyline} immersive>
        <MapOverlay
          top={cmd.error ? <ErrorNotice error={cmd.error} /> : undefined}
          topLeft={<>
            <IconButton icon="changeDestination" label="Change destination" onClick={() => setSheet(sheet === "dest" ? null : "dest")} aria-expanded={sheet === "dest"} />
            <IconButton icon="editStops" label="Add or remove stops" badge={stops.length || null} onClick={() => setSheet(sheet === "stops" ? null : "stops")} aria-expanded={sheet === "stops"} />
          </>}
          bottom={
            <section aria-label="Driver's next leg" className="rounded-card border border-outline bg-surface px-3 py-2 shadow-[var(--shadow-float)]">
              <p className="text-title font-bold text-primary">{formatDuration(route.etaSec)} <span className="text-base font-normal text-secondary">· {formatDistance(route.distanceM)} · planned from the driver</span></p>
              <LegCarousel stops={stops} destination={route.destination} target={route.target ?? null} pendingKey={legs.pending} onSelect={(k) => void legs.select(k)} />
              {legs.error ? <ErrorNotice error={legs.error} title="Could not route there — the driver stays on the previous leg" /> : null}
            </section>
          } />
      </MapView>
    </MapShell>
  );
}

export default function Page() {
  return <RequireAuth><MapsProvider><Passenger /></MapsProvider></RequireAuth>;
}
