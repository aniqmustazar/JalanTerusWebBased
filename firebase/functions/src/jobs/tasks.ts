// Cloud Tasks handlers. Dispatch can be late or duplicated; each handler re-reads state and is idempotent.
import { onTaskDispatched } from "firebase-functions/v2/tasks";
import { ROUTES_KEY } from "../core/admin";
import { applyRound, reconcileRound } from "../domain/voteEngine";

const ID = /^[A-Za-z0-9_-]{6,64}$/;
const valid = (d: unknown): d is { roomId: string; roundId: string } =>
  !!d && typeof d === "object" && ID.test(String((d as Record<string, unknown>).roomId)) && ID.test(String((d as Record<string, unknown>).roundId));

const opts = {
  retryConfig: { maxAttempts: 5, minBackoffSeconds: 10 },
  rateLimits: { maxConcurrentDispatches: 20 },
  secrets: [ROUTES_KEY],
};

/** Closes a round at its stored deadline (the deadline, not this task, decides vote validity). */
export const finalizeVoteTask = onTaskDispatched(opts, async (req) => {
  if (!valid(req.data)) return;
  await reconcileRound(req.data.roomId, req.data.roundId);
});

/** VOTE-12: Awaiting Host -> Kept after 2 minutes. */
export const expireAwaitingHostTask = onTaskDispatched(opts, async (req) => {
  if (!valid(req.data)) return;
  await reconcileRound(req.data.roomId, req.data.roundId);
});

/** VOTE-13 automatic retry; reuses the approved decision, never opens a vote. */
export const retryRouteTask = onTaskDispatched(opts, async (req) => {
  if (!valid(req.data)) return;
  await applyRound(req.data.roomId, req.data.roundId, "task");
});
