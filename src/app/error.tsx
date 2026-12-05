"use client";
import { Button, Notice } from "@/components/ui";

export default function ErrorBoundary({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="main" className="mx-auto flex max-w-lg flex-col gap-4 p-6">
      {/* A display error can happen after a command already succeeded, so do not claim nothing was saved. */}
      <Notice tone="error" title="This screen could not be displayed">
        Anything you already confirmed may have been saved on the server; it is not undone. Rooms, routes, Co-Pilot sessions and SOS state stay on the server. Try again to reload the latest state.
      </Notice>
      <Button onClick={() => retry()}>Try again</Button>
      <a href="/" className="inline-flex min-h-12 items-center font-semibold text-primary underline">Go home</a>
    </main>
  );
}
