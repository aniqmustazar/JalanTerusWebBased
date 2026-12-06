import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { MAX_STOPS, ROUTE_ORIGIN_MAX_AGE_MS } from "../../../../shared/constants";
import { newStopId } from "../../../../shared/journey";
import { hostFixAgeMs } from "../../../../shared/rules";
import type { MemberLocation, RoomMeta, SharedRoute } from "../../../../shared/types";
import { callableOpts, db, now, ROUTES_KEY } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { requireHost, requireUser } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { writeIfRoomActive } from "../core/room";
import { Id, LatLngSchema, parse, PlaceId, TravelModeSchema } from "../core/schemas";
import { computeRoute, resolvePlace } from "../providers/google";

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setInitialRoute"), roomId: Id, destinationPlaceId: PlaceId,
    stopPlaceIds: z.array(PlaceId).max(MAX_STOPS).default([]), travelMode: TravelModeSchema,
  }),
  z.object({
    // Personal routes (Solo, recovery, own route, SOS navigation). Never stored; never touches the convoy route.
    action: z.literal("personalRoute"), origin: LatLngSchema,
    destination: z.union([z.object({ placeId: PlaceId }), LatLngSchema]),
    stops: z.array(z.union([z.object({ placeId: PlaceId }), LatLngSchema])).max(MAX_STOPS).default([]),
    travelMode: TravelModeSchema,
  }),
]);

export const routes = onCall({ ...callableOpts, secrets: [ROUTES_KEY] }, async (req) => {
  try {
    const { uid } = await requireUser(req);
    const input = parse(Input, req.data);

    if (input.action === "personalRoute") {
      await rateLimit("personalRoute", uid);
      return await computeRoute(input.origin, input.destination, input.stops, input.travelMode);
    }

    // VOTE-10: host sets the first route directly, without a vote.
    const { meta } = await requireHost(input.roomId, uid);
    if ((meta.routeVersion ?? 0) !== 0) fail("ROUTE_ALREADY_SET");
    await rateLimit("canonicalRoute", uid);
    const hostLoc = (await db().ref(`rooms/${input.roomId}/locations/${uid}`).get()).val() as MemberLocation | null;
    if (!hostLoc || hostFixAgeMs(hostLoc, now()) > ROUTE_ORIGIN_MAX_AGE_MS) fail("HOST_LOCATION_UNAVAILABLE");
    const [destination, ...stops] = await Promise.all([input.destinationPlaceId, ...input.stopPlaceIds].map(resolvePlace));
    const origin = { lat: hostLoc.lat, lng: hostLoc.lng };
    const geometry = await computeRoute(origin, { placeId: destination.placeId }, stops.map((s) => ({ placeId: s.placeId })), input.travelMode);

    const claim = await db().ref(`rooms/${input.roomId}/meta`).transaction((m: RoomMeta | null) => {
      if (m === null) return null;
      if (m.status !== "active" || (m.routeVersion ?? 0) !== 0) return;
      return { ...m, routeVersion: 1, lastActivityAt: now() };
    });
    if (!claim.snapshot.exists()) fail("ROOM_NOT_FOUND");
    if (!claim.committed) fail("ROUTE_ALREADY_SET");
    const route: SharedRoute = {
      ...geometry, version: 1, routeId: `${input.roomId}-v1`, destination, stops: stops.map((x) => ({ ...x, sid: newStopId() })), origin,
      travelMode: input.travelMode, computedAt: now(), sourceRoundId: null,
    };
    await writeIfRoomActive(input.roomId, { [`rooms/${input.roomId}/route`]: route });
    logSafe("route_initial", { roomId: input.roomId });
    return { version: 1 };
  } catch (e) { wrapUnexpected(e); }
});
