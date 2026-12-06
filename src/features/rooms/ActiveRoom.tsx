"use client";
// I2-10 / I2-04: ONE app-wide owner of room location sharing. While you are an active member of a room, sharing stays
// requested even when you open another app tab (Home, Solo…): switching tabs is not Leave. It stops when membership
// ends (Leave, removal, room end/expiry/delete — the own participant entry stops being active) or on sign-out. Browsers
// still pause GPS for hidden pages; that is reported, never hidden. There is no user Stop-sharing control (owner rule).
import { onValue, ref } from "firebase/database";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Participant } from "@shared/types";
import { useAuth } from "@/features/auth/AuthProvider";
import { useRoomLocationSharing } from "@/features/locations/useLocation";
import { db } from "@/lib/firebase/client";

const KEY = "jt.activeRoom";
type Active = { roomId: string; name: string };
type Ctx = { room: Active | null; enter: (a: Active) => void; loc: ReturnType<typeof useRoomLocationSharing> };
const ActiveRoomContext = createContext<Ctx | null>(null);

export function ActiveRoomProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const uid = user?.uid;
  const [room, setRoom] = useState<Active | null>(null);
  useEffect(() => { try { const v = sessionStorage.getItem(KEY); if (v) setRoom(JSON.parse(v) as Active); } catch { /* start without */ } }, []);
  const enter = useCallback((a: Active) => {
    setRoom((cur) => (cur?.roomId === a.roomId && cur.name === a.name ? cur : a));
    try { sessionStorage.setItem(KEY, JSON.stringify(a)); } catch { /* tab-only memory */ }
  }, []);

  // Own participant entry is always readable; anything but "active" (left, removed, room deleted) ends sharing.
  // The answer is tagged with its room so a just-entered room is never judged by the previous (empty) answer.
  const [member, setMember] = useState<{ roomId: string; active: boolean } | null>(null);
  const rid = room?.roomId;
  useEffect(() => {
    if (!rid || !uid) return;
    return onValue(ref(db(), `rooms/${rid}/participants/${uid}`),
      (snap) => setMember({ roomId: rid, active: (snap.val() as Participant | null)?.status === "active" }),
      () => setMember({ roomId: rid, active: false }));
  }, [rid, uid]);
  const activeMember = !!rid && member?.roomId === rid && member.active;
  useEffect(() => {
    // member is reset too, so rejoining the same room later starts from a fresh answer.
    if (rid && member?.roomId === rid && !member.active) { setRoom(null); setMember(null); try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }
  }, [rid, member]);

  // The last room id is kept after clearing so the "stopped sharing" cleanup targets the right room.
  const lastRoomId = useRef("");
  if (room) lastRoomId.current = room.roomId;
  const loc = useRoomLocationSharing(lastRoomId.current, uid, !!room && activeMember);
  const value = useMemo(() => ({ room: activeMember ? room : null, enter, loc }), [activeMember, room, enter, loc]);
  return <ActiveRoomContext.Provider value={value}>{children}</ActiveRoomContext.Provider>;
}

export function useActiveRoom(): Ctx {
  const c = useContext(ActiveRoomContext);
  if (!c) throw new Error("useActiveRoom outside ActiveRoomProvider");
  return c;
}

/** Shown above the app navigation on every other page while you are still in a room. */
export function ActiveRoomChip() {
  const c = useContext(ActiveRoomContext);
  const path = usePathname() ?? "/";
  if (!c?.room || path.startsWith(`/room/${c.room.roomId}`)) return null;
  const { loc, room } = c;
  const state = loc.error ? "location blocked" : loc.paused ? "location paused" : "sharing location";
  return (
    <Link href={`/room/${room.roomId}`} role="status"
      className="press mx-auto mb-1.5 flex min-h-11 w-fit max-w-full items-center gap-2 rounded-full border border-primary/30 bg-pale-teal px-3 text-sm font-semibold text-primary shadow-[var(--shadow-float)]">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${loc.error ? "bg-danger" : "bg-primary"}`} />
      <span className="truncate">In {room.name} · {state} · room audio off here</span>
      <span className="shrink-0 underline">Return</span>
    </Link>
  );
}
