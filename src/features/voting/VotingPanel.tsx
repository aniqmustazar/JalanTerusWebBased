"use client";
import { limitToLast, orderByChild, query, ref } from "firebase/database";
import { useEffect, useRef, useState } from "react";
import { VOTE_DEFAULT_SEC, VOTE_DURATION_CHOICES } from "@shared/constants";
import { REASONS, isReason } from "@shared/errors";
import { describeChange, tallyVotes, validateDuration } from "@shared/rules";
import type { Place, Round, SharedRoute } from "@shared/types";
import { Button, Card, ErrorNotice, Notice, Pill, Segmented, useCommand } from "@/components/ui";
import { useRtdbValue, valueOf } from "@/hooks/useRtdb";
import { db } from "@/lib/firebase/client";
import { votingCmd, type ChangeInput } from "@/lib/repositories/commands";
import type { Position } from "@/features/locations/useLocation";
import { PlaceSearch } from "@/features/navigation/PlaceSearch";
import { listenOnce, parseVoiceCommand, speechSupported } from "./voiceCommands";

const latestRoundQuery = (p: string) => query(ref(db(), p), orderByChild("openedAt"), limitToLast(1));

export function VotingPanel({ roomId, uid, isHost, route, activeRoundId, serverNow, position }: {
  roomId: string; uid: string; isHost: boolean; route: SharedRoute | null; activeRoundId: string | null | undefined; serverNow: number; position: Position | null;
}) {
  const latest = valueOf(useRtdbValue<Record<string, Round>>(`rooms/${roomId}/rounds`, latestRoundQuery));
  const entry = latest ? Object.entries(latest)[0] : undefined;
  const [roundId, round] = entry ?? [null, null];
  const isActive = !!round && roundId === activeRoundId && (round.status === "open" || round.status === "awaitingHost" || round.applyStatus === "applying");

  return (
    <div className="flex flex-col gap-4">
      {round && roundId ? <RoundCard roomId={roomId} roundId={roundId} round={round} uid={uid} isHost={isHost} serverNow={serverNow} route={route} /> : null}
      {!route ? <Notice tone="info" title="Voting starts after the host sets the first route" /> :
        isActive || activeRoundId ? <Notice tone="wait" title="A vote is in progress">New proposals open after the current round finishes.</Notice> :
        <ProposeForm roomId={roomId} route={route} position={position} />}
    </div>
  );
}

function ProposeForm({ roomId, route, position }: { roomId: string; route: SharedRoute; position: Position | null }) {
  const [type, setType] = useState<"setDestination" | "addStop" | "removeStop">("addStop");
  const [place, setPlace] = useState<Place | null>(null);
  const [stopIndex, setStopIndex] = useState(0);
  const [mode, setMode] = useState<"timed" | "free">("timed");
  const [duration, setDuration] = useState<number>(VOTE_DEFAULT_SEC);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const abortRef = useRef<() => void>(() => undefined);
  const cmd = useCommand();
  useEffect(() => () => abortRef.current(), []);

  function submit() {
    let change: ChangeInput;
    if (type === "removeStop") change = { type, stopIndex };
    else if (place) change = type === "addStop" ? { type: "addStop", placeId: place.placeId } : { type: "setDestination", placeId: place.placeId };
    else return;
    void cmd.run(() => votingCmd.start(roomId, change, mode, duration)).then((r) => { if (r) setPlace(null); });
  }

  function voice() {
    setVoiceMsg(null);
    setListening(true);
    abortRef.current = listenOnce((text) => {
      const c = parseVoiceCommand(text);
      if (c.kind === "duration") {
        if (validateDuration(c.seconds)) { setDuration(c.seconds); setVoiceMsg(`Heard "${text}" → duration ${c.seconds} s`); }
        else setVoiceMsg(`Heard "${text}" → ${c.seconds} s is outside 15–120 s. Not changed.`);
      } else if (c.kind === "mode") { setMode(c.mode); setVoiceMsg(`Heard "${text}" → ${c.mode === "free" ? "Free Control" : "Timed"}`); }
      else setVoiceMsg(`Heard "${text}" — not a duration or mode command. Nothing changed.`);
    }, (m) => setVoiceMsg(m), () => setListening(false));
  }

  return (
    <Card aria-labelledby="prop-h">
      <h2 id="prop-h" className="text-heading font-bold">Propose a change</h2>
      <p className="mb-3 text-sm text-secondary">Your proposal counts as your Accept vote. The route only changes if the vote approves it.</p>
      <div className="flex flex-col gap-3">
        <Segmented legend="Change" value={type} onChange={setType} options={[
          { value: "addStop", label: "Add a stop" }, { value: "setDestination", label: "New destination" },
          ...(route.stops.length ? [{ value: "removeStop" as const, label: "Remove a stop" }] : []),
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
        <Segmented legend="Voting mode" value={mode} onChange={setMode} options={[{ value: "timed", label: "Timed" }, { value: "free", label: "Free Control (host can end early)" }]} />
        <Segmented legend="Duration" value={String(duration)} onChange={(v) => setDuration(Number(v))}
          options={VOTE_DURATION_CHOICES.map((s) => ({ value: String(s), label: `${s} s` }))} />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={voice} busy={listening} disabled={!speechSupported()}>Say duration or mode</Button>
          {!speechSupported() ? <span className="text-sm text-secondary">Voice commands are not supported in this browser — use the buttons.</span> :
            <span className="text-xs text-secondary">Listens once after you tap. Your browser&apos;s speech service may process the audio.</span>}
        </div>
        {voiceMsg ? <p role="status" className="text-sm">{voiceMsg}</p> : null}
        <Button size="lg" busy={cmd.busy} disabled={type !== "removeStop" && !place} onClick={submit}>Open vote ({duration} s)</Button>
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </Card>
  );
}

function RoundCard({ roomId, roundId, round, uid, isHost, serverNow, route }: {
  roomId: string; roundId: string; round: Round; uid: string; isHost: boolean; serverNow: number; route: SharedRoute | null;
}) {
  const cmd = useCommand();
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const t = tallyVotes(round.eligibleVoters ?? {}, round.votes);
  const tally = round.tally ?? { accept: t.accept, reject: t.reject, eligible: t.eligible };
  const myVote = round.votes?.[uid]?.choice;
  const eligible = !!round.eligibleVoters?.[uid];
  const left = Math.max(0, Math.ceil((round.expiresAt - serverNow) / 1000));
  const hostLeft = Math.max(0, Math.ceil(((round.awaitingHostExpiresAt ?? 0) - serverNow) / 1000));
  const title = describeChange(round.change, route?.stops ?? []);
  const outcomeText: Record<Round["status"], string> = {
    open: "Voting open", approved: "Approved", rejected: "Rejected — the current route stays", awaitingHost: "Inconclusive — waiting for the host", kept: "Kept — the current route stays",
  };

  function doneVoteByVoice() {
    listenOnce((text) => {
      const c = parseVoiceCommand(text);
      if (c.kind === "doneVote") { setVoiceMsg(`Heard "${text}" → ending the vote`); void cmd.run(() => votingCmd.end(roomId, roundId)); }
      else setVoiceMsg(`Heard "${text}" — not DONE VOTE. Nothing changed.`);
    }, setVoiceMsg, () => undefined);
  }

  return (
    <Card aria-labelledby={`round-${roundId}`} className={round.status === "open" ? "border-2 border-primary" : ""}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {round.status === "open" ? <Pill symbol="⏱">{round.mode === "free" ? "Free Control" : "Timed vote"} · {left}s left</Pill>
          : round.status === "awaitingHost" ? <Pill tone="amber" symbol="!">Inconclusive · {hostLeft}s for host</Pill>
          : <Pill tone={round.status === "approved" ? "teal" : "neutral"} symbol={round.status === "approved" ? "✓" : "–"}>{outcomeText[round.status]}</Pill>}
        <span className="text-sm text-secondary">Proposed by {round.proposerName}</span>
      </div>
      <h2 id={`round-${roundId}`} className="mt-2 text-title font-bold">{title}?</h2>
      <p className="mt-2 rounded-small bg-pale-teal p-3" aria-live="polite">
        <strong>{tally.accept}</strong> Accept · <strong>{tally.reject}</strong> Reject · {Math.max(0, tally.eligible - tally.accept - tally.reject)} not voted ({tally.eligible} eligible)
      </p>

      {round.status === "open" ? (
        eligible ? (
          myVote ? <Notice tone="success" title={`Your vote: ${myVote === "accept" ? "Accept" : "Reject"}, recorded`}>Your first vote is final.</Notice> : (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button size="driver" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.cast(roomId, roundId, "accept"))}>Accept</Button>
              <Button size="driver" variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.cast(roomId, roundId, "reject"))}>Reject</Button>
            </div>
          )
        ) : <Notice tone="info" title="You joined after this vote opened">You can vote in the next round.</Notice>
      ) : null}
      {round.status === "open" ? <p className="mt-2 text-xs text-secondary">Most valid votes wins. Not voting counts for neither side. The server deadline decides; this countdown is a display.</p> : null}

      {round.status === "open" && round.mode === "free" && isHost ? (
        <div className="mt-3 flex flex-col gap-2">
          <Button size="lg" variant="secondary" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.end(roomId, roundId))}>End Voting (DONE VOTE)</Button>
          {speechSupported() ? <Button variant="outline" onClick={doneVoteByVoice}>Say “DONE VOTE”</Button> : <p className="text-sm text-secondary">Voice DONE VOTE is not supported in this browser — use the button.</p>}
          {voiceMsg ? <p role="status" className="text-sm">{voiceMsg}</p> : null}
        </div>
      ) : null}

      {round.status === "awaitingHost" && isHost ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Button size="driver" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.resolve(roomId, roundId, "approve"))}>Approve change</Button>
          <Button size="driver" variant="outline" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.resolve(roomId, roundId, "keep"))}>Keep current route</Button>
        </div>
      ) : round.status === "awaitingHost" ? <Notice tone="wait" title="Waiting for the host">If the host does not decide within 2 minutes, the current route is kept.</Notice> : null}

      {round.status === "approved" ? (
        round.applyStatus === "applied" ? <Notice tone="success" title={`Route updated to version ${round.appliedRouteVersion}`} />
        : round.applyStatus === "applyFailed" ? (
          <div className="mt-3 flex flex-col gap-2">
            <Notice tone="error" title="Approved, but the new route is not applied">
              The previous route stays active. Reason: {isReason(round.applyError) ? REASONS[round.applyError].message : "route calculation failed"}
              {round.applyObsolete ? " This approval is obsolete because the route changed." : " The server retries automatically."}
            </Notice>
            {isHost && !round.applyObsolete ? <Button size="lg" busy={cmd.busy} onClick={() => cmd.run(() => votingCmd.retryApply(roomId, roundId))}>Retry applying (no new vote)</Button> : null}
          </div>
        ) : <Notice tone="wait" title="Applying the approved change…">The current route stays until the new one is published.</Notice>
      ) : null}
      {cmd.error ? <div className="mt-3"><ErrorNotice error={cmd.error} /></div> : null}
    </Card>
  );
}
