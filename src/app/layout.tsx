import type { Metadata, Viewport } from "next";
import "@/styles/globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "jalanTerus", template: "%s · jalanTerus" },
  description: "Travel together: shared convoy route, live positions, votes, Co-Pilot, SOS and Walkie Talkie.",
  icons: { icon: "/icons/brand-icon.svg", apple: "/icons/brand-icon.png" },
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  themeColor: "#087A68",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Zoom is never disabled (WCAG reflow / text scaling).
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // All text is English, no i18n yet. Change lang to "ms" (or set it dynamically) when Bahasa Melayu text is added.
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <a href="#main" className="sr-only-focusable absolute left-2 top-2 z-50 rounded-button bg-primary px-4 py-3 text-on-primary">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
