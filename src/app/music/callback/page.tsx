"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ErrorNotice, Notice, Spinner } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { consumePkce, spotifyRedirectUri } from "@/features/music/spotifyAuth";
import { toAppError, type AppError } from "@/lib/errors/appError";
import { spotifyCmd } from "@/lib/repositories/commands";

function Callback() {
  const router = useRouter();
  const ran = useRef(false);
  const [error, setError] = useState<AppError | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const q = new URLSearchParams(window.location.search);
    const code = q.get("code"), state = q.get("state"), err = q.get("error");
    history.replaceState(null, "", "/music/callback"); // keep the auth code out of history
    const verifier = consumePkce(state);
    if (err) { setDenied(true); return; }
    if (!code || !verifier) { setError({ code: "SPOTIFY_STATE", message: "Spotify sign-in could not be verified (expired or reused link).", action: "Start Connect Spotify again.", saved: "nothing" }); return; }
    spotifyCmd.exchange(code, verifier, spotifyRedirectUri()).then(() => router.replace("/music")).catch((e) => setError(toAppError(e)));
  }, [router]);

  return (
    <AppShell title="Connecting Spotify">
      {denied ? <Notice tone="info" title="Spotify access was not granted">Nothing was connected. <Link className="underline" href="/music">Back to music</Link></Notice>
        : error ? <ErrorNotice error={error} /> : <Spinner label="Finishing Spotify sign-in…" />}
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth needVerified={false}><Callback /></RequireAuth>;
}
