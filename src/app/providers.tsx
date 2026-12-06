"use client";
import type { ReactNode } from "react";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { ActiveRoomProvider } from "@/features/rooms/ActiveRoom";
import { ServiceWorkerRegistrar } from "@/features/notifications/ServiceWorkerRegistrar";
import { EMULATOR_PROJECT, useEmulators } from "@/lib/config/env";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ServiceWorkerRegistrar />
      <ActiveRoomProvider>{children}</ActiveRoomProvider>
      {useEmulators ? (
        <p role="status" className="pointer-events-none fixed top-1 left-1/2 z-50 -translate-x-1/2 rounded-full bg-amber-300 px-3 py-0.5 text-xs font-bold text-ink">
          LOCAL EMULATOR · {EMULATOR_PROJECT} · fake routes, no push
        </p>
      ) : null}
    </AuthProvider>
  );
}
