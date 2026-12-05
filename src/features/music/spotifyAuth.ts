"use client";
// Spotify Authorization Code with PKCE. The verifier and state live in sessionStorage only for the
// few seconds of the redirect round-trip and are deleted on return (single use). Tokens are exchanged
// and kept by the backend (privateSpotify/{uid}); the browser never stores Spotify tokens.
import { publicEnv } from "@/lib/config/env";

const KEY = "jt.spotifyPkce";
export const SPOTIFY_SCOPES = ["playlist-read-private", "playlist-read-collaborative", "user-read-playback-state", "user-modify-playback-state"];

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export function spotifyRedirectUri(): string {
  // Spotify requires an exact match; locally use http://127.0.0.1:3000 (not "localhost").
  return `${window.location.origin}/music/callback`;
}

export async function startSpotifyLogin(): Promise<void> {
  if (!publicEnv.spotifyClientId) throw new Error("NEXT_PUBLIC_SPOTIFY_CLIENT_ID missing");
  const verifier = random(64).slice(0, 96); // 43–128 chars of [A-Za-z0-9-_]
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = random(24);
  sessionStorage.setItem(KEY, JSON.stringify({ verifier, state, at: Date.now() }));
  const p = new URLSearchParams({
    response_type: "code", client_id: publicEnv.spotifyClientId, scope: SPOTIFY_SCOPES.join(" "),
    redirect_uri: spotifyRedirectUri(), state, code_challenge_method: "S256", code_challenge: challenge,
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${p.toString()}`);
}

/** Validates single-use state (≤10 minutes old) and returns the verifier; always clears stored values. */
export function consumePkce(state: string | null): string | null {
  let saved: { verifier: string; state: string; at: number } | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { saved = null; }
  sessionStorage.removeItem(KEY);
  if (!saved || !state || saved.state !== state || Date.now() - saved.at > 10 * 60_000) return null;
  return saved.verifier;
}
