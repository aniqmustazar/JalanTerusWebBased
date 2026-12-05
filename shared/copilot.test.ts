// Solo → Co-Pilot handoff and Co-Pilot → Solo continuation (owner change, 5 Dec 2026).
import { describe, expect, it } from "vitest";
import { handoffStep, remainingJourney, type Journey } from "./copilotHandoff";
import { buildTrack } from "./guidance";
import type { CopilotRoute, LatLng, Place } from "./types";

const M_PER_DEG = 111_195;
const north = (m: number, eastM = 0): LatLng => ({ lat: 3 + m / M_PER_DEG, lng: 101 + eastM / (M_PER_DEG * Math.cos((3 * Math.PI) / 180)) });
const place = (id: string, at: LatLng): Place => ({ placeId: id, name: id, ...at });
const track = buildTrack({ steps: [] }, Array.from({ length: 31 }, (_, i) => north(i * 100)));
const journey: Journey = { destination: place("UKM", north(3000)), travelMode: "TWO_WHEELER", stops: [place("A", north(800, 20)), place("B", north(1600, 15))] };
const stored = (j: Journey, version = 3): CopilotRoute => ({ ...j, version, polyline: "x", etaSec: 1, distanceM: 1, steps: [], updatedAt: 1 });

describe("remainingJourney", () => {
  it("keeps destination, travel mode and stop order before any progress", () => {
    expect(remainingJourney(journey, track, null)).toEqual(journey);
  });
  it("never restores a completed stop", () => {
    const r = remainingJourney(journey, track, 1000);
    expect(r.stops.map((s) => s.placeId)).toEqual(["B"]);
    expect(r.destination.placeId).toBe("UKM");
    expect(r.travelMode).toBe("TWO_WHEELER");
  });
});

describe("handoffStep", () => {
  it("an empty session gets the journey at version 0", () => {
    expect(handoffStep(null, journey)).toEqual({ kind: "setRoute", baseVersion: 0 });
  });
  it("a repeated/uncertain handoff of the same journey resumes instead of creating or replacing", () => {
    expect(handoffStep(stored(journey), journey)).toEqual({ kind: "resume" });
  });
  it("a different live journey is a conflict (never silently overwritten)", () => {
    for (const other of [
      { ...journey, destination: place("ELSEWHERE", north(500)) },
      { ...journey, stops: journey.stops.slice(1) },
      { ...journey, travelMode: "DRIVE" as const },
    ]) expect(handoffStep(stored(other), journey).kind).toBe("conflict");
  });
});
