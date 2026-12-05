import { describe, expect, it } from "vitest";
import { mapLimit } from "../src/core/pool";

const tick = () => new Promise((r) => setTimeout(r, 1));

describe("mapLimit", () => {
  it("never exceeds the limit, runs every item and keeps result order", async () => {
    let active = 0, peak = 0;
    const out = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => { active++; peak = Math.max(peak, active); await tick(); active--; return n * 2; });
    expect(peak).toBe(3);
    expect(out).toEqual([10, 2, 8, 4, 6, 12, 14]);
  });
  it("rethrows the first error only after every item has run", async () => {
    const ran: number[] = [];
    await expect(mapLimit([1, 2, 3, 4], 2, async (n) => { await tick(); ran.push(n); if (n === 2) throw new Error("boom"); return n; })).rejects.toThrow("boom");
    expect(ran.sort()).toEqual([1, 2, 3, 4]);
  });
  it("handles an empty list", async () => {
    expect(await mapLimit([], 4, async () => 1)).toEqual([]);
  });
});
