"use client";
// C04 SOS sheet: composer (big SOS + History), History, and the action view for one active incident.
// Opening or closing any of this sends nothing. Sending still needs the explicit 5-second confirmation (SosDialogs),
// and only the sender or host ends an incident. Seen / I Will Help never resolve it.
import { useEffect, useMemo, useState } from "react";
import { SOS_CATEGORIES } from "@shared/constants";
import { formatAge } from "@shared/guidance";
import { sosNavTarget } from "@shared/rules";
import type { SosCategory, SosIncident, SosResponse } from "@shared/types";
import { Sheet } from "@/components/MapShell";
import { Button, Dialog, ErrorNotice, Notice, Pill, useCommand } from "@/components/ui";
import { routesCmd, sosCmd } from "@/lib/repositories/commands";
import type { Position } from "@/features/locations/useLocation";
import type { PersonalNav } from "@/features/navigation/RoutePanel";
import { PUSH_TEXT, usePush } from "@/features/notifications/usePush";
import type { RoomValues } from "@/features/rooms/useRoom";
import type { useSosSender } from "./useSosSender";

type Sender = ReturnType<typeof useSosSender>;
export type SosStep = { k: "compose" } | { k: "history" } | { k: "incident"; id: string };

const dismissKey = (roomId: string, uid: string) => `jt.sosDismissed.${roomId}.${uid}`;

/** Incidents newest first, plus the next OTHER member's active SOS this person has not yet acknowledged/closed here. */
export function useSosAlerts(roomId: string, uid: string, v: RoomValues) {
  // SOS-04: acknowledging is local to this person and device; the incident and marker remain for everyone.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setDismissed(new Set(JSON.parse(sessionStorage.getItem(dismissKey(roomId, uid)) ?? "[]") as string[])); } catch { /* ignore */ }
  }, [roomId, uid]);
  const dismiss = (id: string) => setDismissed((d) => {
    if (d.has(id)) return d;
    const n = new Set(d).add(id);
    try { sessionStorage.setItem(dismissKey(roomId, uid), JSON.stringify([...n])); } catch { /* ignore */ }
    return n;
  });
  const incidents = useMemo(() => Object.entries(v.sos).sort(([, a], [, b]) => b.createdAt - a.createdAt), [v.sos]);
  const active = incidents.filter(([, i]) => i.status === "active");
  const alertId = active.find(([id, i]) => i.senderUid !== uid && !dismissed.has(id))?.[0] ?? null;
  return { incidents, active, alertId, dismiss };
}

/** Confirmation window and optional details. Mounted for the whole room visit so closing a sheet never loses them. */
export function SosDialogs({ roomId, sender }: { roomId: string; sender: Sender }) {
  const s = sender.state;
  const [, tick] = useState(0);
  useEffect(() => { if (s.k !== "confirming") return; const i = window.setInterval(() => tick((n) => n + 1), 250); return () => window.clearInterval(i); }, [s.k]);
  const left = s.k === "confirming" ? Math.max(0, Math.ceil((s.deadline - Date.now()) / 1000)) : 0;
  return (
    <>
      <Dialog open={s.k === "confirming"} onClose={sender.cancel} title={`Confirm SOS? (expires in ${left} s)`} tone="danger">
        <p>Your convoy will be alerted with your name and location. If you do nothing, nothing is sent.</p>
        <div className="grid gap-2">
          <Button variant="danger" size="driver" onClick={sender.confirm}>Send SOS to convoy</Button>
          <Button variant="outline" size="lg" onClick={sender.cancel}>Cancel</Button>
        </div>
      </Dialog>
      {s.k === "active" ? <DetailsDialog roomId={roomId} incidentId={s.id} open={s.askDetails} onClose={sender.closeDetails} /> : null}
    </>
  );
}

function DetailsDialog({ roomId, incidentId, open, onClose, initial = null }: { roomId: string; incidentId: string; open: boolean; onClose: () => void; initial?: SosCategory | null }) {
  const [cat, setCat] = useState<SosCategory | null>(initial);
  const cmd = useCommand();
  return (
    <Dialog open={open} onClose={onClose} title="SOS sent. Add emergency details?" tone="danger">
      <p className="text-sm">Optional. Saving details does not send another alert.</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">Emergency type</legend>
        {(Object.keys(SOS_CATEGORIES) as SosCategory[]).map((k) => (
          <label key={k} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-small border-2 px-3 ${cat === k ? "border-danger bg-pale-danger" : "border-outline"}`}>
            <input type="radio" name="sos-cat" checked={cat === k} onChange={() => setCat(k)} className="size-5 accent-[#B9363E]" />
            {SOS_CATEGORIES[k]}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" size="lg" busy={cmd.busy} disabled={!cat} onClick={async () => { const r = await cmd.run(() => sosCmd.updateDetails(roomId, incidentId, cat)); if (r) onClose(); }}>Save</Button>
        <Button variant="outline" size="lg" onClick={onClose}>Skip</Button>
      </div>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </Dialog>
  );
}

interface SheetProps {
  step: SosStep; back?: boolean; setStep: (s: SosStep, back?: boolean) => void; onClose: () => void;
  roomId: string; uid: string; isHost: boolean; v: RoomValues; serverNow: number; myPosition: Position | null; sender: Sender;
  alerts: ReturnType<typeof useSosAlerts>;
  /** Seen: resume following the convoy route. */
  onSeen: () => void;
  setPersonal: (p: PersonalNav | null) => void;
}

export function SosSheet(p: SheetProps) {
  const { step, back, setStep, onClose } = p;
  if (step.k === "incident") {
    const inc = p.v.sos[step.id];
    return (
      <Sheet title={inc ? `${inc.senderUid === p.uid ? "Your SOS" : `${inc.senderName} needs help`}` : "SOS"} tone="danger" step={`i-${step.id}`} back={back} onClose={onClose}
        onBack={() => setStep({ k: "compose" }, true)}>
        {inc ? <IncidentActions id={step.id} inc={inc} {...p} /> : <Notice tone="info" title="That SOS no longer exists">It may have been removed when the room ended.</Notice>}
      </Sheet>
    );
  }
  if (step.k === "history") {
    return (
      <Sheet title="SOS history" tone="danger" step="history" back={back} onClose={onClose} onBack={() => setStep({ k: "compose" }, true)}>
        {p.alerts.incidents.length ? (
          <ul className="flex flex-col gap-2">
            {p.alerts.incidents.map(([id, inc]) => <IncidentRow key={id} id={id} inc={inc} responses={p.v.sosResponses[id] ?? {}} {...p} />)}
          </ul>
        ) : <p className="text-sm text-secondary">No SOS in this room yet.</p>}
      </Sheet>
    );
  }
  return <Composer {...p} />;
}

function Composer({ sender, alerts, setStep, back, onClose, uid }: SheetProps) {
  const s = sender.state;
  const push = usePush(uid);
  return (
    <Sheet title="Emergency SOS" tone="danger" step="compose" back={back} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-secondary">Alerts your convoy. It does not call emergency services.</p>
        <Button variant="danger" size="driver" className="w-full" onClick={sender.open} disabled={s.k === "sending"}>SOS</Button>
        <Button variant="outline" onClick={() => setStep({ k: "history" })}>History{alerts.active.length ? ` · ${alerts.active.length} active` : ""}</Button>
        {alerts.active.filter(([, i]) => i.senderUid !== uid).map(([id, i]) => (
          <Button key={id} variant="dangerOutline" onClick={() => setStep({ k: "incident", id })}>{i.senderName} needs help — open</Button>
        ))}
        {s.k === "idle" && s.message ? <Notice tone="info" title={s.message} role="status" /> : null}
        {s.k === "sending" ? <Notice tone="wait" title="Sending SOS…">Not confirmed yet.</Notice> : null}
        {s.k === "unknown" ? (
          <div className="flex flex-col gap-2">
            <Notice tone="wait" title="SOS status unknown — checking">The connection dropped before the server answered. It may already have been sent. Checking uses the same SOS, so no duplicate alert is created.</Notice>
            <Button variant="danger" size="lg" onClick={() => void sender.reconcile()}>Check and retry</Button>
          </div>
        ) : null}
        {s.k === "notSent" ? (
          <div className="flex flex-col gap-2">
            <ErrorNotice error={s.error} title="SOS not sent" />
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" size="lg" onClick={() => void sender.reconcile()}>Retry send</Button>
              <Button variant="outline" size="lg" onClick={sender.discard}>Discard</Button>
            </div>
          </div>
        ) : null}
        <div className="rounded-small bg-canvas p-3">
          <p className="text-sm">{PUSH_TEXT[push.status]}</p>
          {push.status === "default" || push.status === "error" ? <Button className="mt-2" variant="outline" onClick={() => void push.enable()}>Enable SOS notifications</Button> : null}
          {push.error ? <div className="mt-2"><ErrorNotice error={push.error} /></div> : null}
        </div>
      </div>
    </Sheet>
  );
}

function responseText(responses: Record<string, SosResponse>) {
  const r = Object.values(responses);
  return r.length ? r.map((x) => `${x.displayName}: ${[x.seenAt && "Seen", x.helpingAt && "Helping", x.navigatingAt && "Navigating"].filter(Boolean).join(", ")}`).join(" · ") : "Responders: none yet";
}

/** History row: own incidents keep their sender controls; others' active incidents open their action view. */
function IncidentRow({ id, inc, responses, roomId, uid, isHost, serverNow, setStep }: SheetProps & { id: string; inc: SosIncident; responses: Record<string, SosResponse> }) {
  const cmd = useCommand();
  const [details, setDetails] = useState(false);
  const [confirmHost, setConfirmHost] = useState(false);
  const isSender = inc.senderUid === uid;
  const activeNow = inc.status === "active";
  return (
    <li id={`sos-${id}`} className={`rounded-small border-2 p-3 ${activeNow ? "border-danger bg-pale-danger" : "border-outline"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">{isSender ? "Your SOS" : `${inc.senderName}`}{inc.category ? ` · ${SOS_CATEGORIES[inc.category]}` : ""}</p>
        <Pill tone={activeNow ? "red" : "neutral"} symbol={activeNow ? "!" : "✓"}>{activeNow ? "Active" : `${inc.status === "resolved" ? "Resolved" : "Cancelled"} by ${inc.endedByRole ?? "sender"}`}</Pill>
      </div>
      <p className="text-sm text-secondary">Sent {formatAge(serverNow - inc.createdAt)}{inc.activationLocation ? "" : " · location unavailable at activation"}</p>
      <p className="mt-1 text-sm">{responseText(responses)}</p>
      {activeNow && isSender ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Button busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.end(roomId, id, "resolved"))}>Problem Resolved</Button>
          <Button variant="dangerOutline" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.end(roomId, id, "cancelled"))}>Cancel SOS</Button>
          <Button variant="outline" onClick={() => setDetails(true)}>{inc.category ? "Edit details" : "Add details"}</Button>
        </div>
      ) : null}
      {activeNow && !isSender ? <Button className="mt-2" variant="dangerOutline" onClick={() => setStep({ k: "incident", id })}>Open</Button> : null}
      {activeNow && isHost && !isSender ? <Button className="ml-2 mt-2" variant="ghost" onClick={() => setConfirmHost(true)}>End SOS (host)</Button> : null}
      {cmd.error ? <div className="mt-2"><ErrorNotice error={cmd.error} /></div> : null}
      <HostEndDialog open={confirmHost} onClose={() => setConfirmHost(false)} roomId={roomId} id={id} name={inc.senderName} />
      {isSender ? <DetailsDialog roomId={roomId} incidentId={id} open={details} onClose={() => setDetails(false)} initial={inc.category} /> : null}
    </li>
  );
}

function HostEndDialog({ open, onClose, roomId, id, name }: { open: boolean; onClose: () => void; roomId: string; id: string; name: string }) {
  const cmd = useCommand();
  return (
    <Dialog open={open} onClose={onClose} title={`End ${name}'s SOS?`} tone="danger">
      <p>Only do this if {name} cannot use their phone and the situation is handled.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" size="lg" busy={cmd.busy} onClick={async () => { const ok = await cmd.run(() => sosCmd.end(roomId, id, "resolved", true)); if (ok) onClose(); }}>Confirm: end as resolved</Button>
        <Button variant="outline" size="lg" onClick={onClose}>Back</Button>
      </div>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </Dialog>
  );
}

/**
 * Action view for one incident (reference 14): Seen (SOS always active) and I Will Help. No History, no separate
 * Navigate step: helping records the response and starts the personal route; the sheet closes only after that works.
 */
function IncidentActions({ id, inc, roomId, uid, isHost, v, serverNow, myPosition, onSeen, onClose, setPersonal, alerts }: SheetProps & { id: string; inc: SosIncident }) {
  const cmd = useCommand();
  const [confirmHost, setConfirmHost] = useState(false);
  const isSender = inc.senderUid === uid;
  const mine = v.sosResponses[id]?.[uid];
  const activeNow = inc.status === "active";

  async function help() {
    const target = sosNavTarget(v.locations[inc.senderUid], inc.activationLocation, serverNow);
    if (target.kind === "none") {
      await cmd.run(() => sosCmd.respond(roomId, id, "helping"));
      cmd.setError({ code: "SOS_NO_POSITION", message: `Helping recorded, but there is no usable position for ${inc.senderName}.`, action: "Navigation is not possible. Contact them another way.", saved: "partial" });
      return;
    }
    if (!myPosition) {
      await cmd.run(() => sosCmd.respond(roomId, id, "helping"));
      cmd.setError({ code: "GEO_NEEDED", message: "Helping recorded. Your own position is needed to plan a route.", action: "Turn on location sharing, then tap I Will Help again.", saved: "partial" });
      return;
    }
    const travelMode = v.route?.travelMode ?? "DRIVE";
    const ok = await cmd.run(async () => {
      await sosCmd.respond(roomId, id, "helping");
      const g = await routesCmd.personal({ lat: myPosition.lat, lng: myPosition.lng }, target.point, [], travelMode);
      await sosCmd.respond(roomId, id, "navigating").catch(() => undefined); // status only; the route already works
      const what = target.kind === "live" ? `live position (${formatAge(target.ageMs)})` : `activation point (${formatAge(target.ageMs)}; live position unavailable)`;
      setPersonal({ purpose: "toSos", label: `To ${inc.senderName}'s ${what}`, geometry: g, dest: target.point, stops: [], travelMode });
      return true;
    });
    if (ok) { alerts.dismiss(id); onClose(); }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-secondary">{inc.category ? `${SOS_CATEGORIES[inc.category]} · ` : ""}Sent {formatAge(serverNow - inc.createdAt)}{activeNow ? "" : ` · ${inc.status}`}</p>
      <p className="text-sm">{responseText(v.sosResponses[id] ?? {})}</p>
      {activeNow && !isSender ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="lg" busy={cmd.busy} onClick={async () => {
            const ok = await cmd.run(() => sosCmd.respond(roomId, id, "seen").then(() => true));
            if (ok) { alerts.dismiss(id); onSeen(); onClose(); }
          }}>{mine?.seenAt ? "Seen ✓" : "Seen"}</Button>
          <Button variant="danger" size="lg" busy={cmd.busy} onClick={() => void help()}>I Will Help</Button>
        </div>
      ) : null}
      {activeNow ? <p className="text-center text-sm font-semibold text-danger">Seen (SOS always active)</p> : null}
      {activeNow && isHost && !isSender ? <Button variant="ghost" onClick={() => setConfirmHost(true)}>End SOS (host)</Button> : null}
      {cmd.error ? <ErrorNotice error={cmd.error} onRetry={activeNow && !isSender ? () => void help() : undefined} /> : null}
      <HostEndDialog open={confirmHost} onClose={() => setConfirmHost(false)} roomId={roomId} id={id} name={inc.senderName} />
    </div>
  );
}
