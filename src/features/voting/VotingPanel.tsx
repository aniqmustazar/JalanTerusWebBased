"use client";
// C05 voting sheet: propose -> active vote -> result, sliding horizontally between steps. Tap-only (no speech).
// Hosts can propose and vote like everyone, and can End Voting early on any open round. The server decides deadlines,
// tallies and route versions; this UI only shows them.
import { limitToLast, orderByChild, query, ref } from "firebase/database";
import { useState } from "react";
import { VOTE_DEFAULT_SEC, VOTE_DURATION_CHOICES } from "@shared/constants";
import { REASONS, isReason } from "@shared/errors";
import { describeChange, tallyVotes } from "@shared/rules";
import type { Place, Round, SharedRoute } from "@shared/types";
import { Sheet } from "@/components/MapShell";
import { Button, ErrorNotice, Notice, Segmented, useCommand } from "@/components/ui";
import { useRtdbValue } from "@/hooks/useRtdb";
import type { AppError } from "@/lib/errors/appError";
import { db } from "@/lib/firebase/client";
import { votingCmd, type ChangeInput } from "@/lib/repositories/commands";
import type { Position } from "@/features/locations/useLocation";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";

const latestRoundQuery = (p: string) => query(ref(db(), p), orderByChild("openedAt"), limitToLast(1));

/**
 * The newest round (one bounded subscription per room screen).
 * I2-05 cause: this used to subscribe before membership was confirmed. Rounds are readable only by ACTIVE members, so
 * an early (or post-rejoin) read was denied, RTDB cancelled the listener for good, and the error was shown as
 * "No vote yet" until a full reload. It now subscribes only while active (re-subscribing after a rejoin) and keeps
 * loading/error apart from "no round".
 */
export function useLatestRound(roomId: string, active: boolean) {
  const live = useRtdbValue<Record<string, Round>>(active ? `rooms/${roomId}/rounds` : null, latestRoundQuery);
  const entry = live.status === "ready" && live.value ? Object.entries(live.value)[0] : undefined;
  const value = entry ? { roundId: entry[0], round: entry[1] } : null;
  return { value, loading: live.status === "loading", error: live.status === "error" ? live.error : null };
}
type Latest = ReturnType<typeof useLatestRound>;

/** Still in play: voting, waiting for the host's tie decision, or applying an approved change. */
export const roundInPlay = (r: Round) => r.status === "open" || r.status === "awaitingHost" || (r.status === "approved" && r.applyStatus !== "applied" && r.applyStatus !== "applyFailed");

export type VoteStep = "propose" | "active" | "result";

export function VoteSheet({ step, setStep, back, roomId, uid, isHost, route, latest, activeRoundId, serverNow, position, onClose }: {
  step: VoteStep; setStep: (s: VoteStep, back?: boolean) => void; back?: boolean;
  roomId: string; uid: string; isHost: boolean; route: SharedRoute | null; latest: Latest;
  activeRoundId: string | null | undefined; serverNow: number; position: Position | null; onClose: () => void;
}) {
  const busy = !!activeRoundId;
  if (step === "propose") {
    return (
      <Sheet title="Propose a change" step="propose" back={back} onClose={onClose}>
        {!route ? <Notice tone="info" title="Voting starts after the host sets the first route" />
          : busy ? (
            <div className="flex flex-col gap-3">
              <Notice tone="wait" title="A vote is in progress">New proposals open after the current round finishes.</Notice>
              <Button variant="outline" onClick={() => setStep("active")}>See the current vote</Button>
            </div>
          ) : <ProposeForm roomId={roomId} route={route} position={position} onOpened={() => setStep("active")} />}
      </Sheet>
    );
  }
  const r = latest.value;
  // The room's active round wins over "latest": until that round arrives we are loading, never "no vote".
  const waitingForActive = !!activeRoundId && r?.roundId !== activeRoundId;
  return (
    <Sheet title={step === "result" ? "Vote result" : "Vote"} step={step} back={back} onClose={onClose}
      onBack={!r || !roundInPlay(r.round) ? () => setStep("propose", true) : undefined}>
      {latest.error ? <RoundReadError error={latest.error} />
        : latest.loading || waitingForActive ? <Notice tone="wait" title="Loading the vote…" />
        : !r ? <Notice tone="info" title="No vote yet">Propose a change to open one.</Notice> : step === "result" && r.round.status !== "open" && r.round.status !== "awaitingHost"
        ? <RoundResult roomId={roomId} roundId={r.roundId} round={r.round} isHost={isHost} route={route} />
        : <ActiveRound roomId={roomId} roundId={r.roundId} round={r.round} uid={uid} isHost={isHost} serverNow={serverNow} route={route} />}
    </Sheet>
  );
}

function RoundReadError({ error }: { error: AppError }) {
  return <ErrorNotice error={error} title="The vote could not be loaded — this is not 'no vote'. Reopen the room if it persists." />;
}

/** Accessible up/down number picker over the supported durations only (server enforces 15–120 s too). */
function DurationPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const i = VOTE_DURATION_CHOICES.indexOf(value as (typeof VOTE_DURATION_CHOICES)[number]);
  const step = (d: number) => { const j = Math.min(VOTE_DURATION_CHOICES.length - 1, Math.max(0, i + d)); onChange(VOTE_DURATION_CHOICES[j]); };
  return (
    <div className="flex items-center justify-between gap-3">
      <span id="dur-l" className="font-semibold">Duration</span>
      <div role="spinbutton" tabIndex={0} aria-labelledby="dur-l" aria-valuenow={value} aria-valuemin={VOTE_DURATION_CHOICES[0]}
        aria-valuemax={VOTE_DURATION_CHOICES[VOTE_DURATION_CHOICES.length - 1]} aria-valuetext={`${value} seconds`}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); step(1); } if (e.key === "ArrowDown") { e.preventDefault(); step(-1); } }}
        className="flex items-center gap-1 rounded-button bg-canvas p-1">
        <button type="button" tabIndex={-1} aria-hidden className="press size-11 rounded-full bg-surface text-xl font-bold text-primary shadow-sm disabled:opacity-40" disabled={i <= 0} onClick={() => step(-1)}>−</button>
        <span className="w-16 text-center text-title font-bold tabular-nums">{value}s</span>
        <button type="button" tabIndex={-1} aria-hidden className="press size-11 rounded-full bg-surface text-xl font-bold text-primary shadow-sm disabled:opacity-40" disabled={i >= VOTE_DURATION_CHOICES.length - 1} onClick={() => step(1)}>+</button>
      </div>
    </div>
  );
}

function ProposeForm({ roomId, route, position, onOpened }: { roomId: string; route: SharedRoute; position: Position | null; onOpened: () => void }) {
  const [type, setType] = useState<"setDestination" | "addStop" | "removeStop">("addStop");
  const [place, setPlace] = useState<Place | null>(null);
  const [stopIndex, setStopIndex] = useState(0);
  const [duration, setDuration] = useState<number>(VOTE_DEFAULT_SEC);
  const cmd = useCommand();

  async function submit() {
    let change: ChangeInput;
    if (type === "removeStop") change = { type, stopIndex };
    else if (place) change = type === "addStop" ? { type: "addStop", placeId: place.placeId } : { type: "setDestination", placeId: place.placeId };
    else return;
    const r = await cmd.run(() => votingCmd.start(roomId, change, duration));
    if (r) { setPlace(null); onOpened(); }
  }

  return (
    <div className="flex flex-col gap-3">
      <Segmented legend="Change" value={type} onChange={setType} options={[
        { value: "addStop", label: "Add stop" }, { value: "setDestination", label: "Destination" },
        ...(route.stops.length ? [{ value: "removeStop" as const, label: "Remove stop" }] : []),
      ]} />
      {type === "removeStop" ? (
        <Segmented legend="Stop to remove" value={String(stopIndex)} onChange={(v) => setStopIndex(Number(v))}
          options={route.stops.map((s, i) => ({ value: String(i), label: s.name }))} />
      ) : (
        <>
          <PlaceSearch label={type === "addStop" ? "Stop to add" : "New destination"} near={position} onSelect={setPlace} />
          {place ? <p>Selected: <strong>{place.name}</strong></p> : null}
        </>
      )}
      <DurationPicker value={duration} onChange={setDuration} />
      <Button size="lg" busy={cmd.busy} disabled={type !== "removeStop" && !place} onClick={() => void submit()}>Open vote ({duration} s)</Button>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </div>
  );
}

function Counts({ round }: { round: Round }) {
  const t = tallyVotes(round.eligibleVoters ?? {}, round.votes);
  const tally = round.tally ?? { accept: t.accept, reject: t.reject, eligible: t.eligible };
  return (
    <div aria-live="polite">
      <div className="grid grid-cols-2 gap-2">
        <p className="rounded-small bg-pale-teal p-3 text-center text-primary"><span className="block text-display font-bold">{tally.accept}</span><span className="font-semibold">✓ Accept</span></p>
        <p className="rounded-small bg-pale-danger p-3 text-center text-danger"><span className="block text-display font-bold">{tally.reject}</span><span className="font-semibold">✕ Reject</span></p>
      </div>
      <p className="mt-1.5 text-center text-sm font-normal text-secondary">{Math.max(0, tally.eligible - tally.accept - tally.reject)} not voted ({tally.eligible} eligible)</p>
    </div>
  );
}

function ActiveRound({ roomId, roundId, round, uid, isHost, serverNow, route }: {
  roomId: string; roundId: string; round: Round; uid: string; isHost: boolean; serverNow: number; route: SharedRoute | null;
}) {
  const cmd = useCommand();
  const myVote = round.votes?.[uid]?.choice;
  const eligible = !!round.eligibleVoters?.[uid];
  // Countdown from the STORED server deadline (never restarted by re-renders or remounts); the server decides validity.
  const left = Math.max(0, Math.ceil((round.expiresAt - serverNow) / 1000));
  const closing = round.status === "open" && left === 0;
  const hostLeft = Math.max(0, Math.ceil(((round.awaitingHostExpiresAt ?? 0) - serverNow) / 1000));
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-secondary">Proposed by {round.proposerName}{round.status === "open" ? <> · <strong className="tabular-nums text-ink">{closing ? "closing…" : `${left}s left`}</strong> of {round.durationSec}s</> : null}</p>
      <h3 className="text-title font-bold">{describeChange(round.change, route?.stops ?? [])}?</h3>
      <Counts round={round} />
      {closing ? <Notice tone="wait" title="Time is up — counting votes…">The server is closing this round.</Notice> : round.status === "open" ? (
        eligible ? (
          myVote ? <Notice tone="success" title={`Your vote: ${myVote === "accept" ? "Accept" : "Reject"}, recorded`}>Your first vote is final.</Notice> : (
            <div className="grid grid-cols-2 gap-2">
              <Button size="driver" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.cast(roomId, roundId, "accept"))}>Accept</Button>
              <Button size="driver" variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.cast(roomId, roundId, "reject"))}>Reject</Button>
            </div>
          )
        ) : <Notice tone="info" title="You joined after this vote opened">You can vote in the next round.</Notice>
      ) : null}
      {round.status === "open" && isHost && !closing ? (
        <Button size="lg" variant="secondary" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.end(roomId, roundId))}>End Voting</Button>
      ) : null}
      {round.status === "open" ? <p className="text-xs text-secondary">Closes as soon as everyone eligible has voted, or at the deadline. Most valid votes wins; a tie goes to the host. The server deadline decides — this countdown is a display.{isHost ? " Ending early counts the votes so far; it never forces approval." : ""}</p> : null}
      {round.status === "awaitingHost" && isHost ? (
        <div className="flex flex-col gap-2">
          <Notice tone="wait" title={`Tie — your decision (${hostLeft}s)`}>If you do not decide, the current route is kept.</Notice>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.resolve(roomId, roundId, "approve"))}>Approve change</Button>
            <Button size="lg" variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.resolve(roomId, roundId, "keep"))}>Keep current route</Button>
          </div>
        </div>
      ) : round.status === "awaitingHost" ? <Notice tone="wait" title={`Tie — waiting for the host (${hostLeft}s)`}>If the host does not decide within 2 minutes, the current route is kept.</Notice> : null}
      {round.status === "approved" ? <Notice tone="wait" title="Approved — applying the change…">The current route stays until the new one is published.</Notice> : null}
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </div>
  );
}

function RoundResult({ roomId, roundId, round, isHost, route }: { roomId: string; roundId: string; round: Round; isHost: boolean; route: SharedRoute | null }) {
  const cmd = useCommand();
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-heading font-bold">{describeChange(round.change, route?.stops ?? [])}</h3>
      <Counts round={round} />
      {round.closedBy === "allVoted" ? <p className="text-center text-sm text-secondary">Closed early: everyone eligible voted.</p> : null}
      <div aria-live="polite">
        {round.status === "approved" && round.applyStatus === "applied" && round.appliedRouteVersion
          ? <p className="text-center text-title font-bold text-primary">Now route version {round.appliedRouteVersion}</p>
          : round.status === "approved" && round.applyStatus === "applyFailed" ? (
            <div className="flex flex-col gap-2">
              <Notice tone="error" title="Approved, but the new route is not applied">
                The previous route stays active. Reason: {isReason(round.applyError) ? REASONS[round.applyError].message : "route calculation failed"}
                {round.applyObsolete ? " This approval is obsolete because the route changed." : " The server retries automatically."}
              </Notice>
              {isHost && !round.applyObsolete ? <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.retryApply(roomId, roundId))}>Retry applying (no new vote)</Button> : null}
            </div>
          )
          : round.status === "approved" ? <Notice tone="wait" title="Approved — applying the change…">The current route stays until the new one is published.</Notice>
          : round.status === "rejected" ? <p className="text-center font-semibold">Rejected — the current route stays.</p>
          : round.status === "awaitingHost" ? <p className="text-center font-semibold">Tie — waiting for the host.</p>
          : <p className="text-center font-semibold">Kept — the current route stays.</p>}
      </div>
      {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
    </div>
  );
}
