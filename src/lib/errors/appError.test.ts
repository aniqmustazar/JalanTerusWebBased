// Error normalization regressions (Create Room showed UNKNOWN for location errors).
import { FirebaseError } from "firebase/app";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inaccurateError } from "@/features/locations/geo";
import { ConfigError } from "@/lib/firebase/client";
import { clientError, toAppError } from "./appError";

afterEach(() => vi.unstubAllGlobals());

describe("already-normalized errors survive toAppError", () => {
  it("LOCATION_INACCURATE keeps the measured accuracy, requirement, action and saved status", () => {
    const e = toAppError(inaccurateError(117));
    expect(e.code).toBe("LOCATION_INACCURATE");
    expect(e.message).toContain("±117 m");
    expect(e.message).toContain("±50 m");
    expect(e.action).toMatch(/precise location/);
    expect(e.saved).toBe("nothing");
  });
  it("client GEO_TIMEOUT / GEO_UNSUPPORTED keep their codes", () => {
    expect(toAppError(clientError("GEO_TIMEOUT")).code).toBe("GEO_TIMEOUT");
    expect(toAppError(clientError("GEO_UNSUPPORTED"))).toMatchObject({ code: "GEO_UNSUPPORTED", saved: "nothing" });
  });
  it("repeated normalization is stable", () => {
    const once = toAppError(inaccurateError(117));
    expect(toAppError(toAppError(once))).toBe(once);
    const be = toAppError(Object.assign(new FirebaseError("functions/failed-precondition", "x"), { details: { reason: "TOO_FAR" } }));
    expect(be.code).toBe("TOO_FAR");
    expect(toAppError(be)).toBe(be);
  });
});

describe("untrusted values fall back safely", () => {
  it("look-alike objects are not trusted (no raw text reaches the UI)", () => {
    const fake = { code: "LOCATION_INACCURATE", message: "<raw provider body>", action: "x", saved: "nothing" };
    expect(toAppError(fake)).toMatchObject({ code: "UNKNOWN", saved: "unknown" });
    expect(toAppError(fake).message).not.toContain("raw");
  });
  it("null, strings, numbers and plain errors → UNKNOWN", () => {
    for (const v of [null, undefined, "boom", 42, new Error("secret")]) {
      const e = toAppError(v);
      expect(e.code).toBe("UNKNOWN");
      expect(e.saved).toBe("unknown");
      expect(JSON.stringify(e)).not.toContain("secret");
    }
  });
  it("objects with a numeric code are not mistaken for geolocation errors", () => {
    expect(toAppError({ code: 1, message: "PERMISSION_DENIED" }).code).toBe("UNKNOWN");
  });
});

describe("existing mappings still work", () => {
  it("native geolocation errors", () => {
    class GeolocationPositionError { constructor(public code: number) {} }
    vi.stubGlobal("GeolocationPositionError", GeolocationPositionError);
    expect(toAppError(new GeolocationPositionError(1)).code).toBe("GEO_DENIED");
    expect(toAppError(new GeolocationPositionError(2)).code).toBe("GEO_UNAVAILABLE");
    expect(toAppError(new GeolocationPositionError(3)).code).toBe("GEO_TIMEOUT");
  });
  it("backend reasons, network, auth, deployment, config", () => {
    expect(toAppError(Object.assign(new FirebaseError("functions/failed-precondition", "x"), { details: { reason: "TOO_FAR" } })).code).toBe("TOO_FAR");
    expect(toAppError(new FirebaseError("functions/unavailable", "x"))).toMatchObject({ code: "NETWORK", saved: "unknown", uncertain: true });
    expect(toAppError(new FirebaseError("functions/deadline-exceeded", "x")).uncertain).toBe(true);
    expect(toAppError(new FirebaseError("auth/popup-blocked", "x")).code).toBe("AUTH_POPUP_BLOCKED");
    expect(toAppError(new FirebaseError("functions/not-found", "x")).code).toBe("FUNCTION_NOT_DEPLOYED");
    expect(toAppError(new TypeError("Failed to fetch")).code).toBe("NETWORK");
    expect(toAppError({ reason: "ROOM_ENDED" }).code).toBe("ROOM_ENDED");
    expect(toAppError(new ConfigError(["NEXT_PUBLIC_X"]))).toMatchObject({ code: "CONFIG_MISSING", details: "NEXT_PUBLIC_X" });
  });
  it("a reason this client does not know (older backend) stays visible, never a bare UNKNOWN", () => {
    const e = toAppError(Object.assign(new FirebaseError("functions/invalid-argument", "x"), { details: { reason: "INVALID_MODE" } }));
    expect(e).toMatchObject({ code: "BACKEND_VERSION", details: "functions/invalid-argument · INVALID_MODE" });
    expect(toAppError(Object.assign(new FirebaseError("functions/internal", "x"), { details: { reason: "<b>raw</b>" } })).code).toBe("UNKNOWN");
  });
});
