import { defineConfig } from "vitest/config";

// `npm test` runs the shared business-rule tests; rules + command tests need the local emulators (`npm run test:emulator`).
export default defineConfig({
  test: {
    include: ["../../shared/**/*.test.ts", "test/**/*.test.ts"],
    exclude: process.env.FIREBASE_DATABASE_EMULATOR_HOST ? [] : ["test/database.rules.test.ts", "test/storage.rules.test.ts", "test/commands.emulator.test.ts", "test/maintenance.emulator.test.ts", "test/copilot.emulator.test.ts"],
    testTimeout: 20_000,
  },
});
