// Stable reason codes returned in HttpsError.details.reason and their user-facing guidance.
// "saved" tells the UI whether anything was stored/sent when this error is returned.

export interface ReasonInfo {
  message: string;
  action: string;
  saved: "nothing" | "unknown" | "partial";
}

export const REASONS = {
  AUTH_REQUIRED: { message: "You need to sign in first.", action: "Sign in and try again.", saved: "nothing" },
  EMAIL_NOT_VERIFIED: { message: "Your email address is not verified yet.", action: "Open the verification email, then reload this page.", saved: "nothing" },
  PROFILE_REQUIRED: { message: "Choose a username before using rooms.", action: "Finish your profile.", saved: "nothing" },
  USERNAME_TAKEN: { message: "That username is already taken.", action: "Pick a different username.", saved: "nothing" },
  USERNAME_INVALID: { message: "Usernames use 3–20 letters, numbers, dot or underscore.", action: "Edit the username.", saved: "nothing" },
  NOT_ACTIVE_MEMBER: { message: "You are not an active member of this room.", action: "Rejoin the room from Convoy.", saved: "nothing" },
  NOT_VERIFIED: { message: "You are not verified for this room.", action: "Ask to join near the host.", saved: "nothing" },
  NOT_HOST: { message: "Only the host can do that.", action: "Ask the host.", saved: "nothing" },
  NOT_DRIVER: { message: "Only the driver can do that.", action: "Ask the driver.", saved: "nothing" },
  NOT_COPILOT: { message: "You are no longer the co-pilot.", action: "Scan a new QR code from the driver.", saved: "nothing" },
  NOT_ELIGIBLE: { message: "You are not on this round's voter list.", action: "You can vote in the next round.", saved: "nothing" },
  NOT_SOS_AUTHORITY: { message: "Only the sender or the host can end this SOS.", action: "Use Seen or I Will Help instead.", saved: "nothing" },
  ROOM_NOT_FOUND: { message: "This room does not exist or has ended.", action: "Check the code or create a new room.", saved: "nothing" },
  ROUND_NOT_FOUND: { message: "This voting round no longer exists.", action: "Refresh the room.", saved: "nothing" },
  SESSION_NOT_FOUND: { message: "This Co-Pilot session does not exist.", action: "Ask the driver for a new QR code.", saved: "nothing" },
  INCIDENT_NOT_FOUND: { message: "This SOS no longer exists.", action: "Return to the room.", saved: "nothing" },
  ROOM_EXPIRED: { message: "This room has expired.", action: "Create or join another room.", saved: "nothing" },
  INVALID_EXPIRY: { message: "Choose an expiry date in the future (up to one year ahead).", action: "Pick another date.", saved: "nothing" },
  ROOM_ENDED: { message: "This room has ended.", action: "Create or join another room.", saved: "nothing" },
  LOCATION_STALE: { message: "Your location is too old to verify.", action: "Wait for a fresh GPS fix outdoors, then retry.", saved: "nothing" },
  LOCATION_INACCURATE: { message: "Your location is not accurate enough (needs 50 m or better).", action: "Move to open sky or enable precise location, then retry.", saved: "nothing" },
  HOST_LOCATION_UNAVAILABLE: { message: "The host's location is not fresh enough to verify distance.", action: "Ask the host to keep the room page open with location sharing on, then retry.", saved: "nothing" },
  TOO_FAR: { message: "You are more than 100 m from the host.", action: "Move closer to the host and retry.", saved: "nothing" },
  LINKS_DISABLED: { message: "Link access is disabled for this room.", action: "Ask the host for the room code.", saved: "nothing" },
  ROUND_BUSY: { message: "Another vote is already in progress.", action: "Wait for the current round to finish.", saved: "nothing" },
  VOTE_FINAL: { message: "You already voted. Your first vote is final.", action: "Wait for the result.", saved: "partial" },
  ROUND_CLOSED: { message: "Voting has closed for this round.", action: "See the result in the room.", saved: "nothing" },
  NOT_AWAITING_HOST: { message: "This round no longer needs a host decision.", action: "See the result in the room.", saved: "nothing" },
  ROUTE_ALREADY_SET: { message: "The first route is already set. Changes now need a vote.", action: "Propose a change instead.", saved: "nothing" },
  ROUTE_NOT_SET: { message: "The host has not set the first route yet.", action: "Wait for the host to set a destination.", saved: "nothing" },
  ROUTE_OBSOLETE: { message: "The shared route changed since this was approved.", action: "Propose the change again if still needed.", saved: "nothing" },
  APPLY_NOT_RETRYABLE: { message: "This route change cannot be retried.", action: "Refresh the room.", saved: "nothing" },
  SLOT_OCCUPIED: { message: "Another co-pilot already joined.", action: "Ask the driver to remove them first.", saved: "nothing" },
  TOKEN_INVALID: { message: "This QR code is used or no longer valid.", action: "Ask the driver to show the current QR code.", saved: "nothing" },
  SESSION_ENDED: { message: "This Co-Pilot session has ended.", action: "Ask the driver to start a new one.", saved: "nothing" },
  ROUTE_CHANGED: { message: "The route was changed by someone else a moment ago.", action: "Check the updated route, then make your change again if still needed.", saved: "nothing" },
  DRIVER_LOCATION_UNAVAILABLE: { message: "The driver's location is not fresh enough to plan from. The current route was kept.", action: "Ask the driver to keep the Co-Pilot screen open with GPS on, then retry.", saved: "nothing" },
  SOS_NOT_ACTIVE: { message: "This SOS has already ended.", action: "The current status is shown.", saved: "nothing" },
  CONFIRMATION_REQUIRED: { message: "Ending another member's SOS needs confirmation.", action: "Confirm to end it.", saved: "nothing" },
  PLACE_UNRESOLVED: { message: "That place could not be verified with Google Places.", action: "Search again and pick a listed place.", saved: "nothing" },
  VOICE_DISABLED: { message: "Walkie Talkie is turned off by the host.", action: "Use buttons and text instead.", saved: "nothing" },
  MUTED_BY_HOST: { message: "The host has muted members.", action: "Ask the host for access when safely stopped.", saved: "nothing" },
  CLIP_INVALID: { message: "The audio clip was rejected (format or size).", action: "Hold to record a shorter clip.", saved: "nothing" },
  CLIP_EXPIRED: { message: "This voice clip has expired.", action: "Ask the sender to repeat.", saved: "nothing" },
  SPOTIFY_NOT_CONNECTED: { message: "Spotify is not connected.", action: "Connect your own Spotify account in Music.", saved: "nothing" },
  SPOTIFY_REAUTH: { message: "Spotify needs you to sign in again.", action: "Reconnect Spotify.", saved: "nothing" },
  SPOTIFY_FORBIDDEN: { message: "Spotify refused this request (account not allowlisted, not Premium, or not permitted).", action: "Use Open your Spotify instead, or ask the app owner to add your account.", saved: "nothing" },
  SPOTIFY_NO_DEVICE: { message: "No active Spotify device found.", action: "Open Spotify on any device, start playing, then retry.", saved: "nothing" },
  INVALID_FIX: { message: "The location reading was invalid.", action: "Retry with location enabled.", saved: "nothing" },
  INVALID_DURATION: { message: "Duration must be 15–120 seconds.", action: "Pick a listed duration.", saved: "nothing" },
  INVALID_CHANGE: { message: "That route change is not valid.", action: "Check the stop list and retry.", saved: "nothing" },
  ROUTE_DATA_INVALID: { message: "The stored route could not be read.", action: "Set the destination again. The previous route was left untouched.", saved: "nothing" },
  SIGNIN_FAILED: { message: "Email/username or password is incorrect.", action: "Check them and retry, or reset your password with your email. If you signed up with Google, use Continue with Google.", saved: "nothing" },
  INVALID_INPUT: { message: "Some input was invalid.", action: "Check the form and retry.", saved: "nothing" },
  RATE_LIMITED: { message: "Too many requests.", action: "Wait a minute and retry.", saved: "nothing" },
  PROVIDER_UNAVAILABLE: { message: "A required service is unavailable right now.", action: "Retry shortly.", saved: "unknown" },
  TRAVEL_MODE_UNSUPPORTED: { message: "Google Routes could not plan this travel mode here.", action: "Try Car instead.", saved: "nothing" },
  INTERNAL: { message: "Something went wrong on the server.", action: "Retry. If it keeps failing, see the setup troubleshooting guide.", saved: "unknown" },
} as const satisfies Record<string, ReasonInfo>;

export type Reason = keyof typeof REASONS;

export function isReason(v: unknown): v is Reason {
  return typeof v === "string" && v in REASONS;
}
