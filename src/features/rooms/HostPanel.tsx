"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { EntryMode, JoinRequest } from "@shared/types";
import { Button, Card, Dialog, EmptyState, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { useRtdbValue, valueOf } from "@/hooks/useRtdb";
import { appOrigin } from "@/lib/config/env";
import { roomsCmd, walkieCmd } from "@/lib/repositories/commands";
import { ENTRY_HELP, ENTRY_OPTIONS } from "./entry";
import type { RoomValues } from "./useRoom";

/** Host-only controls. The backend re-checks host authority for every action (UI hiding is not security). */
export function HostPanel({ roomId, v }: { roomId: string; v: RoomValues }) {
  const router = useRouter();
  const requests = valueOf(useRtdbValue<Record<string, JoinRequest>>(`rooms/${roomId}/joinRequests`)) ?? {};
  const pending = Object.entries(requests).filter(([, r]) => r.status === "pending");
  const cmd = useCommand();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const meta = v.meta!;

  return (
    <Card aria-labelledby="host-h">
      <h2 id="host-h" className="mb-3 text-heading font-bold">Host controls</h2>
      <div className="flex flex-col gap-4">
        <section aria-labelledby="req-h" className="flex flex-col gap-2">
          <h3 id="req-h" className="font-bold">Join requests ({pending.length})</h3>
          {pending.length === 0 ? <EmptyState title="No pending requests" /> : (
            <>
              <ul className="flex flex-col gap-2">
                {pending.map(([uid, r]) => (
                  <li key={uid} className="flex flex-wrap items-center justify-between gap-2 rounded-small border border-outline p-2">
                    <span><strong>{r.displayName}</strong> <span className="text-sm text-secondary">· {r.distanceM} m away · via {r.via}</span></span>
                    <span className="flex gap-2">
                      <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => roomsCmd.approve(roomId, uid))}>Approve</Button>
                      <Button size="lg" variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => roomsCmd.decline(roomId, uid))}>Decline</Button>
                    </span>
                  </li>
                ))}
              </ul>
              <Button size="lg" variant="secondary" busy={cmd.busy} onClick={() => cmd.run(() => roomsCmd.acceptAll(roomId))}>Accept All ({pending.length})</Button>
            </>
          )}
        </section>

        <Segmented<EntryMode> legend="Who can join?" value={meta.entryMode} options={ENTRY_OPTIONS}
          onChange={(m) => void cmd.run(() => roomsCmd.updateSettings(roomId, { entryMode: m }))} />
        <p className="text-sm text-secondary">{ENTRY_HELP[meta.entryMode]}</p>

        <section aria-labelledby="voice-h" className="flex flex-col gap-2">
          <h3 id="voice-h" className="font-bold">Walkie Talkie moderation</h3>
          <p className="text-sm text-secondary">You can never open anyone&apos;s microphone. These settings only control who may send clips.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="lg" variant={v.voice?.enabled ? "outline" : "primary"} busy={cmd.busy}
              onClick={() => cmd.run(() => walkieCmd.setVoice(roomId, { enabled: !v.voice?.enabled }))}>
              {v.voice?.enabled ? "Turn Walkie Talkie off" : "Turn Walkie Talkie on"}
            </Button>
            <Button size="lg" variant={v.voice?.muteAll ? "primary" : "outline"} busy={cmd.busy} disabled={!v.voice?.enabled}
              onClick={() => cmd.run(() => walkieCmd.setVoice(roomId, { muteAll: !v.voice?.muteAll }))}>
              {v.voice?.muteAll ? "Turn off Mute All" : "Mute All members"}
            </Button>
          </div>
          {v.voice?.muteAll && v.voice.exceptions && Object.keys(v.voice.exceptions).length ? (
            <Notice tone="wait" title="Voting exception active">Members may send clips while a vote is running; Mute All returns automatically afterwards.</Notice>
          ) : null}
        </section>

        <Button variant="dangerOutline" size="lg" onClick={() => setConfirmEnd(true)}>End room for everyone</Button>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
      <Dialog open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End this room?" tone="danger">
        <p>This deletes the room&apos;s locations, route, votes, SOS incidents, verifications and voice clips for everyone. It cannot be undone.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" size="lg" busy={cmd.busy} onClick={async () => { const r = await cmd.run(() => roomsCmd.end(roomId)); setConfirmEnd(false); if (r) router.push("/"); }}>End room</Button>
          <Button variant="outline" size="lg" onClick={() => setConfirmEnd(false)}>Keep room</Button>
        </div>
      </Dialog>
    </Card>
  );
}

/** Any active member may share the invite (U-01 default). The token lives only in the URL fragment. */
export function InviteCard({ roomId, code }: { roomId: string; code: string }) {
  const cmd = useCommand();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <Card aria-labelledby="inv-h">
      <h2 id="inv-h" className="text-heading font-bold">Invite</h2>
      <p className="mt-1">Room code: <strong className="text-title tracking-widest">{code}</strong></p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="outline" busy={cmd.busy} onClick={async () => {
          const r = await cmd.run(() => roomsCmd.getInvite(roomId));
          if (!r) return;
          if (!r.inviteToken) { setLink(null); cmd.setError({ code: "LINKS_DISABLED", message: "Link access is disabled for this room.", action: "Share the room code instead.", saved: "nothing" }); return; }
          const url = `${appOrigin()}/join/${r.code}#invite=${r.inviteToken}`;
          setLink(url);
          try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
        }}>Copy invite link</Button>
      </div>
      {link ? <p className="mt-2 break-all text-sm" aria-live="polite">{copied ? "Copied: " : "Copy this link: "}{link}</p> : null}
      <p className="mt-2 text-sm text-secondary">New people still need to be within 100 m of the host.</p>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </Card>
  );
}
