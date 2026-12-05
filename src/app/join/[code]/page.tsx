"use client";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ErrorNotice, Notice, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { requestJoinWithFix } from "@/features/rooms/joinFlow";

const KEY = "jt.invite";

/** Reads the invite token from the URL fragment once, removes it from the address bar, keeps it in memory/session only. */
function useInviteToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    const m = /(?:^|[#&])invite=([A-Za-z0-9_-]{32,64})/.exec(window.location.hash);
    if (m) {
      try { sessionStorage.setItem(KEY, m[1]); } catch { /* ignore */ }
      history.replaceState(null, "", window.location.pathname); // token never stays in URL/history/referrer
      setToken(m[1]);
      return;
    }
    try { setToken(sessionStorage.getItem(KEY)); } catch { setToken(null); }
  }, []);
  return token;
}

function JoinByLink() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const token = useInviteToken();
  const cmd = useCommand();
  const code = String(params.code ?? "").toUpperCase();

  async function join() {
    const r = await cmd.run(() => requestJoinWithFix({ via: "link", code, inviteToken: token ?? undefined }));
    if (r) {
      try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
      router.replace(`/room/${r.roomId}`);
    }
  }

  return (
    <AppShell title="Join convoy" subtitle={`Room code ${code}`}>
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="Be near the host">First-time entry needs a fresh, accurate position within 100 m of the host — even with a link. Members already verified for this room rejoin directly.</Notice>
        {!token ? <Notice tone="wait" title="This link has no invite token">You can still try; if links are disabled, ask the host for approval via the room code.</Notice> : null}
        <Button size="lg" busy={cmd.busy} onClick={join}>Share my location once and request to join</Button>
        {cmd.error ? <ErrorNotice error={cmd.error} onRetry={join} /> : null}
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><JoinByLink /></RequireAuth>;
}
