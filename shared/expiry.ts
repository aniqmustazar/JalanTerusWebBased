// Room expiry dates (R02). A chosen calendar date D means 00:00 at the START of D in Asia/Kuala_Lumpur.
// Malaysia has no daylight saving, so MYT is a fixed UTC+8 offset. Dates travel as ISO "YYYY-MM-DD" strings,
// never as locale text such as "07/12/2026".

export const ROOM_TIMEZONE = "Asia/Kuala_Lumpur";
const MYT_OFFSET_MS = 8 * 60 * 60_000;
/** ENGINEERING DEFAULT: furthest expiry a new room may choose. */
export const MAX_EXPIRY_DAYS = 365;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** UTC milliseconds of 00:00 MYT on isoDate, or null for anything that is not a real calendar date. */
export function mytMidnightUtc(isoDate: string): number | null {
  const m = ISO_DATE.exec(isoDate);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const utc = Date.UTC(y, mo - 1, d);
  const back = new Date(utc);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return utc - MYT_OFFSET_MS;
}

/** The MYT calendar date ("YYYY-MM-DD") containing the instant ms. */
export function mytDateOf(ms: number): string {
  return new Date(ms + MYT_OFFSET_MS).toISOString().slice(0, 10);
}

/** isoDate plus n days (pure calendar arithmetic). */
export function addDays(isoDate: string, n: number): string {
  const t = mytMidnightUtc(isoDate);
  return t === null ? isoDate : mytDateOf(t + n * 86_400_000);
}

/** "7 Dec 2026, 12:00 AM (MYT)" — the same text on every device, whatever its own timezone. */
export function formatExpiry(isoDate: string): string {
  const m = ISO_DATE.exec(isoDate);
  if (!m) return isoDate;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}, 12:00 AM (MYT)`;
}

export type ExpiryCheck = { ok: true; expiresAt: number } | { ok: false };

/** Server + client rule: a real date whose MYT midnight is still in the future, at most MAX_EXPIRY_DAYS ahead. */
export function validateExpiryDate(isoDate: string, now: number): ExpiryCheck {
  const t = mytMidnightUtc(isoDate);
  if (t === null || t <= now || t > now + MAX_EXPIRY_DAYS * 86_400_000) return { ok: false };
  return { ok: true, expiresAt: t };
}

/** Expired at or after the stored deadline. Rooms without one (created before R02) never expire this way. */
export const isExpired = (meta: { expiresAt?: number | null } | null | undefined, now: number) =>
  typeof meta?.expiresAt === "number" && now >= meta.expiresAt;
