// I2-02 announcement policy (pure). Not executed in this round (owner's backend-only check policy).
import { describe, expect, it } from "vitest";
import type { NavView } from "@shared/guidance";
import { bandFor, nextAnnouncement, plainInstruction, spokenDistance } from "./voiceGuidance";

const view = (distanceM: number, stepIndex = 3, status: NavView["status"] = "tracking"): NavView =>
  ({ status, accuracyM: 5, alongM: 0, remainingM: 5000, stepIndex, next: { maneuver: "TURN_LEFT", instruction: "Turn <b>left</b> onto Jalan Ampang", distanceM } });

describe("voice guidance", () => {
  it("speaks each manoeuvre once per band, nearest band wins, never re-speaks farther bands", () => {
    const said = new Set<string>();
    expect(nextAnnouncement(view(2000), said, "X", false)).toBeNull();
    const far = nextAnnouncement(view(900), said, "X", false)!;
    expect(far.text).toBe("In 900 metres, Turn left onto Jalan Ampang.");
    said.add(far.key);
    expect(nextAnnouncement(view(850), said, "X", false)).toBeNull();
    const near = nextAnnouncement(view(40), said, "X", false)!;
    expect(near.text).toBe("Turn left onto Jalan Ampang.");
    said.add(near.key);
    expect(nextAnnouncement(view(250), said, "X", false)).toBeNull(); // GPS jitter back out: no replay
  });
  it("announces arrival once and stays quiet off-route", () => {
    const said = new Set<string>();
    expect(nextAnnouncement(view(100, 3, "offRoute"), said, "X", false)).toBeNull();
    const a = nextAnnouncement(view(0, 9, "arrived"), said, "KLCC", false)!;
    expect(a.text).toBe("You have arrived at KLCC.");
    said.add(a.key);
    expect(nextAnnouncement(view(0, 9, "arrived"), said, "KLCC", false)).toBeNull();
  });
  it("formats", () => {
    expect(bandFor(1200)).toBeNull();
    expect(spokenDistance(1000)).toBe("1 kilometre");
    expect(spokenDistance(240)).toBe("250 metres");
    expect(plainInstruction("Keep <b>right</b>&nbsp;at the fork")).toBe("Keep right at the fork");
  });
});
