import { parseStoredRoute } from "../../../../shared/routeData";
import type { CopilotRoute, SharedRoute } from "../../../../shared/types";
import { db } from "./admin";
import { fail, logSafe } from "./errors";

/** Reads a stored route, restoring RTDB-omitted empty stops/steps. null = no route; malformed = ROUTE_DATA_INVALID (never repaired). */
export async function readStoredRoute<T extends SharedRoute | CopilotRoute>(path: string): Promise<T | null> {
  const raw = (await db().ref(path).get()).val();
  if (raw === null) return null;
  const r = parseStoredRoute<T>(raw);
  if (!r.ok) {
    logSafe("route_data_invalid", { problem: r.problem });
    fail("ROUTE_DATA_INVALID");
  }
  return r.route;
}
