// Domain constants shared by the website and the Firebase backend.
// PRD values are marked PRD; everything else is a labelled ENGINEERING DEFAULT (see docs/DECISIONS.md).

/** ROOM-10 (PRD): max age of host/entrant fix for a first join. */
export const MAX_FIX_AGE_MS = 30_000;
/** ROOM-10 (PRD): worst acceptable reported accuracy (metres). */
export const MAX_ACCURACY_M = 50;
/** ROOM-02 (PRD): max entrant–host distance for a first join (metres, inclusive). */
export const MAX_JOIN_DISTANCE_M = 100;
/** ROOM-07 (PRD, "about 200 m"): nearby discovery radius. */
export const DISCOVERY_RADIUS_M = 200;
/** ROOM-08 (PRD): inactivity that ends a room. */
export const ROOM_INACTIVITY_MS = 24 * 60 * 60 * 1000;

/** LOC-02 (PRD 3–5 s target): minimum interval between own location writes. */
export const LOCATION_WRITE_INTERVAL_MS = 4_000;
/** ENGINEERING DEFAULT: a member marker is shown as "stale" after this. */
export const LOCATION_STALE_MS = 15_000;
/** ENGINEERING DEFAULT: host location older than this cannot be a canonical route origin. */
export const ROUTE_ORIGIN_MAX_AGE_MS = 5 * 60_000;

/** VOTE-05 (PRD). */
export const VOTE_DEFAULT_SEC = 30;
export const VOTE_MIN_SEC = 15;
export const VOTE_MAX_SEC = 120;
export const VOTE_DURATION_CHOICES = [15, 30, 60, 90, 120] as const;
/** VOTE-12 (PRD): Awaiting Host expiry. */
export const AWAITING_HOST_MS = 2 * 60_000;
/** VOTE-13: automatic route-apply retries (ENGINEERING DEFAULT count). */
export const ROUTE_APPLY_MAX_AUTO_ATTEMPTS = 3;
/** ENGINEERING DEFAULT: lease that stops two workers applying the same round at once. */
export const ROUTE_APPLY_LEASE_MS = 60_000;
/** ENGINEERING DEFAULT: bound on stops in one route. */
export const MAX_STOPS = 8;
/** ENGINEERING DEFAULT: bound on guidance steps stored in RTDB per route. */
export const MAX_ROUTE_STEPS = 250;

/** SOS (revised branch): confirmation window. Expiry sends nothing. */
export const SOS_CONFIRM_MS = 5_000;
/**
 * SOS-09 ENGINEERING DEFAULT (production): a sender live position younger than this is preferred
 * for "Navigate to Member". The branch's 2-minute value was demo-only (TODO U-10).
 */
export const SOS_LIVE_POSITION_FRESH_MS = 60_000;

/** Walkie Talkie ENGINEERING DEFAULTS (configurable; see docs/DECISIONS.md D-WT). */
export const WALKIE_MAX_CLIP_MS = 30_000;
export const WALKIE_MAX_BYTES = 400 * 1024;
export const WALKIE_MIN_BYTES = 512;
export const WALKIE_TARGET_BITRATE = 32_000;
export const WALKIE_CLIP_TTL_MS = 5 * 60_000;

/**
 * I2-07 live room audio: peer-to-peer WebRTC mesh, so each phone sends one stream per listener. Capped to keep
 * upload/CPU sane on phones (ENGINEERING DEFAULT). Members beyond the cap keep every other room feature.
 */
export const VOICE_MAX_PEERS = 6;

/** Co-Pilot: ended sessions are deleted after this (ENGINEERING DEFAULT). */
export const COPILOT_ENDED_RETENTION_MS = 60 * 60_000;
export const COPILOT_INACTIVE_MS = 24 * 60 * 60_000;

/** Usernames (ROOM-11 adaptation). */
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

/** Supported transport modes (NAV-05). */
export const TRAVEL_MODES = ["DRIVE", "TWO_WHEELER"] as const;

/** Optional post-activation SOS details (revised branch, labels verbatim). */
export const SOS_CATEGORIES = {
  ACCIDENT: "Accident",
  FLAT_TIRE: "Flat Tire",
  NEED_HELP: "Need Help",
  CAR_OR_MOTORCYCLE_PROBLEM: "Car / Motorcycle Problem",
} as const;

export const SOS_CANCELLED_MESSAGE = "SOS cancelled — no alert sent.";

/** Rate limits: [max calls, window ms] per user per bucket (ENGINEERING DEFAULTS). */
export const RATE_LIMITS = {
  discovery: [10, 60_000],
  joinRequest: [10, 60_000],
  createRoom: [5, 10 * 60_000],
  personalRoute: [20, 60_000],
  canonicalRoute: [10, 60_000],
  placeLookup: [30, 60_000],
  startVote: [10, 60_000],
  sosCreate: [5, 10 * 60_000],
  username: [10, 10 * 60_000],
  // Unauthenticated username sign-in: per username (main guard) and per client IP (best effort).
  signinUser: [5, 10 * 60_000],
  signinIp: [30, 10 * 60_000],
  walkieUpload: [20, 60_000],
  walkieDownload: [120, 60_000],
  copilot: [30, 60_000],
  voiceIce: [20, 60_000],
  spotify: [60, 60_000],
} as const satisfies Record<string, readonly [number, number]>;
export type RateBucket = keyof typeof RATE_LIMITS;
