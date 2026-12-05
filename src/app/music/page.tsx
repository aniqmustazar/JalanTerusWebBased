"use client";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, Card, EmptyState, ErrorNotice, Notice, Pill, Spinner, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { startSpotifyLogin } from "@/features/music/spotifyAuth";
import { publicEnv } from "@/lib/config/env";
import { toAppError } from "@/lib/errors/appError";
import { spotifyCmd, type SpotifyPlayback, type SpotifyPlaylist } from "@/lib/repositories/commands";

/**
 * Personal music only (MUSIC adaptation): each person uses their own Spotify account and controls only
 * their own playback. No host control, no shared/synchronized playback, no audio relay.
 */
function Music() {
  const [status, setStatus] = useState<{ connected: boolean; displayName?: string | null } | null>(null);
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[] | null>(null);
  const [items, setItems] = useState<{ playlist: SpotifyPlaylist; tracks: Array<{ uri: string; name: string; artists: string }> } | null>(null);
  const [playback, setPlayback] = useState<SpotifyPlayback | null>(null);
  const cmd = useCommand();
  const load = useCommand();

  const refresh = useCallback(async () => {
    const s = await load.run(() => spotifyCmd.status());
    if (!s) return;
    setStatus(s);
    if (s.connected) {
      const [pl, pb] = await Promise.allSettled([spotifyCmd.playlists(), spotifyCmd.playback()]);
      if (pl.status === "fulfilled") setPlaylists(pl.value.playlists); else load.setError(toAppError(pl.reason));
      if (pb.status === "fulfilled") setPlayback(pb.value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function control(op: "play" | "pause" | "next" | "previous", p: { contextUri?: string; trackUri?: string } = {}) {
    const ok = await cmd.run(() => spotifyCmd.control(op, p));
    if (ok) setTimeout(() => void spotifyCmd.playback().then(setPlayback).catch(() => undefined), 800); // show provider-confirmed state, not assumed state
  }

  const handoff = (
    <a href={items?.playlist.url ?? "https://open.spotify.com/"} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-12 items-center justify-center rounded-button border-2 border-primary px-4 font-semibold text-primary">
      Open your Spotify (external playback)
    </a>
  );

  return (
    <AppShell title="My music" subtitle="Your own Spotify — never controlled by the host">
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="Personal music">Music plays in your own Spotify app or device. jalanTerus never shares, synchronises or rebroadcasts music, and the convoy host cannot control it.</Notice>
        {!publicEnv.spotifyClientId ? <Notice tone="wait" title="Spotify is not configured">Set NEXT_PUBLIC_SPOTIFY_CLIENT_ID and the backend SPOTIFY_* values (docs/setup/04-SPOTIFY-AND-WALKIE-TALKIE.md). Everything else in the app works without it.</Notice> : null}
        {load.busy && !status ? <Spinner label="Checking Spotify…" /> : null}
        {load.error ? <ErrorNotice error={load.error} onRetry={refresh} /> : null}

        {status && !status.connected ? (
          <Card>
            <p>Connect your own Spotify account to browse your playlists and control playback on your active device. Development-mode Spotify apps only work for accounts the app owner has added (up to 5), and playback control needs Spotify Premium.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="lg" disabled={!publicEnv.spotifyClientId} onClick={() => startSpotifyLogin().catch((e) => cmd.setError(toAppError(e)))}>Connect Spotify</Button>
              {handoff}
            </div>
          </Card>
        ) : null}

        {status?.connected ? (
          <>
            <Card aria-labelledby="now-h">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="now-h" className="text-heading font-bold">Now on your Spotify</h2>
                <Pill symbol="✓">Connected{status.displayName ? ` as ${status.displayName}` : ""}</Pill>
              </div>
              {playback?.active && playback.track ? (
                <p className="mt-2"><strong>{playback.track.name}</strong> — {playback.track.artists}<br /><span className="text-sm text-secondary">{playback.isPlaying ? "Playing" : "Paused"} on {playback.device ?? "your device"} (as reported by Spotify)</span></p>
              ) : <p className="mt-2 text-secondary">No active Spotify device. Open Spotify on any device and start playing, then refresh.</p>}
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Button size="lg" variant="outline" busy={cmd.busy} onClick={() => control("previous")}>Previous</Button>
                <Button size="lg" busy={cmd.busy} onClick={() => control(playback?.isPlaying ? "pause" : "play")}>{playback?.isPlaying ? "Pause" : "Play"}</Button>
                <Button size="lg" variant="outline" busy={cmd.busy} onClick={() => control("next")}>Next</Button>
                <Button size="lg" variant="ghost" onClick={() => void spotifyCmd.playback().then(setPlayback).catch((e) => cmd.setError(toAppError(e)))}>Refresh</Button>
              </div>
              <div className="mt-3">{handoff}</div>
            </Card>

            <Card aria-labelledby="pl-h">
              <h2 id="pl-h" className="mb-2 text-heading font-bold">Your playlists</h2>
              {playlists === null ? <Spinner label="Loading playlists…" /> : playlists.length === 0 ? <EmptyState title="No playlists found on your account" /> : (
                <ul className="flex flex-col gap-2">
                  {playlists.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-small border border-outline p-2">
                      <span className="font-semibold">{p.name}{p.owner ? <span className="font-normal text-secondary"> · {p.owner}</span> : null}</span>
                      <span className="flex gap-2">
                        <Button variant="outline" busy={cmd.busy} onClick={async () => { const r = await cmd.run(() => spotifyCmd.playlistItems(p.id)); if (r) setItems({ playlist: p, tracks: r.items }); }}>Tracks</Button>
                        <Button busy={cmd.busy} onClick={() => control("play", { contextUri: `spotify:playlist:${p.id}` })}>Play</Button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {items ? (
              <Card aria-labelledby="tr-h">
                <h2 id="tr-h" className="mb-2 text-heading font-bold">{items.playlist.name}</h2>
                {items.tracks.length === 0 ? <EmptyState title="No tracks available">Spotify only lists items for playlists you own or collaborate on.</EmptyState> : (
                  <ol className="flex flex-col gap-1">
                    {items.tracks.map((t) => (
                      <li key={t.uri}><Button variant="ghost" className="w-full justify-start text-left" onClick={() => control("play", { contextUri: `spotify:playlist:${items.playlist.id}`, trackUri: t.uri })}>{t.name} — {t.artists}</Button></li>
                    ))}
                  </ol>
                )}
              </Card>
            ) : null}
            <Button variant="dangerOutline" busy={cmd.busy} onClick={async () => { const r = await cmd.run(() => spotifyCmd.disconnect()); if (r) { setStatus({ connected: false }); setPlaylists(null); setItems(null); setPlayback(null); } }}>Disconnect Spotify</Button>
          </>
        ) : null}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth needVerified={false}><Music /></RequireAuth>;
}
