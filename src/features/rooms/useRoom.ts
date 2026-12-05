"use client";
import type {
  JoinRequest, MemberLocation, Participant, Presence, RoomMeta, SharedRoute, SosIncident, SosResponse, VoiceState,
} from "@shared/types";
import { useRtdbValue, valueOf } from "@/hooks/useRtdb";
import { useStoredRoute } from "@/features/navigation/useStoredRoute";

/** Own participation is always readable (own entry); everything else only while Active (ROOM-12). */
export function useOwnParticipation(roomId: string, uid: string | undefined) {
  const part = useRtdbValue<Participant>(uid ? `rooms/${roomId}/participants/${uid}` : null);
  const request = useRtdbValue<JoinRequest>(uid ? `rooms/${roomId}/joinRequests/${uid}` : null);
  return { part, request };
}

/** Scoped subscriptions for an active member; detached automatically when inactive or unmounted. */
export function useRoomData(roomId: string, active: boolean) {
  const p = (sub: string) => (active ? `rooms/${roomId}/${sub}` : null);
  const meta = useRtdbValue<RoomMeta>(p("meta"));
  const participants = useRtdbValue<Record<string, Participant>>(p("participants"));
  const presence = useRtdbValue<Record<string, Presence>>(p("presence"));
  const locations = useRtdbValue<Record<string, MemberLocation>>(p("locations"));
  const route = useStoredRoute<SharedRoute>(p("route"));
  const voice = useRtdbValue<VoiceState>(p("voice"));
  const sos = useRtdbValue<Record<string, SosIncident>>(p("sos"));
  const sosResponses = useRtdbValue<Record<string, Record<string, SosResponse>>>(p("sosResponses"));
  const m = valueOf(meta);
  return {
    meta, participants, presence, locations, route, voice, sos, sosResponses,
    values: {
      meta: m,
      participants: valueOf(participants) ?? {},
      presence: valueOf(presence) ?? {},
      locations: valueOf(locations) ?? {},
      route: valueOf(route),
      voice: valueOf(voice),
      sos: valueOf(sos) ?? {},
      sosResponses: valueOf(sosResponses) ?? {},
    },
  };
}

export type RoomValues = ReturnType<typeof useRoomData>["values"];
