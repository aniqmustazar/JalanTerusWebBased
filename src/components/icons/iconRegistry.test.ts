// A02: every registered icon must exist as a served file with the declared intrinsic size (missing art fails here, not at runtime).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ICONS } from "./iconRegistry";

const pub = (src: string) => resolve(__dirname, "../../../public", `.${src}`);

describe("icon registry", () => {
  it.each(Object.entries(ICONS))("%s exists with its declared size", (_key, a) => {
    const buf = readFileSync(pub(a.src));
    if (a.src.endsWith(".png")) {
      expect(buf.subarray(1, 4).toString()).toBe("PNG");
      expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([a.w, a.h]);
    } else {
      expect(buf.toString()).toContain(`viewBox="0 0 ${a.w} ${a.h}"`);
    }
  });
  it("covers every supplied control", () => {
    for (const k of ["shareLocation", "stopLocation", "copyInvite", "showRoomCode", "sos", "vote", "walkie", "music", "copilot", "passengerQr", "endCopilot"]) {
      expect(ICONS).toHaveProperty(k);
    }
  });
});
