import { randomBytes, timingSafeEqual } from "node:crypto";
import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { MAX_STOPS, ROUTE_ORIGIN_MAX_AGE_MS } from "../../../../shared/constants";
import { addStopTo, completeStop, firstTarget, newStopId, normalizeTarget, removeStopFrom, targetStop, withIds, type Leg, type Stop } from "../../../../shared/journey";
import { hostFixAgeMs } from "../../../../shared/rules";
import type { CopilotMeta, CopilotRoute, LatLng, MemberLocation, Place, RouteGeometry, TravelMode } from "../../../../shared/types";
import { callableOpts, db, now, ROUTES_KEY } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { getCopilotMeta, requireUser } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { readStoredRoute } from "../core/routeStore";
import { ChangeInput, Id, LatLngSchema, parse, PlaceId, Sid, TravelModeSchema } from "../core/schemas";
import { computeRoute, resolvePlace } from "../providers/google";

const JoinToken = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);
/** Route version the caller's change was based on; a newer stored route rejects the change (ROUTE_CHANGED). */
const BaseVersion = z.number().int().min(0).max(1_000_000);

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }),
  z.object({ action: z.literal("getToken"), sessionId: Id }),
  z.object({ action: z.literal("join"), sessionId: Id, joinToken: JoinToken }),
  z.object({
    action: z.literal("setRoute"), sessionId: Id, origin: LatLngSchema, destinationPlaceId: PlaceId,
    stopPlaceIds: z.array(PlaceId).max(MAX_STOPS).default([]), travelMode: TravelModeSchema, baseVersion: BaseVersion,
    // N03: occurrence ids parallel to stopPlaceIds (kept across reroute/handoff) and the leg target (null = destination).
    stopIds: z.array(Sid).max(MAX_STOPS).optional(), target: Sid.nullable().optional(),
  }),
  // N03: driver or current passenger picks which remaining stop (or the destination) the driver is guided to.
  z.object({ action: z.literal("selectTarget"), sessionId: Id, target: Sid.nullable(), baseVersion: BaseVersion }),
  // N01/N02: only the DRIVER's device reports arrival at the active target stop (passenger GPS never completes a stop).
  // I2-11: sid null = the MAIN destination (journey finished: the route is cleared, the session stays open).
  z.object({ action: z.literal("arrive"), sessionId: Id, sid: Sid.nullable(), origin: LatLngSchema, baseVersion: BaseVersion }),
  // Owner decision (5 Dec 2026): the current passenger (or the driver) changes destination/stops directly — no driver approval.
  z.object({ action: z.literal("edit"), sessionId: Id, change: ChangeInput, baseVersion: BaseVersion }),
  z.object({ action: z.literal("leave"), sessionId: Id }),
  z.object({ action: z.literal("remove"), sessionId: Id }),
  z.object({ action: z.literal("end"), sessionId: Id }),
]);

interface SessionNode {
  meta: CopilotMeta;
  joinToken?: string | null;
  proposals?: unknown; // legacy approval-flow data: never applied, removed when the session ends
  route?: CopilotRoute | null;
  driverFix?: MemberLocation | null; // written by the driver's device (Rules); backend-only read
  guide?: unknown; // I2-01 driver-written guidance view for the current passenger (Rules)
}

/** Version of the current route, or of the journey that just arrived (keeps versions monotonic after a cleared route). */
const currentVersion = (s: Pick<SessionNode, "meta" | "route">) => s.route?.version ?? s.meta.arrived?.version ?? 0;

const newToken = () => randomBytes(24).toString("base64url"); // 192-bit single-use token (CP-07)
const sameToken = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

function requireDriver(meta: CopilotMeta, uid: string) {
  if (meta.driverUid !== uid) fail("NOT_DRIVER");
  if (meta.status === "ended") fail("SESSION_ENDED");
}

/** Driver or current passenger of a live session; anyone else (former passenger, unrelated user) is refused. */
function canEdit(meta: CopilotMeta, uid: string) {
  return meta.status !== "ended" && (meta.driverUid === uid || (meta.status === "occupied" && meta.copilotUid === uid));
}

/**
 * Publishes a computed route in ONE transaction on the session: authority and the base version are re-checked
 * against the committed state, so a passenger removed during the provider call, an ended session or a newer
 * route always wins over this (older) calculation.
 */
type Next = RouteGeometry & { destination: Place; stops: Stop[]; travelMode: TravelMode; target: string | null };

/** One-leg geometry: origin -> target stop, or the destination. Bypassed stops are never routed through. */
function planLeg(origin: LatLng, destination: Place, leg: Leg, travelMode: TravelMode): Promise<RouteGeometry> {
  const to = targetStop(leg) ?? destination;
  return computeRoute(origin, { placeId: to.placeId }, [], travelMode);
}

async function driverOrigin(sessionId: string): Promise<LatLng> {
  // Plan from the DRIVER's position (never the passenger's or the journey's old origin); same freshness rule as convoy route origins.
  const fix = (await db().ref(`copilotSessions/${sessionId}/driverFix`).get()).val() as MemberLocation | null;
  if (!fix || hostFixAgeMs(fix, now()) > ROUTE_ORIGIN_MAX_AGE_MS) fail("DRIVER_LOCATION_UNAVAILABLE");
  return { lat: fix.lat, lng: fix.lng };
}

/** next = null clears the route (arrival); `leftover` = the unfinished stop occurrences kept for the next journey. */
async function commitRoute(sessionId: string, uid: string, baseVersion: number, next: Next | null, leftover: Stop[] = []): Promise<number> {
  let outcome = "missing" as "ok" | "missing" | "ended" | "denied" | "stale";
  await db().ref(`copilotSessions/${sessionId}`).transaction((s: SessionNode | null) => {
    if (s === null) { outcome = "missing"; return null; } // null also forces a retry with the real value
    if (s.meta.status === "ended") { outcome = "ended"; return; }
    if (!canEdit(s.meta, uid)) { outcome = "denied"; return; }
    if (currentVersion(s) !== baseVersion) { outcome = "stale"; return; }
    outcome = "ok";
    if (next === null) {
      // I2-11: main destination reached (or a leftover stop removed after it) — clear the route for both screens,
      // remember what was reached and keep bypassed stops with their identities. Nothing is routed to them here.
      const prev = s.meta.arrived;
      const arrived = {
        name: s.route?.destination.name ?? prev?.name ?? "destination",
        at: s.route ? now() : prev?.at ?? now(),
        version: baseVersion + 1,
        stops: leftover,
        travelMode: s.route?.travelMode ?? prev?.travelMode ?? "DRIVE",
      };
      return { ...s, route: null, meta: { ...s.meta, arrived, updatedAt: now() } };
    }
    return { ...s, meta: { ...s.meta, arrived: null }, route: { ...next, version: baseVersion + 1, updatedAt: now() } satisfies CopilotRoute };
  });
  if (outcome === "missing") fail("SESSION_NOT_FOUND");
  if (outcome === "ended") fail("SESSION_ENDED");
  if (outcome === "denied") fail("NOT_COPILOT");
  if (outcome === "stale") fail("ROUTE_CHANGED");
  return baseVersion + 1;
}

/** Frees the passenger slot and issues a fresh token; old QR codes stop working (CP-06, CP-07). */
async function freeSlot(sessionId: string, mustBeUid: string | null) {
  await db().ref(`copilotSessions/${sessionId}`).transaction((s: SessionNode | null) => {
    if (s === null) return null;
    if (s.meta.status === "ended" || !s.meta.copilotUid) return;
    if (mustBeUid && s.meta.copilotUid !== mustBeUid) return;
    return {
      ...s,
      joinToken: newToken(),
      meta: { ...s.meta, copilotUid: null, copilotName: null, status: "openSlot", tokenVersion: s.meta.tokenVersion + 1, updatedAt: now() },
    };
  });
}

export const copilot = onCall({ ...callableOpts, secrets: [ROUTES_KEY] }, async (req) => {
  try {
    const { uid, profile } = await requireUser(req);
    const input = parse(Input, req.data);
    await rateLimit("copilot", uid);
    const t = now();

    if (input.action === "create") {
      // One live session per driver. The new session is written first and the driver pointer is then claimed
      // atomically, so concurrent/duplicate creates converge on one session; the loser removes its own.
      // existing=true tells the caller a live session was already there (never overwritten here).
      const sessionId = db().ref("copilotSessions").push().key!;
      const meta: CopilotMeta = { driverUid: uid, driverName: profile.displayName, copilotUid: null, copilotName: null, status: "openSlot", tokenVersion: 1, createdAt: t, updatedAt: t };
      await db().ref(`copilotSessions/${sessionId}`).set({ meta, joinToken: newToken() });
      const ptr = db().ref(`copilotByDriver/${uid}`);
      let expect: string | null = null;
      for (let i = 0; i < 3; i++) {
        const prev = expect;
        const claim = await ptr.transaction((cur: string | null) => (cur === null || cur === prev ? sessionId : undefined));
        if (claim.committed) { logSafe("copilot_created", { sessionId }); return { sessionId, existing: false }; }
        const other = claim.snapshot.val() as string;
        const m = (await db().ref(`copilotSessions/${other}/meta`).get()).val() as CopilotMeta | null;
        if (m && m.status !== "ended") { await db().ref(`copilotSessions/${sessionId}`).remove(); return { sessionId: other, existing: true }; }
        expect = other; // stale pointer (ended/deleted session): take it over only if still unchanged
      }
      await db().ref(`copilotSessions/${sessionId}`).remove();
      fail("INTERNAL");
    }

    const sessionId = input.sessionId;

    switch (input.action) {
      case "getToken": {
        // The token is never client-readable in RTDB; only the driver fetches it to render the QR.
        const meta = await getCopilotMeta(sessionId);
        requireDriver(meta, uid);
        if (meta.status !== "openSlot") return { joinToken: null, tokenVersion: meta.tokenVersion };
        const token = (await db().ref(`copilotSessions/${sessionId}/joinToken`).get()).val() as string | null;
        return { joinToken: token, tokenVersion: meta.tokenVersion };
      }

      case "join": {
        // Scanner is not authorization: the backend claims the slot atomically with the single-use token.
        // Convoy membership is never consulted (CP-06).
        let outcome = "invalid" as "ok" | "already" | "occupied" | "ended" | "invalid" | "missing";
        await db().ref(`copilotSessions/${sessionId}`).transaction((s: SessionNode | null) => {
          if (s === null) { outcome = "missing"; return null; }
          if (s.meta.status === "ended") { outcome = "ended"; return; }
          if (s.meta.copilotUid === uid) { outcome = "already"; return; }
          if (s.meta.driverUid === uid) { outcome = "invalid"; return; }
          if (s.meta.copilotUid) { outcome = "occupied"; return; }
          if (!s.joinToken || !sameToken(s.joinToken, input.joinToken)) { outcome = "invalid"; return; }
          outcome = "ok";
          return { ...s, joinToken: null, meta: { ...s.meta, copilotUid: uid, copilotName: profile.displayName, status: "occupied", updatedAt: now() } };
        });
        if (outcome === "missing") fail("TOKEN_INVALID");
        if (outcome === "ended") fail("SESSION_ENDED");
        if (outcome === "occupied") fail("SLOT_OCCUPIED");
        if (outcome === "invalid") fail("TOKEN_INVALID");
        return { sessionId };
      }

      case "setRoute": {
        const meta = await getCopilotMeta(sessionId);
        requireDriver(meta, uid);
        const [destination, ...places] = await Promise.all([input.destinationPlaceId, ...input.stopPlaceIds].map(resolvePlace));
        const stops: Stop[] = places.map((p, i) => ({ ...p, sid: input.stopIds?.[i] ?? newStopId() }));
        const leg: Leg = { stops, target: input.target === undefined ? firstTarget(stops) : input.target };
        leg.target = normalizeTarget(leg);
        const geometry = await planLeg(input.origin, destination, leg, input.travelMode);
        // baseVersion: a reroute/plan based on an older route never overwrites a passenger change made meanwhile.
        return { version: await commitRoute(sessionId, uid, input.baseVersion, { ...geometry, destination, ...leg, travelMode: input.travelMode }) };
      }

      case "selectTarget": {
        const meta = await getCopilotMeta(sessionId);
        if (meta.status === "ended") fail("SESSION_ENDED");
        if (!canEdit(meta, uid)) fail("NOT_COPILOT");
        const current = await readStoredRoute<CopilotRoute>(`copilotSessions/${sessionId}/route`);
        if (!current) fail("ROUTE_NOT_SET");
        if (current.version !== input.baseVersion) fail("ROUTE_CHANGED");
        const leg: Leg = { stops: withIds(current.stops), target: input.target };
        if (input.target !== null && !targetStop(leg)) fail("INVALID_CHANGE");
        const geometry = await planLeg(await driverOrigin(sessionId), current.destination, leg, current.travelMode);
        return { version: await commitRoute(sessionId, uid, input.baseVersion, { ...geometry, destination: current.destination, ...leg, travelMode: current.travelMode }) };
      }

      case "arrive": {
        const meta = await getCopilotMeta(sessionId);
        requireDriver(meta, uid);
        const current = await readStoredRoute<CopilotRoute>(`copilotSessions/${sessionId}/route`);
        if (!current) fail("ROUTE_NOT_SET");
        if (current.version !== input.baseVersion) fail("ROUTE_CHANGED");
        const was: Leg = { stops: withIds(current.stops), target: current.target ?? null };
        // Only the active target can be reached; anything else (stale screen, bypassed stop) is refused.
        if (normalizeTarget(was) !== input.sid) fail("ROUTE_CHANGED");
        if (input.sid === null) {
          // was.stops holds only unfinished occurrences (reached ones were removed when reached): they stay bypassed.
          const version = await commitRoute(sessionId, uid, input.baseVersion, null, was.stops);
          logSafe("copilot_arrived", { sessionId, version });
          return { version };
        }
        const leg = completeStop(was, input.sid);
        const geometry = await planLeg(input.origin, current.destination, leg, current.travelMode);
        const version = await commitRoute(sessionId, uid, input.baseVersion, { ...geometry, destination: current.destination, ...leg, travelMode: current.travelMode });
        logSafe("copilot_stop_reached", { sessionId, version });
        return { version };
      }

      case "edit": {
        const meta = await getCopilotMeta(sessionId);
        if (meta.status === "ended") fail("SESSION_ENDED");
        if (!canEdit(meta, uid)) fail("NOT_COPILOT");
        const current = await readStoredRoute<CopilotRoute>(`copilotSessions/${sessionId}/route`);
        if ((current?.version ?? meta.arrived?.version ?? 0) !== input.baseVersion) fail("ROUTE_CHANGED"); // stop indexes refer to that version
        // After arrival there is no route: the bypassed stops kept in meta.arrived are the stop list (same sids).
        let leg: Leg = { stops: withIds(current?.stops ?? meta.arrived?.stops ?? []), target: current?.target ?? null };
        leg.target = current ? normalizeTarget(leg) : null;
        let destination: Place | null = current?.destination ?? null;
        const change = input.change;
        if (change.type === "removeStop") {
          const victim = leg.stops[change.stopIndex];
          if (!victim) fail("INVALID_CHANGE");
          leg = removeStopFrom(leg, victim.sid);
          if (!current) {
            // No journey to re-plan: just drop the leftover occurrence (no provider call, no route created).
            const version = await commitRoute(sessionId, uid, input.baseVersion, null, leg.stops);
            logSafe("copilot_route_edit", { sessionId, by: meta.driverUid === uid ? "driver" : "copilot", change: change.type, version });
            return { version };
          }
        } else {
          if (change.type === "addStop" && !current) fail("ROUTE_NOT_SET");
          if (change.type === "addStop" && leg.stops.length >= MAX_STOPS) fail("INVALID_CHANGE");
          const place = await resolvePlace(change.placeId);
          if (change.type === "addStop") leg = addStopTo(leg, { ...place, sid: newStopId() }, change.stopIndex);
          else destination = place;
        }
        if (!destination) fail("ROUTE_NOT_SET");
        const travelMode = current?.travelMode ?? meta.arrived?.travelMode ?? "DRIVE";
        // A new destination after arrival goes straight there (target null): leftover stops stay bypassed but
        // selectable — never an automatic detour back to them.
        const geometry = await planLeg(await driverOrigin(sessionId), destination, leg, travelMode);
        const version = await commitRoute(sessionId, uid, input.baseVersion, { ...geometry, destination, ...leg, travelMode });
        logSafe("copilot_route_edit", { sessionId, by: meta.driverUid === uid ? "driver" : "copilot", change: change.type, version });
        return { version };
      }

      case "leave": {
        await freeSlot(sessionId, uid); // idempotent; a network drop never calls this (CP-08)
        return { ok: true };
      }

      case "remove": {
        const meta = await getCopilotMeta(sessionId);
        requireDriver(meta, uid);
        await freeSlot(sessionId, null);
        return { ok: true };
      }

      case "end": {
        const meta = await getCopilotMeta(sessionId);
        if (meta.driverUid !== uid) fail("NOT_DRIVER");
        await db().ref(`copilotSessions/${sessionId}`).transaction((s: SessionNode | null) => {
          if (s === null) return null;
          if (s.meta.status === "ended") return;
          // driverFix/guide are dropped here: an ended session publishes no position or guidance.
          return { meta: { ...s.meta, status: "ended", copilotUid: null, copilotName: null, updatedAt: now() }, joinToken: null, proposals: null, route: s.route ?? null };
        });
        await db().ref(`copilotByDriver/${uid}`).remove();
        logSafe("copilot_ended", { sessionId });
        return { ok: true };
      }
    }
  } catch (e) { wrapUnexpected(e); }
});
