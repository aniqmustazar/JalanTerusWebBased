"use client";
import { useEffect, useMemo, useState } from "react";
import { SOS_CATEGORIES } from "@shared/constants";
import { formatAge } from "@shared/guidance";
import { sosNavTarget } from "@shared/rules";
import type { SosCategory, SosIncident, SosResponse } from "@shared/types";
import { Button, Card, Dialog, ErrorNotice, Notice, Pill, useCommand } from "@/components/ui";
import { routesCmd, sosCmd } from "@/lib/repositories/commands";
import type { Position } from "@/features/locations/useLocation";
import type { PersonalNav } from "@/features/navigation/RoutePanel";
import type { RoomValues } from "@/features/rooms/useRoom";
import { useSosSender } from "./useSosSender";

interface Props {
  roomId: string; uid: string; isHost: boolean; v: RoomValues; serverNow: number; myPosition: Position | null;
  focusIncidentId: string | null; setPersonal: (p: PersonalNav | null) => void;
}

const dismissKey = (roomId: string, uid: string) => `jt.sosDismissed.${roomId}.${uid}`;

export function SosPanel({ roomId, uid, isHost, v, serverNow, myPosition, focusIncidentId, setPersonal }: Props) {
  const sender = useSosSender(roomId, uid, myPosition);
  const s = sender.state;
  const left = s.k === "confirming" ? Math.max(0, Math.ceil((s.deadline - Date.now()) / 1000)) : 0;
  const [, tick] = useState(0);
  useEffect(() => { if (s.k !== "confirming") return; const i = window.setInterval(() => tick((n) => n + 1), 250); return () => window.clearInterval(i); }, [s.k]);

  // SOS-04: dismissal is local to this person and device; the incident and marker remain.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setDismissed(new Set(JSON.parse(sessionStorage.getItem(dismissKey(roomId, uid)) ?? "[]") as string[])); } catch { /* ignore */ }
  }, [roomId, uid]);
  const dismiss = (id: string) => setDismissed((d) => {
    const n = new Set(d).add(id);
    try { sessionStorage.setItem(dismissKey(roomId, uid), JSON.stringify([...n])); } catch { /* ignore */ }
    return n;
  });

  const incidents = useMemo(() => Object.entries(v.sos).sort(([, a], [, b]) => b.createdAt - a.createdAt), [v.sos]);
  const active = incidents.filter(([, i]) => i.status === "active");
  const alert = active.find(([id, i]) => i.senderUid !== uid && !dismissed.has(id));

  return (
    <>
      <Card aria-labelledby="sos-h" className="border-2 border-danger/40">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="sos-h" className="text-heading font-bold text-danger">Emergency SOS</h2>
          {active.length ? <Pill tone="red" symbol="!">{active.length} active SOS</Pill> : <Pill tone="neutral">No active SOS</Pill>}
        </div>
        <p className="text-sm text-secondary">Alerts your convoy. It does not call emergency services.</p>
        <Button variant="danger" size="driver" className="mt-3 w-full" onClick={sender.open} disabled={s.k === "sending"}>SOS</Button>
        {s.k === "idle" && s.message ? <div className="mt-3"><Notice tone="info" title={s.message} role="status" /></div> : null}
        {s.k === "sending" ? <div className="mt-3"><Notice tone="wait" title="Sending SOS…">Not confirmed yet.</Notice></div> : null}
        {s.k === "unknown" ? (
          <div className="mt-3 flex flex-col gap-2">
            <Notice tone="wait" title="SOS status unknown — checking">The connection dropped before the server answered. It may already have been sent. Checking uses the same SOS, so no duplicate alert is created.</Notice>
            <Button variant="danger" size="lg" onClick={() => void sender.reconcile()}>Check and retry</Button>
          </div>
        ) : null}
        {s.k === "notSent" ? (
          <div className="mt-3 flex flex-col gap-2">
            <ErrorNotice error={s.error} title="SOS not sent" />
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" size="lg" onClick={() => void sender.reconcile()}>Retry send</Button>
              <Button variant="outline" size="lg" onClick={sender.discard}>Discard</Button>
            </div>
          </div>
        ) : null}

        <ul className="mt-4 flex flex-col gap-3">
          {incidents.map(([id, inc]) => (
            <IncidentCard key={id} id={id} inc={inc} responses={v.sosResponses[id] ?? {}} roomId={roomId} uid={uid} isHost={isHost} v={v}
              serverNow={serverNow} myPosition={myPosition} focused={focusIncidentId === id} setPersonal={setPersonal}/>
          ))}
        </ul>
        {focusIncidentId && !v.sos[focusIncidentId] ? <Notice tone="info" title="That SOS no longer exists">It may have been removed when the room ended.</Notice> : null}
      </Card>

      <Dialog open={s.k === "confirming"} onClose={sender.cancel} title={`Confirm SOS? (expires in ${left} s)`} tone="danger">
        <p>Your convoy will be alerted with your name and location. If you do nothing, nothing is sent.</p>
        <div className="grid gap-2">
          <Button variant="danger" size="driver" onClick={sender.confirm}>Send SOS to convoy</Button>
          <Button variant="outline" size="lg" onClick={sender.cancel}>Cancel</Button>
        </div>
      </Dialog>

      {s.k === "active" ? <DetailsDialog roomId={roomId} incidentId={s.id} open={s.askDetails} onClose={sender.closeDetails} /> : null}

      {alert ? (
        <SosAlert id={alert[0]} inc={alert[1]} roomId={roomId} v={v} serverNow={serverNow} myPosition={myPosition}
          onDismiss={() => dismiss(alert[0])} setPersonal={setPersonal} />
      ) : null}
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

function useNavigateToSender(roomId: string, id: string, inc: SosIncident, v: RoomValues, serverNow: number, myPosition: Position | null, setPersonal: (p: PersonalNav | null) => void) {
  const cmd = useCommand();
  async function go() {
    const target = sosNavTarget(v.locations[inc.senderUid], inc.activationLocation, serverNow);
    if (target.kind === "none") {
      cmd.setError({ code: "SOS_NO_POSITION", message: `No usable position for ${inc.senderName}.`, action: "Navigation is not possible. Contact them another way.", saved: "nothing" });
      return;
    }
    if (!myPosition) {
      cmd.setError({ code: "GEO_NEEDED", message: "Your own position is needed to plan a route.", action: "Start location sharing, then retry.", saved: "nothing" });
      return;
    }
    await cmd.run(async () => {
      await sosCmd.respond(roomId, id, "navigating");
      const g = await routesCmd.personal({ lat: myPosition.lat, lng: myPosition.lng }, target.point, [], v.route?.travelMode ?? "DRIVE");
      const what = target.kind === "live" ? `live position (${formatAge(target.ageMs)})` : `activation point (${formatAge(target.ageMs)}; live position unavailable)`;
      setPersonal({ purpose: "toSos", label: `To ${inc.senderName}'s ${what}`, geometry: g, dest: target.point, stops: [], travelMode: v.route?.travelMode ?? "DRIVE" });
    });
  }
  return { go, cmd };
}

function IncidentCard({ id, inc, responses, roomId, uid, isHost, v, serverNow, myPosition, focused, setPersonal }: {
  id: string; inc: SosIncident; responses: Record<string, SosResponse>; roomId: string; uid: string; isHost: boolean; v: RoomValues;
  serverNow: number; myPosition: Position | null; focused: boolean; setPersonal: (p: PersonalNav | null) => void;
}) {
  // Opened from a notification: show this incident's current state, even if already resolved.
  useEffect(() => { if (focused) document.getElementById(`sos-${id}`)?.scrollIntoView({ block: "center" }); }, [focused, id]);
  const cmd = useCommand();
  const nav = useNavigateToSender(roomId, id, inc, v, serverNow, myPosition, setPersonal);
  const [confirmHost, setConfirmHost] = useState(false);
  const [details, setDetails] = useState(false);
  const isSender = inc.senderUid === uid;
  const activeNow = inc.status === "active";
  const statusText = activeNow ? "Active" : `${inc.status === "resolved" ? "Resolved" : "Cancelled"} — ended by ${inc.endedByRole ?? "sender"}`;
  const resp = Object.values(responses);

  return (
    <li id={`sos-${id}`} className={`rounded-small border-2 p-3 ${activeNow ? "border-danger bg-pale-danger" : "border-outline"} ${focused ? "ring-4 ring-danger/40" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-bold">{isSender ? "Your SOS" : `${inc.senderName} needs help`}{inc.category ? ` · ${SOS_CATEGORIES[inc.category]}` : ""}</p>
        <Pill tone={activeNow ? "red" : "neutral"} symbol={activeNow ? "!" : "✓"}>{statusText}</Pill>
      </div>
      <p className="text-sm text-secondary">Sent {formatAge(serverNow - inc.createdAt)}{inc.activationLocation ? ` · activation point recorded (${formatAge(serverNow - inc.activationLocation.capturedAt)})` : " · location unavailable at activation"}</p>
      <p className="mt-1 text-sm">{resp.length ? resp.map((r) => `${r.displayName}: ${[r.seenAt && "Seen", r.helpingAt && "Helping", r.navigatingAt && "Navigating"].filter(Boolean).join(", ")}`).join(" · ") : "Responders: none yet"}</p>

      {activeNow && !isSender ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Button variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.respond(roomId, id, "seen"))}>Seen</Button>
          <Button variant="danger" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.respond(roomId, id, "helping"))}>I Will Help</Button>
          <Button variant="dangerOutline" busy={nav.cmd.busy} onClick={nav.go}>Navigate to Member</Button>
        </div>
      ) : null}
      {activeNow && isSender ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.end(roomId, id, "resolved"))}>Problem Resolved</Button>
          <Button size="lg" variant="dangerOutline" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.end(roomId, id, "cancelled"))}>Cancel SOS</Button>
          <Button size="lg" variant="outline" onClick={() => setDetails(true)}>{inc.category ? "Edit details" : "Add details"}</Button>
        </div>
      ) : null}
      {activeNow && isHost && !isSender ? (
        <Button className="mt-2" variant="dangerOutline" size="lg" onClick={() => setConfirmHost(true)}>End SOS (host)</Button>
      ) : null}
      {cmd.error ? <div className="mt-2"><ErrorNotice error={cmd.error} /></div> : null}
      {nav.cmd.error ? <div className="mt-2"><ErrorNotice error={nav.cmd.error} /></div> : null}

      <Dialog open={confirmHost} onClose={() => setConfirmHost(false)} title={`End ${inc.senderName}'s SOS?`} tone="danger">
        <p>Only do this if {inc.senderName} cannot use their phone and the situation is handled.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="danger" size="lg" busy={cmd.busy} onClick={async () => { await cmd.run(() => sosCmd.end(roomId, id, "resolved", true)); setConfirmHost(false); }}>Confirm: end as resolved</Button>
          <Button variant="outline" size="lg" onClick={() => setConfirmHost(false)}>Back</Button>
        </div>
      </Dialog>
      {isSender ? <DetailsDialog roomId={roomId} incidentId={id} open={details} onClose={() => setDetails(false)} initial={inc.category} /> : null}
    </li>
  );
}

/** SOS-02: priority popup above ordinary notices. Dismiss hides it for this person only. */
function SosAlert({ id, inc, roomId, v, serverNow, myPosition, onDismiss, setPersonal }: {
  id: string; inc: SosIncident; roomId: string; v: RoomValues; serverNow: number; myPosition: Position | null; onDismiss: () => void; setPersonal: (p: PersonalNav | null) => void;
}) {
  const cmd = useCommand();
  const nav = useNavigateToSender(roomId, id, inc, v, serverNow, myPosition, setPersonal);
  return (
    <div role="alertdialog" aria-labelledby="sos-alert-h" aria-modal="false" className="fixed inset-x-2 top-2 z-50 mx-auto max-w-xl rounded-card border-4 border-danger bg-surface p-4 shadow-2xl">
      <p className="font-semibold text-danger"><span aria-hidden>! </span>ACTIVE SOS</p>
      <h2 id="sos-alert-h" className="text-title font-bold text-danger">{inc.senderName} needs help{inc.category ? ` · ${SOS_CATEGORIES[inc.category]}` : ""}</h2>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="outline" size="lg" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.respond(roomId, id, "seen"))}>Seen</Button>
        <Button variant="danger" size="lg" busy={cmd.busy} onClick={() => cmd.run(() => sosCmd.respond(roomId, id, "helping"))}>I Will Help</Button>
        <Button variant="dangerOutline" size="lg" busy={nav.cmd.busy} onClick={async () => { await nav.go(); }}>Navigate to Member</Button>
        <Button variant="ghost" size="lg" onClick={onDismiss}>Dismiss (SOS stays active)</Button>
      </div>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      {nav.cmd.error ? <ErrorNotice error={nav.cmd.error} /> : null}
    </div>
  );
}
