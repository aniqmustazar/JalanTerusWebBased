import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "jalanTerus",
    short_name: "jalanTerus",
    description: "Convoy navigation, votes, Co-Pilot, SOS and Walkie Talkie.",
    start_url: "/",
    display: "standalone",
    background_color: "#F5F8F6",
    theme_color: "#087A68",
    icons: [
      { src: "/icons/brand-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/brand-icon.png", sizes: "256x256", type: "image/png", purpose: "any" },
    ],
  };
}
