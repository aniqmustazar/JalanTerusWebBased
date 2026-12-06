"use client";
// Thin typed layer over the Firebase callable commands. The backend is the only authority;
// there is no fallback/fake repository. Failures surface as AppError via toAppError().
import { httpsCallable } from "firebase/functions";
import type { EntryMode, Fix, LatLng, RouteGeometry, SosCategory, TravelMode } from "@shared/types";
import { fns } from "@/lib/firebase/client";

async function call<T>(name: string, data: Record<string, unknown>): Promise<T> {
  const fn = httpsCallable<Record<string, unknown>, T>(fns(), name, { timeout: 30_000 });
  return (await fn(data)).data;
}

export type ChangeInput =
  | { type: "setDestination"; placeId: string }
  | { type: "addStop"; placeId: string; stopIndex?: number }
  | { type: "removeStop"; stopIndex: number };

type Waypoint = { placeId: string } | LatLng;

/** Username sign-in helper: returns the email only after Firebase Auth verified the password (no session issued). */
export const signinCmd = {
  resolveUsername: (username: string, password: string) => call<{ email: string }>("signin", { username, password }),
};

export const profileCmd = {
  claimUsername: (username: string) => call<{ username: string; displayName: string }>("profile", { action: "claimUsername", username }),
};

export const roomsCmd = {
  /** expiryDate: ISO "YYYY-MM-DD" = 00:00 MYT at its start (R02). */
  create: (name: string, entryMode: EntryMode, fix: Fix, requestId: string, expiryDate: string) =>
    call<{ roomId: string; code: string }>("rooms", { action: "createRoom", name, entryMode, fix, requestId, expiryDate }),
  updateSettings: (roomId: string, p: { entryMode?: EntryMode; fix?: Fix }) => call<{ ok: true }>("rooms", { action: "updateSettings", roomId, ...p }),
  getInvite: (roomId: string) => call<{ code: string; inviteToken: string | null }>("rooms", { action: "getInvite", roomId }),
  findNearby: (fix: Fix) => call<{ rooms: Array<{ roomId: string; name: string; code: string; hostDisplayName: string }> }>("rooms", { action: "findNearby", fix }),
  requestJoin: (p: { via: "discovery" | "code" | "link"; roomId?: string; code?: string; inviteToken?: string; fix: Fix }) =>
    call<{ status: "verified" | "pending" | "alreadyVerified"; roomId: string }>("rooms", { action: "requestJoin", ...p }),
  approve: (roomId: string, uid: string) => call<{ approved: number }>("rooms", { action: "approveJoin", roomId, uid }),
  decline: (roomId: string, uid: string) => call<{ ok: true }>("rooms", { action: "declineJoin", roomId, uid }),
  acceptAll: (roomId: string) => call<{ approved: number }>("rooms", { action: "acceptAll", roomId }),
  leave: (roomId: string) => call<{ ok: true }>("rooms", { action: "leave", roomId }),
  rejoin: (roomId: string) => call<{ ok: true }>("rooms", { action: "rejoin", roomId }),
  end: (roomId: string) => call<{ ok: true }>("rooms", { action: "end", roomId }),
  /** R01: permanent host-only purge (the backend checks the stored host, even after Leave or expiry). */
  delete: (roomId: string) => call<{ ok: true }>("rooms", { action: "delete", roomId }),
};

export const routesCmd = {
  setInitial: (roomId: string, destinationPlaceId: string, stopPlaceIds: string[], travelMode: TravelMode) =>
    call<{ version: number }>("routes", { action: "setInitialRoute", roomId, destinationPlaceId, stopPlaceIds, travelMode }),
  personal: (origin: LatLng, destination: Waypoint, stops: Waypoint[], travelMode: TravelMode) =>
    call<RouteGeometry>("routes", { action: "personalRoute", origin, destination, stops, travelMode }),
};

export const votingCmd = {
  /** C05: every new round is timed. */
  start: (roomId: string, change: ChangeInput, durationSec: number) =>
    call<{ roundId: string; expiresAt: number }>("voting", { action: "startVote", roomId, change, durationSec }),
  cast: (roomId: string, roundId: string, choice: "accept" | "reject") => call<{ ok: true }>("voting", { action: "castVote", roomId, roundId, choice }),
  end: (roomId: string, roundId: string) => call<{ status: string | null }>("voting", { action: "endVote", roomId, roundId }),
  resolve: (roomId: string, roundId: string, decision: "approve" | "keep") => call<{ status: string | null }>("voting", { action: "resolveInconclusive", roomId, roundId, decision }),
  retryApply: (roomId: string, roundId: string) => call<{ applyStatus: string | null; applyError: string | null }>("voting", { action: "retryApply", roomId, roundId }),
};

export const copilotCmd = {
  /** existing=true: the driver already had a live session (returned, never overwritten). */
  create: () => call<{ sessionId: string; existing: boolean }>("copilot", { action: "create" }),
  getToken: (sessionId: string) => call<{ joinToken: string | null; tokenVersion: number }>("copilot", { action: "getToken", sessionId }),
  join: (sessionId: string, joinToken: string) => call<{ sessionId: string }>("copilot", { action: "join", sessionId, joinToken }),
  /** baseVersion = the session route version this plan is based on (0 = none); a newer route rejects it (ROUTE_CHANGED). */
  /** stopIds/target (N03) keep stop occurrences and the selected leg across reroute and handoff. */
  setRoute: (sessionId: string, origin: LatLng, destinationPlaceId: string, stopPlaceIds: string[], travelMode: TravelMode, baseVersion: number, stopIds?: string[], target?: string | null) =>
    call<{ version: number }>("copilot", { action: "setRoute", sessionId, origin, destinationPlaceId, stopPlaceIds, travelMode, baseVersion, ...(stopIds ? { stopIds } : {}), ...(target !== undefined ? { target } : {}) }),
  /** N03: driver or current passenger picks the leg target (null = destination). */
  selectTarget: (sessionId: string, target: string | null, baseVersion: number) => call<{ version: number }>("copilot", { action: "selectTarget", sessionId, target, baseVersion }),
  /** N01: driver-only, reports arrival at the ACTIVE target stop; sid null = main destination (I2-11, clears the route). */
  arrive: (sessionId: string, sid: string | null, origin: LatLng, baseVersion: number) => call<{ version: number }>("copilot", { action: "arrive", sessionId, sid, origin, baseVersion }),
  /** Driver or current passenger changes the route directly (no approval); planned from the driver's position. */
  edit: (sessionId: string, change: ChangeInput, baseVersion: number) => call<{ version: number }>("copilot", { action: "edit", sessionId, change, baseVersion }),
  leave: (sessionId: string) => call<{ ok: true }>("copilot", { action: "leave", sessionId }),
  remove: (sessionId: string) => call<{ ok: true }>("copilot", { action: "remove", sessionId }),
  end: (sessionId: string) => call<{ ok: true }>("copilot", { action: "end", sessionId }),
};

export const sosCmd = {
  create: (roomId: string, clientIncidentId: string, location: { lat: number; lng: number; accuracy: number | null; ageMs: number } | null) =>
    call<{ incidentId: string; status: string }>("sos", { action: "create", roomId, clientIncidentId, location }),
  updateDetails: (roomId: string, incidentId: string, category: SosCategory | null) => call<{ ok: true }>("sos", { action: "updateDetails", roomId, incidentId, category }),
  respond: (roomId: string, incidentId: string, response: "seen" | "helping" | "navigating") => call<{ ok: true }>("sos", { action: "respond", roomId, incidentId, response }),
  end: (roomId: string, incidentId: string, outcome: "resolved" | "cancelled", hostConfirmed = false) =>
    call<{ status: string }>("sos", { action: "end", roomId, incidentId, outcome, hostConfirmed }),
};

export const walkieCmd = {
  admit: (roomId: string) => call<{ allowed: true }>("walkie", { action: "admit", roomId }),
  setVoice: (roomId: string, p: { enabled?: boolean; muteAll?: boolean }) => call<{ ok: true }>("walkie", { action: "setVoice", roomId, ...p }),
  /** I2-07: STUN/TURN settings for live room audio (TURN credentials are short-lived; relay=false means STUN only). */
  ice: (roomId: string) => call<{ iceServers: Array<{ urls: string[]; username?: string; credential?: string }>; relay: boolean }>("walkie", { action: "ice", roomId }),
};

export interface SpotifyPlaylist { id: string; name: string; image: string | null; url: string | null; owner: string | null }
export interface SpotifyPlayback { active: boolean; isPlaying?: boolean; device?: string | null; track?: { name: string; artists: string; image: string | null } | null }

export const spotifyCmd = {
  exchange: (code: string, codeVerifier: string, redirectUri: string) => call<{ connected: true }>("spotify", { action: "exchange", code, codeVerifier, redirectUri }),
  status: () => call<{ connected: boolean; displayName?: string | null }>("spotify", { action: "status" }),
  disconnect: () => call<{ connected: false }>("spotify", { action: "disconnect" }),
  playlists: () => call<{ playlists: SpotifyPlaylist[] }>("spotify", { action: "playlists" }),
  playlistItems: (playlistId: string) => call<{ items: Array<{ uri: string; name: string; artists: string }> }>("spotify", { action: "playlistItems", playlistId }),
  playback: () => call<SpotifyPlayback>("spotify", { action: "playback" }),
  control: (op: "play" | "pause" | "next" | "previous", p: { contextUri?: string; trackUri?: string } = {}) =>
    call<{ accepted: true }>("spotify", { action: "control", op, ...p }),
};
