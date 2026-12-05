"use client";
import Link from "next/link";
import type { UserRoomEntry } from "@shared/types";
import { AppShell } from "@/components/AppShell";
import { Card, EmptyState, ErrorNotice, Spinner } from "@/components/ui";
import { useAuth } from "@/features/auth/AuthProvider";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { useRtdbValue } from "@/hooks/useRtdb";

function Home() {
  const { user, profile } = useAuth();
  const rooms = useRtdbValue<Record<string, UserRoomEntry>>(user ? `userRooms/${user.uid}` : null);
  return (
    <AppShell title={`Hi, ${profile?.displayName ?? "traveller"}`} subtitle="Where are we heading today?">
      <div className="flex flex-col gap-4">
        <section aria-labelledby="convoy-h" className="rounded-card bg-primary p-5 text-on-primary">
          <h2 id="convoy-h" className="text-title font-bold">Start a convoy</h2>
          <p className="mt-1">One shared route, live positions and fair votes for the whole group.</p>
          <Link href="/convoy" className="mt-4 inline-flex min-h-14 items-center rounded-button bg-mint px-5 font-semibold text-ink">Create or join a room</Link>
        </section>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card aria-labelledby="solo-h">
            <h2 id="solo-h" className="text-heading font-bold">Go solo</h2>
            <p className="text-sm text-secondary">Navigate to a destination with optional stops.</p>
            <Link href="/solo" className="mt-2 inline-flex min-h-12 items-center font-semibold text-primary underline">Open Solo</Link>
          </Card>
          <Card aria-labelledby="cp-h">
            <h2 id="cp-h" className="text-heading font-bold">Co-Pilot</h2>
            <p className="text-sm text-secondary">One passenger proposes; the driver approves.</p>
            <Link href="/copilot" className="mt-2 inline-flex min-h-12 items-center font-semibold text-primary underline">Open Co-Pilot</Link>
          </Card>
        </div>
        <Card aria-labelledby="rooms-h">
          <h2 id="rooms-h" className="mb-2 text-heading font-bold">Your rooms</h2>
          {rooms.status === "loading" ? <Spinner label="Loading your rooms…" /> : null}
          {rooms.status === "error" ? <ErrorNotice error={rooms.error} /> : null}
          {rooms.status === "ready" && !rooms.value ? <EmptyState title="No rooms yet">Create a room or join one near its host.</EmptyState> : null}
          {rooms.status === "ready" && rooms.value ? (
            <ul className="flex flex-col gap-2">
              {Object.entries(rooms.value).map(([id, r]) => (
                <li key={id}><Link href={`/room/${id}`} className="flex min-h-12 items-center justify-between rounded-small border border-outline px-3 font-semibold">{r.name}<span aria-hidden>›</span></Link></li>
              ))}
            </ul>
          ) : null}
        </Card>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><Home /></RequireAuth>;
}
