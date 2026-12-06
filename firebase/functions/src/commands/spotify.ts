// Personal Spotify only (MUSIC adaptation). Tokens are owner-bound, stored at privateSpotify/{uid}
// (no client read/write), and used only through this allowlisted command set — never a generic proxy.
// Host status grants nothing here: every action acts on the caller's own Spotify account.
import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { callableOpts, db, EMULATOR, now } from "../core/admin";
import { fail, logSafe, wrapUnexpected } from "../core/errors";
import { requireAuth } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { parse } from "../core/schemas";

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID ?? "";
const REDIRECTS = (process.env.SPOTIFY_REDIRECT_URIS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1";
const SPOTIFY_ID = z.string().regex(/^[A-Za-z0-9]{22}$/);

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("exchange"), code: z.string().min(10).max(1000), codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/), redirectUri: z.string().url() }),
  z.object({ action: z.literal("status") }),
  z.object({ action: z.literal("disconnect") }),
  z.object({ action: z.literal("playlists") }),
  z.object({ action: z.literal("playlistItems"), playlistId: SPOTIFY_ID }),
  z.object({ action: z.literal("playback") }),
  z.object({
    action: z.literal("control"),
    op: z.enum(["play", "pause", "next", "previous"]),
    contextUri: z.string().regex(/^spotify:playlist:[A-Za-z0-9]{22}$/).optional(),
    trackUri: z.string().regex(/^spotify:track:[A-Za-z0-9]{22}$/).optional(),
  }),
]);

interface Stored { refreshToken: string; accessToken: string; expiresAt: number; scope: string; connectedAt: number }

async function tokenRequest(params: Record<string, string>) {
  if (EMULATOR) fail("PROVIDER_UNAVAILABLE", { provider: "spotify", emulator: true }); // local emulator: no Spotify calls
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch { fail("PROVIDER_UNAVAILABLE", { provider: "spotify" }); }
  if (res.status === 400) fail("SPOTIFY_REAUTH"); // invalid_grant, bad verifier, revoked
  if (!res.ok) fail("PROVIDER_UNAVAILABLE", { provider: "spotify", status: res.status });
  return (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

async function accessToken(uid: string): Promise<string> {
  const ref = db().ref(`privateSpotify/${uid}`);
  const s = (await ref.get()).val() as Stored | null;
  if (!s) fail("SPOTIFY_NOT_CONNECTED");
  if (s.expiresAt - 60_000 > now()) return s.accessToken;
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: s.refreshToken, client_id: CLIENT_ID });
    // Refresh responses may rotate the refresh token; keep the old one only if none is returned.
    await ref.update({ accessToken: t.access_token, refreshToken: t.refresh_token ?? s.refreshToken, expiresAt: now() + t.expires_in * 1000 });
    return t.access_token;
  } catch (e) {
    if ((e as { details?: { reason?: string } }).details?.reason === "SPOTIFY_REAUTH") await ref.remove();
    throw e;
  }
}

async function api(uid: string, path: string, init: RequestInit = {}): Promise<unknown> {
  if (EMULATOR) fail("PROVIDER_UNAVAILABLE", { provider: "spotify", emulator: true });
  const token = await accessToken(uid);
  let res: Response;
  try {
    res = await fetch(API + path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000) });
  } catch { fail("PROVIDER_UNAVAILABLE", { provider: "spotify" }); }
  if (res.status === 204 || res.status === 202) return null;
  if (res.status === 401) fail("SPOTIFY_REAUTH");
  if (res.status === 403) fail("SPOTIFY_FORBIDDEN");
  if (res.status === 404) fail("SPOTIFY_NO_DEVICE");
  if (res.status === 429) fail("RATE_LIMITED", { provider: "spotify" });
  if (!res.ok) fail("PROVIDER_UNAVAILABLE", { provider: "spotify", status: res.status });
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

type Img = { url: string }[] | null | undefined;
const img = (images: Img) => images?.[0]?.url ?? null;

export const spotify = onCall(callableOpts, async (req) => {
  try {
    const { uid } = requireAuth(req);
    const input = parse(Input, req.data);
    await rateLimit("spotify", uid);
    if (!CLIENT_ID) fail("PROVIDER_UNAVAILABLE", { provider: "spotify", config: "SPOTIFY_CLIENT_ID missing" });

    switch (input.action) {
      case "exchange": {
        if (!REDIRECTS.includes(input.redirectUri)) fail("INVALID_INPUT"); // exact-match allowlist
        const t = await tokenRequest({ grant_type: "authorization_code", code: input.code, redirect_uri: input.redirectUri, client_id: CLIENT_ID, code_verifier: input.codeVerifier });
        if (!t.refresh_token) fail("SPOTIFY_REAUTH");
        await db().ref(`privateSpotify/${uid}`).set({ refreshToken: t.refresh_token, accessToken: t.access_token, expiresAt: now() + t.expires_in * 1000, scope: t.scope ?? "", connectedAt: now() } satisfies Stored);
        logSafe("spotify_connected", { uid });
        return { connected: true };
      }
      case "status": {
        const s = (await db().ref(`privateSpotify/${uid}`).get()).val() as Stored | null;
        if (!s) return { connected: false };
        const me = (await api(uid, "/me")) as { display_name?: string } | null;
        return { connected: true, displayName: me?.display_name ?? null };
      }
      case "disconnect": {
        await db().ref(`privateSpotify/${uid}`).remove();
        return { connected: false };
      }
      case "playlists": {
        const data = (await api(uid, "/me/playlists?limit=30")) as { items?: Array<{ id: string; name: string; images?: Img; external_urls?: { spotify?: string }; owner?: { display_name?: string } }> } | null;
        return {
          playlists: (data?.items ?? []).filter(Boolean).map((p) => ({ id: p.id, name: p.name, image: img(p.images), url: p.external_urls?.spotify ?? null, owner: p.owner?.display_name ?? null })),
        };
      }
      case "playlistItems": {
        // Feb 2026 API: /items, available only for playlists the user owns or collaborates on.
        const data = (await api(uid, `/playlists/${input.playlistId}/items?limit=50`)) as { items?: Array<{ item?: { uri?: string; name?: string; type?: string; artists?: { name: string }[] } | null }> } | null;
        return {
          items: (data?.items ?? []).map((i) => i.item).filter((t): t is NonNullable<typeof t> => !!t?.uri && t.type === "track")
            .map((t) => ({ uri: t.uri!, name: t.name ?? "Unknown", artists: (t.artists ?? []).map((a) => a.name).join(", ") })),
        };
      }
      case "playback": {
        const p = (await api(uid, "/me/player")) as { is_playing?: boolean; device?: { name?: string; type?: string }; item?: { name?: string; artists?: { name: string }[]; album?: { images?: Img } } } | null;
        if (!p) return { active: false };
        return {
          active: true, isPlaying: !!p.is_playing, device: p.device?.name ?? null,
          track: p.item ? { name: p.item.name ?? "", artists: (p.item.artists ?? []).map((a) => a.name).join(", "), image: img(p.item.album?.images) } : null,
        };
      }
      case "control": {
        // Start/resume requires Spotify Premium and an active device; errors are reported, never faked.
        if (input.op === "play") {
          const body = input.contextUri ? { context_uri: input.contextUri, ...(input.trackUri ? { offset: { uri: input.trackUri } } : {}) } : input.trackUri ? { uris: [input.trackUri] } : undefined;
          await api(uid, "/me/player/play", { method: "PUT", body: body ? JSON.stringify(body) : undefined });
        } else if (input.op === "pause") await api(uid, "/me/player/pause", { method: "PUT" });
        else if (input.op === "next") await api(uid, "/me/player/next", { method: "POST" });
        else await api(uid, "/me/player/previous", { method: "POST" });
        return { accepted: true }; // Spotify accepted the command; the UI re-reads playback for the actual state
      }
    }
  } catch (e) { wrapUnexpected(e); }
});
