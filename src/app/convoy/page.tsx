"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { MAX_ACCURACY_M, MAX_JOIN_DISTANCE_M } from "@shared/constants";
import { normalizeRoomCode } from "@shared/rules";
import type { EntryMode } from "@shared/types";
import { addDays, formatExpiry, MAX_EXPIRY_DAYS, mytDateOf, validateExpiryDate } from "@shared/expiry";
import { ENTRY_HELP, ENTRY_OPTIONS } from "@/features/rooms/entry";
import { useAuth } from "@/features/auth/AuthProvider";
import { RejoinRooms } from "@/features/rooms/RejoinRooms";
import { useServerTimeOffset } from "@/hooks/useRtdb";
import { AppShell } from "@/components/AppShell";
import { ICONS } from "@/components/icons/iconRegistry";
import { Button, Card, EmptyState, ErrorNotice, Field, Notice, Segmented } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { useLocatedCommand, type LocatedPhase } from "@/features/locations/locatedCommand";
import { newRequestId } from "@/features/rooms/joinFlow";
import { roomsCmd } from "@/lib/repositories/commands";

/** Live, honest progress: real measured accuracy only (no invented percentages). */
function LocatingStatus({ phase, sending, onCancel }: { phase: LocatedPhase; sending: string; onCancel: () => void }) {
  if (phase.k === "idle") return null;
  if (phase.k === "sending") return <Notice tone="wait" title={sending} role="status" />;
  return (
    <Notice tone="wait" role="status" title="Getting your location…">
      <p>{phase.bestAccuracyM === null ? "Waiting for the first reading from your device." : `Best reading so far: ±${Math.round(phase.bestAccuracyM)} m (needs ±${MAX_ACCURACY_M} m or better).`} Nothing is sent until a qualifying reading arrives (up to 20 s).</p>
      <Button variant="outline" className="mt-2" onClick={onCancel}>Cancel</Button>
    </Notice>
  );
}

/** R02: Create Room offers only these two; "Link access disabled" stays in the host's in-room settings. */
const CREATE_ENTRY = ENTRY_OPTIONS.filter((o) => o.value !== "linkDisabled");

function Convoy() {
  const router = useRouter();
  const { user } = useAuth();
  const offset = useServerTimeOffset();
  const [expiry, setExpiry] = useState("");
  const [tab, setTab] = useState<"join" | "create">("join");
  const [name, setName] = useState("");
  const [entry, setEntry] = useState<EntryMode>("approvalRequired");
  const [code, setCode] = useState("");
  const [nearby, setNearby] = useState<Array<{ roomId: string; name: string; code: string; hostDisplayName: string }> | null>(null);
  const requestId = useRef(newRequestId()); // stable across retries => no duplicate rooms
  const create = useLocatedCommand();
  const join = useLocatedCommand();
  const find = useLocatedCommand();

  async function doCreate() {
    // requestId stays the same across retries, so a retry after an uncertain response returns the same room.
    if (!expiryOk) return;
    const r = await create.run((fix) => roomsCmd.create(name.trim(), entry, fix, requestId.current, expiry));
    if (r) router.push(`/room/${r.roomId}`);
  }

  async function onJoinCode(e: FormEvent) {
    e.preventDefault();
    const c = normalizeRoomCode(code);
    if (!c) { join.setError({ code: "INVALID_INPUT", message: "Room codes are 6 letters/numbers.", action: "Check the code.", saved: "nothing" }); return; }
    const r = await join.run((fix) => roomsCmd.requestJoin({ via: "code", code: c, fix }));
    if (r) router.push(`/room/${r.roomId}`);
  }

  // The earliest valid choice is tomorrow (Malaysia date): today's midnight has already passed.
  const today = mytDateOf(Date.now() + offset);
  const expiryOk = !!expiry && validateExpiryDate(expiry, Date.now() + offset).ok;

  return (
    <AppShell title="Convoy" subtitle="Ride together with a shared route">
      <div className="flex flex-col gap-4">
        <Segmented legend="What do you want to do?" value={tab} onChange={setTab} options={[{ value: "join", label: "Join a room" }, { value: "create", label: "Create a room" }]} />
        {tab === "create" ? (
          <Notice tone="info" title="Location needed">
            Creating a room records your position as the host&apos;s: one fresh reading accurate to ±{MAX_ACCURACY_M} m or better. Others then join near you.
          </Notice>
        ) : (
          <Notice tone="info" title="Location needed">
            A first-time join needs one fresh reading accurate to ±{MAX_ACCURACY_M} m or better, and you must be within {MAX_JOIN_DISTANCE_M} m of the host. Accuracy is how certain your reading is; the {MAX_JOIN_DISTANCE_M} m is your actual distance to the host. Already verified members rejoin without this check. Browsers cannot detect spoofed GPS, so this check protects honest users only.
          </Notice>
        )}

        {tab === "create" ? (
          <Card aria-label="Create room">
            <form onSubmit={(e) => { e.preventDefault(); void doCreate(); }} className="flex flex-col gap-4">
              <Field label="Room name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} required />
              <Segmented legend="Who can join?" value={entry} onChange={setEntry} options={CREATE_ENTRY} />
              <p className="-mt-2 text-sm text-secondary">{ENTRY_HELP[entry]}</p>
              <Field label="Room expiry date" type="date" required value={expiry} min={addDays(today, 1)} max={addDays(today, MAX_EXPIRY_DAYS - 1)}
                onChange={(e) => setExpiry(e.target.value)} error={expiry && !expiryOk ? "Choose a date from tomorrow up to one year ahead." : undefined}
                hint="The room is deleted at the START of this day — 12:00 AM Malaysia time. It also ends earlier after 24 hours without activity." />
              {expiryOk ? <p role="status" className="-mt-2 rounded-small bg-pale-teal px-3 py-2 font-semibold text-primary">Room expires {formatExpiry(expiry)}</p> : null}
              <Button type="submit" size="lg" disabled={!name.trim() || !expiryOk || create.busy} busy={create.busy}>Create room here</Button>
              <LocatingStatus phase={create.phase} sending="Creating the room…" onCancel={create.cancel} />
              {create.error && !create.busy ? <ErrorNotice error={create.error} onRetry={() => void doCreate()} /> : null}
            </form>
          </Card>
        ) : (
          <>
            <Card aria-label="Join with code">
              <form onSubmit={onJoinCode} className="flex flex-col gap-4">
                <Field label="Room code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoCapitalize="characters" autoComplete="off" maxLength={6} hint="6 characters from the host" />
                <Button type="submit" size="lg" busy={join.busy} disabled={join.busy}>Request to join</Button>
                <LocatingStatus phase={join.phase} sending="Sending your join request…" onCancel={join.cancel} />
                {join.error && !join.busy ? <ErrorNotice error={join.error} /> : null}
              </form>
            </Card>
            <Card aria-label="Nearby rooms">
              <div className="flex flex-col gap-3">
                <p className="font-semibold">Rooms near you (about 200 m)</p>
                <button type="button" disabled={find.busy} aria-busy={find.busy || undefined} onClick={async () => {
                  const r = await find.run((fix) => roomsCmd.findNearby(fix));
                  if (r) setNearby(r.rooms);
                }} className="press mx-auto flex w-fit flex-col items-center gap-2 rounded-card p-2 text-center font-semibold text-primary disabled:cursor-wait">
                  <span className="relative flex size-20 items-center justify-center rounded-full border-[3px] border-primary bg-surface">
                    {/* Radar pulse while searching; the global reduced-motion rule stops it. */}
                    {find.busy ? <>
                      <span aria-hidden className="absolute inset-0 animate-ping rounded-full border-[3px] border-primary/60" />
                      <span aria-hidden className="absolute -inset-3 animate-ping rounded-full border-2 border-primary/30 [animation-delay:500ms]" />
                    </> : null}
                    {/* The black supplied art is used as a mask so it takes the link green. */}
                    <span aria-hidden className="size-11 bg-primary" style={{ mask: `url(${ICONS.findNearby.src}) center / contain no-repeat`, WebkitMask: `url(${ICONS.findNearby.src}) center / contain no-repeat` }} />
                  </span>
                  Find Nearby Room
                </button>
                <LocatingStatus phase={find.phase} sending="Looking for rooms near you…" onCancel={find.cancel} />
                {find.error && !find.busy ? <ErrorNotice error={find.error} /> : null}
                {nearby && nearby.length === 0 ? <EmptyState title="No active rooms found nearby">Ask the host for the room code, or make sure their room page is open with location on.</EmptyState> : null}
                {nearby?.length ? (
                  <ul className="flex flex-col gap-2">
                    {nearby.map((r) => (
                      <li key={r.roomId} className="flex flex-wrap items-center justify-between gap-2 rounded-small border border-outline p-3">
                        <span><strong>{r.name}</strong><br /><span className="text-sm text-secondary">Host {r.hostDisplayName} · code {r.code}</span></span>
                        <Button busy={join.busy} onClick={async () => {
                          const res = await join.run((fix) => roomsCmd.requestJoin({ via: "discovery", roomId: r.roomId, fix }));
                          if (res) router.push(`/room/${res.roomId}`);
                        }}>Request to join</Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </Card>
            {user ? <RejoinRooms uid={user.uid} /> : null}
          </>
        )}
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><Convoy /></RequireAuth>;
}
