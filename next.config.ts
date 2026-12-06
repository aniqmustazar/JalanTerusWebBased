import type { NextConfig } from "next";

// Security headers for every page. Tokens live in URL fragments, which browsers never send in Referer,
// but we still keep referrers minimal.
const securityHeaders = [
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  // Camera (QR scan), microphone (Walkie Talkie, voice commands), geolocation: same-origin only.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self), screen-wake-lock=(self)" },
];

const nextConfig: NextConfig = {
  // Emulator dev builds never share a build cache with production-config builds.
  distDir: process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" ? ".next-emulator" : ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The single service worker must never be cached by the HTTP cache.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      // Private, per-user pages must not be stored by shared caches.
      ...["/room/:path*", "/copilot/:path*", "/settings", "/music/:path*"].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "private, no-store" }],
      })),
    ];
  },
};

export default nextConfig;
