import { z } from "zod";
import { MAX_STOPS, SOS_CATEGORIES, TRAVEL_MODES } from "../../../../shared/constants";
import { fail } from "./errors";

// RTDB push IDs / our generated IDs: URL-safe, bounded length, no path characters.
export const Id = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/);
/** Stop occurrence id (shared/journey.ts); legacy fallback ids are "<placeId>#<index>". */
export const Sid = z.string().min(1).max(320).regex(/^[A-Za-z0-9_#-]+$/);
export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const PlaceId = z.string().min(5).max(300).regex(/^[A-Za-z0-9_-]+$/);

export const FixSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000),
  ageMs: z.number().min(0).max(24 * 3600_000),
});

export const LatLngSchema = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
export const TravelModeSchema = z.enum(TRAVEL_MODES);
export const EntryModeSchema = z.enum(["approvalRequired", "anyoneWithLink", "linkDisabled"]);
export const SosCategorySchema = z.enum(Object.keys(SOS_CATEGORIES) as [keyof typeof SOS_CATEGORIES, ...(keyof typeof SOS_CATEGORIES)[]]);

/** Client sends only place IDs; names/coordinates are resolved server-side through Places. */
export const ChangeInput = z.discriminatedUnion("type", [
  z.object({ type: z.literal("setDestination"), placeId: PlaceId }),
  z.object({ type: z.literal("addStop"), placeId: PlaceId, stopIndex: z.number().int().min(0).max(MAX_STOPS).optional() }),
  z.object({ type: z.literal("removeStop"), stopIndex: z.number().int().min(0).max(MAX_STOPS) }),
]);

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) fail("INVALID_INPUT");
  return r.data;
}
