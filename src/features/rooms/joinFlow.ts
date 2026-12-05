"use client";
import { getAccurateFix } from "@/features/locations/geo";
import { roomsCmd } from "@/lib/repositories/commands";

/** Takes a fresh fix immediately before the request so its age is honest (ROOM-10). */
export async function requestJoinWithFix(p: { via: "discovery" | "code" | "link"; roomId?: string; code?: string; inviteToken?: string }) {
  const { fix } = await getAccurateFix();
  return roomsCmd.requestJoin({ ...p, fix });
}

export function newRequestId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
