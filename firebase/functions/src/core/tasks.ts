import { getFunctions } from "firebase-admin/functions";
import { REGION } from "./admin";
import { logSafe } from "./errors";

export type TaskName = "finalizeVoteTask" | "expireAwaitingHostTask" | "retryRouteTask";

/**
 * Enqueues durable work. Tasks may arrive late or twice; every handler is idempotent and the
 * server-stored deadline (not task arrival) decides validity. A duplicate task id is ignored.
 */
export async function enqueue(name: TaskName, payload: Record<string, string>, runAt: number, id: string): Promise<void> {
  try {
    const queue = getFunctions().taskQueue(`locations/${REGION}/functions/${name}`);
    await queue.enqueue(payload, { scheduleTime: new Date(Math.max(runAt, Date.now() + 1000)), id: id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 400) });
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    if (code.includes("task-already-exists")) return;
    // Not fatal: lazy finalization in commands and the 5-minute maintenance sweep are backstops.
    logSafe("enqueue_failed", { name, code });
  }
}
