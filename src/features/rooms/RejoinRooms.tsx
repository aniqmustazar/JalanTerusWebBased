"use client";
// R01: the user's verified rooms, from their own backend-written summaries (userRooms/{uid}) — one subscription,
// no per-row room reads. Hosts can delete permanently; the backend re-checks host ownership.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatExpiry, isExpired } from "@shared/expiry";
import type { UserRoomEntry } from "@shared/types";
import { Button, Dialog, EmptyState, ErrorNotice, Pill, Spinner, useCommand } from "@/components/ui";
import { useNow, useRtdbValue, useServerTimeOffset } from "@/hooks/useRtdb";
import { roomsCmd } from "@/lib/repositories/commands";

export function expiryText(e: { expiryDate?: string; expiresAt?: number }) {
  return e.expiryDate ? `Room expires ${formatExpiry(e.expiryDate)}` : "Expiry not set (existing room)";
}

export function RejoinRooms({ uid }: { uid: string }) {
  const rooms = useRtdbValue<Record<string, UserRoomEntry>>(`userRooms/${uid}`);
  const now = useNow(30_000) + useServerTimeOffset();
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const del = useCommand();
  const rejoin = useCommand();
  const [busyId, setBusyId] = useState<string | null>(null);
  const router = useRouter();

  async function go(id: string) {
    setBusyId(id);
    const ok = await rejoin.run(() => roomsCmd.rejoin(id));
    setBusyId(null);
    if (ok) router.push(`/room/${id}`);
  }

  const list = rooms.status === "ready" && rooms.value ? Object.entries(rooms.value).sort(([, a], [, b]) => b.verifiedAt - a.verifiedAt) : [];
  return (
    <section aria-labelledby="rejoin-h" className="flex flex-col gap-3">
      <h2 id="rejoin-h" className="text-heading font-bold">Rejoin Room</h2>
      <p className="-mt-2 text-sm text-secondary">Rooms you were verified in. Rejoining needs no distance check or approval while the room is still valid.</p>
      {rooms.status === "loading" ? <Spinner label="Loading your rooms…" /> : null}
      {rooms.status === "error" ? <ErrorNotice error={rooms.error} /> : null}
      {rooms.status === "ready" && !list.length ? <EmptyState title="No rooms yet">Create a room or join one near its host.</EmptyState> : null}
      {list.length ? (
        <ul className="flex flex-col divide-y divide-outline overflow-hidden rounded-card border border-outline bg-surface">
          {list.map(([id, r]) => {
            const expired = isExpired(r, now);
            return (
              <li key={id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold"><span className="truncate">{r.name}</span>{r.isHost ? <Pill symbol="✓">Host</Pill> : null}</p>
                  <p className={`text-sm ${expired ? "text-danger" : "text-secondary"}`}>{expired ? "Expired — it is being deleted" : expiryText(r)}</p>
                </div>
                {!expired ? <Button busy={busyId === id} disabled={!!busyId} onClick={() => void go(id)} aria-label={`Rejoin ${r.name}`}>Rejoin</Button> : null}
                {r.isHost ? <Button variant="dangerOutline" onClick={() => { del.setError(null); setConfirm({ id, name: r.name }); }} aria-label={`Delete ${r.name}`}>Delete</Button> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {rejoin.error ? <ErrorNotice error={rejoin.error} title="Could not rejoin" /> : null}
      <Dialog open={!!confirm} onClose={() => !del.busy && setConfirm(null)} title={`Delete “${confirm?.name ?? ""}”?`} tone="danger">
        <p>This permanently deletes the room for everyone: members, route, votes, SOS history and voice clips. It cannot be undone.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" size="lg" busy={del.busy} onClick={async () => {
            const ok = await del.run(() => roomsCmd.delete(confirm!.id));
            if (ok) setConfirm(null);
          }}>Delete permanently</Button>
          <Button variant="outline" size="lg" disabled={del.busy} onClick={() => setConfirm(null)}>Keep room</Button>
        </div>
        {del.error ? <ErrorNotice error={del.error} title="The room was not confirmed deleted" onRetry={() => void del.run(() => roomsCmd.delete(confirm!.id)).then((ok) => { if (ok) setConfirm(null); })} /> : null}
      </Dialog>
    </section>
  );
}
