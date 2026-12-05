"use client";
import { LOCATION_STALE_MS } from "@shared/constants";
import { formatAge } from "@shared/guidance";
import { hostFixAgeMs } from "@shared/rules";
import { Card, EmptyState, Pill } from "@/components/ui";
import type { RoomValues } from "./useRoom";

/** LOC-03 as text: every marker's information is also available here (map is not the only channel). */
export function MembersPanel({ v, now, myUid }: { v: RoomValues; now: number; myUid: string }) {
  const entries = Object.entries(v.participants).filter(([, p]) => p.status === "active");
  return (
    <Card aria-labelledby="members-h">
      <h2 id="members-h" className="mb-2 text-heading font-bold">Members ({entries.length})</h2>
      {entries.length === 0 ? <EmptyState title="No active members" /> : (
        <ul className="flex flex-col divide-y divide-outline">
          {entries.map(([uid, p]) => {
            const loc = v.locations[uid];
            const age = loc ? hostFixAgeMs(loc, now) : null;
            const online = v.presence[uid]?.state === "connected";
            return (
              <li key={uid} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-semibold">{p.displayName}{uid === myUid ? " (you)" : ""}</span>
                <span className="flex flex-wrap gap-1">
                  {p.role === "host" ? <Pill symbol="✓">Host</Pill> : null}
                  {online ? <Pill tone="teal" symbol="●">Online</Pill> : <Pill tone="neutral" symbol="○">Offline{v.presence[uid] ? ` · ${formatAge(now - v.presence[uid].lastChanged)}` : ""}</Pill>}
                  {age === null ? <Pill tone="neutral" symbol="–">No location</Pill>
                    : age > LOCATION_STALE_MS ? <Pill tone="amber" symbol="!">Location {formatAge(age)}</Pill>
                    : <Pill tone="teal" symbol="◎">Live · {formatAge(age)}</Pill>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
