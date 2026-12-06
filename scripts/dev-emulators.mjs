// Opt-in local emulator website: `npm run dev:emulators` (add `-- --browser-maps` to allow Google Maps in the browser).
// Needs `npm run emulators` running in firebase/functions. Production .env.local Firebase values are ignored.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const browserMaps = process.argv.includes("--browser-maps");
const env = { ...process.env, NEXT_PUBLIC_USE_FIREBASE_EMULATORS: "true", NEXT_PUBLIC_EMULATOR_BROWSER_MAPS: browserMaps ? "true" : "false" };
console.log("[emulator] Firebase -> 127.0.0.1 emulators (demo-jalanterus). Backend routes are fake; no push, no Spotify.");
console.log(browserMaps
  ? "[emulator] --browser-maps: the map and place search WILL call Google with the browser key from .env.local."
  : "[emulator] Google Maps is OFF in the browser (no provider requests). Add -- --browser-maps to see the map and search places.");
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
spawn(process.execPath, [next, "dev", "--hostname", "127.0.0.1", "--port", "3000"], { stdio: "inherit", env }).on("exit", (c) => process.exit(c ?? 0));
