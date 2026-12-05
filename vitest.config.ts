import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Website-side unit tests (`npm run test:web`) and shared tests (`npm run test:shared`). Same path aliases as tsconfig.
export default defineConfig({
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: { include: ["shared/**/*.test.ts", "src/**/*.test.ts"] },
});
