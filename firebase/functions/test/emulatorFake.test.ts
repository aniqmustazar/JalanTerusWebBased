import { describe, expect, it } from "vitest";
import { decodePolyline } from "../../../shared/geo";
import { fakePlace, fakeRoute } from "../src/providers/emulatorFake";

describe("emulator fake providers", () => {
  it("places are deterministic per id", () => {
    expect(fakePlace("ChIJabc123")).toEqual(fakePlace("ChIJabc123"));
    expect(fakePlace("ChIJabc123")).not.toEqual(fakePlace("ChIJabc124"));
  });
  it("route polyline decodes to origin -> stops -> destination, one step per segment", () => {
    const o = { lat: 3.139, lng: 101.687 };
    const r = fakeRoute(o, { placeId: "ChIJdest_abc123" }, [{ placeId: "ChIJstop_xyz12" }], "DRIVE");
    const pts = decodePolyline(r.polyline);
    const want = [o, fakePlace("ChIJstop_xyz12"), fakePlace("ChIJdest_abc123")];
    expect(pts).toHaveLength(3);
    pts.forEach((p, i) => { expect(p.lat).toBeCloseTo(want[i].lat, 4); expect(p.lng).toBeCloseTo(want[i].lng, 4); });
    expect(r.steps).toHaveLength(2);
    expect(r.distanceM).toBe(r.steps[0].distanceM + r.steps[1].distanceM);
  });
});
