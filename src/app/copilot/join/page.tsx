"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Button, ErrorNotice, Notice, Spinner, useCommand } from "@/components/ui";
import { RequireAuth } from "@/features/auth/RequireAuth";
import { parseCopilotHash, parseCopilotLink, QrScanner } from "@/features/copilot/QrScanner";
import { copilotCmd } from "@/lib/repositories/commands";

function Join() {
  const router = useRouter();
  const cmd = useCommand();
  // The camera opens straight away, except when this page was opened from a QR link (that one is claimed below).
  const [scanning, setScanning] = useState(() => typeof window !== "undefined" && !parseCopilotHash(window.location.hash));
  const [badQr, setBadQr] = useState(false);

  const claim = useCallback(async (sessionId: string, token: string) => {
    const r = await cmd.run(() => copilotCmd.join(sessionId, token));
    if (r) router.replace(`/copilot/${r.sessionId}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  // Opened from the phone camera: read the fragment once, then remove the token from the address bar/history.
  useEffect(() => {
    const parsed = parseCopilotHash(window.location.hash);
    if (!parsed) return;
    history.replaceState(null, "", "/copilot/join");
    void claim(parsed.sessionId, parsed.token);
  }, [claim]);

  const onScan = useCallback((text: string) => {
    setScanning(false);
    const parsed = parseCopilotLink(text, window.location.origin);
    if (!parsed) { setBadQr(true); return; }
    setBadQr(false);
    void claim(parsed.sessionId, parsed.token);
  }, [claim]);

  return (
    <AppShell title="Join as co-pilot" subtitle="Scan the driver's QR code">
      <div className="flex flex-col gap-4">
        <Notice tone="info" title="One passenger per session">The QR works once. If someone already joined, ask the driver to remove them first. Convoy room membership does not give Co-Pilot access.</Notice>
        {cmd.busy ? <Spinner label="Joining…" /> : null}
        {scanning ? <QrScanner onResult={onScan} /> : <Button size="lg" onClick={() => setScanning(true)}>Scan QR with camera</Button>}
        {scanning ? <Button variant="outline" onClick={() => { setScanning(false); router.push("/copilot"); }}>Stop camera</Button> : null}
        {badQr ? <Notice tone="error" title="That QR code is not a jalanTerus Co-Pilot code for this website" /> : null}
        {cmd.error ? <ErrorNotice error={cmd.error} /> : null}
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <RequireAuth><Join /></RequireAuth>;
}
