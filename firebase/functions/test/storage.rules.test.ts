// Storage Rules: Walkie Talkie clips go only through the authenticated walkieMedia function (Admin SDK),
// so browsers — members, strangers, signed out — get no direct read/write/list/delete access.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteObject, getBytes, listAll, ref, uploadBytes } from "firebase/storage";
import { afterAll, beforeAll, describe, it } from "vitest";

let env: RulesTestEnvironment;
const clip = "walkie/room123456/clipabc123";
const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-jalanterus",
    storage: { rules: readFileSync(resolve(__dirname, "../../storage.rules"), "utf8"), host: "127.0.0.1", port: 9199 },
  });
  await env.withSecurityRulesDisabled(async (ctx) => { await uploadBytes(ref(ctx.storage(), clip), bytes); });
});
afterAll(async () => env?.cleanup());

describe("storage: no direct client access", () => {
  for (const [who, ctx] of [["signed-in member", () => env.authenticatedContext("mem")], ["signed out", () => env.unauthenticatedContext()]] as const) {
    it(`${who} cannot read, list, upload or delete clips`, async () => {
      const s = ctx().storage();
      await assertFails(getBytes(ref(s, clip)));
      await assertFails(listAll(ref(s, "walkie/room123456")));
      await assertFails(uploadBytes(ref(s, "walkie/room123456/mine"), bytes));
      await assertFails(deleteObject(ref(s, clip)));
    });
  }
});
