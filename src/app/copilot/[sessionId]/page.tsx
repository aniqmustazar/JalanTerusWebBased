"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Button, Card, ErrorNotice, Notice, Pill, Spinner, useCommand } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { useCopilotSession } from "@/features/copilot/CopilotShared";
import { RouteEditor } from "@/features/copilot/RouteEditor";
import { RouteSummary } from "@/features/navigation/GuidancePanel";
import { MapsProvider, MapView } from "@/features/navigation/MapView";
import { valueOf } from "@/hooks/useRtdb";
import { copilotCmd } from "@/lib/repositories/commands";

function Passenger() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { user } = useAuth();
  const s = useCopilotSession(sessionId);
  const meta = valueOf(s.meta);
  const route = valueOf(s.route);
  const cmd = useCommand();

  // Leaving, removal or session end revokes read access; any later connection needs a new QR scan (CP-05/06).
  if (s.meta.status === "loading") return <Spinner label="Loading session…" />;
  if (s.meta.status === "error" || !meta || meta.status === "ended" || meta.copilotUid !== user?.uid) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="info" title="Your Co-Pilot access has ended">The driver removed you, you left, or the session ended. Scan a new QR code to connect again.</Notice>
        <Link href="/copilot/join" className="inline-flex min-h-12 items-center font-semibold text-primary underline">Scan a new QR code</Link>
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_26rem]">
      <MapView markers={route ? [
        ...route.stops.map((x, i) => ({ id: `stop-${i}`, position: x, label: `${i + 1}. ${x.name}`, kind: "stop" as const })),
        { id: "d", position: route.destination, label: route.destination.name, kind: "destination" as const },
      ] : []} personalPolyline={route?.polyline} className="h-[38vh] md:h-[calc(100dvh-8rem)]" />
      <div className="flex flex-col gap-4">
        <Card><Pill symbol="✓">Co-pilot for {meta.driverName}</Pill></Card>
        {s.route.status === "invalid" ? <Notice tone="error" title="The current route could not be read">You can still set a new destination. Details: {s.route.problem}.</Notice>
          : s.route.status === "loading" ? <Notice tone="wait" title="Loading the route…" />
          : route ? <Card><RouteSummary route={route} label={`Current route · v${route.version}`} /></Card>
          : <Notice tone="info" title="No destination yet">You can set one below.</Notice>}
        {s.route.status !== "loading" ? <RouteEditor sessionId={sessionId} route={route} near={route?.destination} who="passenger" /> : null}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
        <Button variant="dangerOutline" size="lg" busy={cmd.busy} onClick={() => cmd.run(() => copilotCmd.leave(sessionId))}>Leave Co-Pilot session</Button>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <MapsProvider>
        <AppShell title="Co-Pilot" subtitle="Passenger view" wide><Passenger /></AppShell>
      </MapsProvider>
    </RequireAuth>
  );
}
