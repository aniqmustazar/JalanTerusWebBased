// Pure data shapes for the RTDB tree and callable payloads. No runtime code, no SDK imports.
import type { SOS_CATEGORIES, TRAVEL_MODES } from "./constants";

export type TravelMode = (typeof TRAVEL_MODES)[number];
export type EntryMode = "approvalRequired" | "anyoneWithLink" | "linkDisabled";
export type JoinVia = "discovery" | "code" | "link";

/** A browser geolocation fix as sent to commands. ageMs is self-reported (see ROOM-10 trust limits). */
export interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
  ageMs: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Place extends LatLng {
  placeId: string;
  name: string;
  /** Stop occurrence id (stops only; see shared/journey.ts). Absent on stops stored before ids existed. */
  sid?: string;
}

export interface Profile {
  username: string;
  displayName: string;
  createdAt: number;
}

export interface RoomMeta {
  name: string;
  code: string;
  hostUid: string;
  hostDisplayName: string;
  entryMode: EntryMode;
  status: "active" | "ended";
  createdAt: number;
  lastActivityAt: number;
  activeRoundId?: string | null;
  routeVersion?: number;
  endedAt?: number;
  /** R02: deletion deadline = 00:00 MYT at the start of expiryDate (UTC ms). Absent on rooms created before R02. */
  expiresAt?: number;
  /** R02: the chosen calendar date, ISO "YYYY-MM-DD", meaning Asia/Kuala_Lumpur. */
  expiryDate?: string;
}

export interface Participant {
  status: "active" | "left";
  role: "host" | "member";
  displayName: string;
  updatedAt: number;
}

export interface JoinRequest {
  status: "pending" | "approved";
  requestedAt: number;
  displayName: string;
  via: JoinVia;
  distanceM: number;
}

export interface Presence {
  state: "connected" | "disconnected";
  lastChanged: number;
}

/** rooms/{r}/locations/{uid}. ts = server receive time; ageMs = GPS age when written (client-reported). */
export interface MemberLocation {
  lat: number;
  lng: number;
  accuracy: number;
  heading: number | null;
  ageMs: number;
  ts: number;
}

export interface RouteStep {
  instruction: string;
  /** Google Routes `navigationInstruction.maneuver` (e.g. TURN_LEFT) for the manoeuvre that BEGINS this step.
   *  Absent on routes stored before this field was added; the UI then shows a generic arrow. */
  maneuver?: string;
  distanceM: number;
  start: LatLng;
  end: LatLng;
}

export interface RouteGeometry {
  polyline: string;
  etaSec: number;
  distanceM: number;
  steps: RouteStep[];
}

export interface SharedRoute extends RouteGeometry {
  version: number;
  routeId: string;
  destination: Place;
  stops: Place[];
  origin: LatLng;
  travelMode: TravelMode;
  computedAt: number;
  sourceRoundId: string | null;
}

export type ChangeType = "setDestination" | "addStop" | "removeStop";

export interface RouteChange {
  type: ChangeType;
  /** Present for setDestination/addStop. Server-resolved through Places. */
  place?: Place;
  /** addStop insert position (optional) or removeStop index. */
  stopIndex?: number;
}

export interface Proposal {
  source: "member";
  proposerUid: string;
  proposerName: string;
  change: RouteChange;
  createdAt: number;
  roundId: string;
}

export type RoundStatus = "open" | "approved" | "rejected" | "awaitingHost" | "kept";
export type ApplyStatus = "applying" | "applied" | "applyFailed";
export type VoteChoice = "accept" | "reject";

export interface Vote {
  choice: VoteChoice;
  acceptedAt: number;
}

export interface Round {
  proposalId: string;
  proposerUid: string;
  proposerName: string;
  change: RouteChange;
  status: RoundStatus;
  mode: "timed" | "free";
  durationSec: number;
  openedAt: number;
  expiresAt: number;
  closedAt?: number;
  /** allVoted (I2-06): every frozen voter voted before the deadline. Older rounds only have deadline/host. */
  closedBy?: "deadline" | "host" | "allVoted";
  tally?: { accept: number; reject: number; eligible: number };
  baseRouteVersion: number;
  awaitingHostExpiresAt?: number;
  hostDecision?: { decision: "approve" | "keep"; decidedAt: number; decidedBy: string };
  applyStatus?: ApplyStatus;
  applyAttempts?: number;
  applyLeaseUntil?: number;
  applyError?: string;
  applyObsolete?: boolean;
  appliedRouteVersion?: number;
  eligibleVoters: Record<string, true>;
  votes?: Record<string, Vote>;
}

export type SosCategory = keyof typeof SOS_CATEGORIES;
export type SosStatus = "active" | "resolved" | "cancelled";

export interface SosActivationLocation extends LatLng {
  accuracy: number | null;
  capturedAt: number;
}

export interface SosIncident {
  senderUid: string;
  senderName: string;
  category: SosCategory | null;
  activationLocation: SosActivationLocation | null;
  status: SosStatus;
  createdAt: number;
  endedAt?: number;
  endedByUid?: string;
  endedByRole?: "sender" | "host";
}

export interface SosResponse {
  displayName: string;
  seenAt?: number;
  helpingAt?: number;
  navigatingAt?: number;
}

export type SosResponseKind = "seen" | "helping" | "navigating";

export interface VoiceState {
  enabled: boolean;
  muteAll: boolean;
  exceptions?: Record<string, true>;
  updatedAt: number;
}

export interface WalkieClipMeta {
  senderUid: string;
  senderName: string;
  mimeType: string;
  bytes: number;
  createdAt: number;
  expiresAt: number;
}

export type CopilotStatus = "openSlot" | "occupied" | "ended";

export interface CopilotMeta {
  driverUid: string;
  driverName: string;
  copilotUid: string | null;
  copilotName: string | null;
  status: CopilotStatus;
  tokenVersion: number;
  createdAt: number;
  updatedAt: number;
  /**
   * I2-11: the last journey reached its main destination (route cleared). version = that journey's final version.
   * stops = bypassed, unfinished stop occurrences (with their sid) carried into the next journey; never completed ones.
   */
  arrived?: { name: string; at: number; version: number; stops?: Place[]; travelMode?: TravelMode } | null;
}

/**
 * I2-01 copilotSessions/{id}/guide: the driver's sanitized navigation position for the CURRENT passenger only.
 * routeVersion ties it to one route; ts is server time. following=false means the driver paused guidance.
 */
export interface CopilotGuide {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  ageMs: number;
  ts: number;
  routeVersion: number;
  following: boolean;
}

export interface CopilotRoute extends RouteGeometry {
  version: number;
  destination: Place;
  stops: Place[];
  travelMode: TravelMode;
  updatedAt: number;
  /** N03: sid of the stop the leg geometry goes to; null/absent = the main destination. */
  target?: string | null;
}

/** Own-user room summary (userRooms/{uid}/{roomId}), written only by the backend. Optional fields are absent on older rows. */
export interface UserRoomEntry {
  name: string;
  verifiedAt: number;
  isHost?: boolean;
  expiresAt?: number;
  expiryDate?: string;
}
