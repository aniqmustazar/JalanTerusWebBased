// The ONE place that maps semantic icon names to served files (A02). Features ask for a key, never a filename.
// To replace an icon: overwrite the file at `src`, or point that single entry at a new file under public/icons/.
// `w`/`h` are the file's intrinsic size; they reserve the aspect ratio so nothing shifts while it loads.
// Supplied owner artwork lives in public/icons/{navigation,convoy,music}; the originals stay untouched in Icon/.

export interface IconAsset {
  src: string;
  w: number;
  h: number;
}

export const ICONS = {
  // Convoy room (supplied artwork)
  shareLocation: { src: "/icons/convoy/share-location.png", w: 512, h: 512 },
  stopLocation: { src: "/icons/convoy/stop-location.png", w: 512, h: 512 },
  copyInvite: { src: "/icons/convoy/copy-link.png", w: 512, h: 512 },
  showRoomCode: { src: "/icons/convoy/room-code.png", w: 512, h: 512 },
  sos: { src: "/icons/convoy/sos.png", w: 512, h: 512 },
  vote: { src: "/icons/convoy/vote.png", w: 512, h: 512 },
  walkie: { src: "/icons/convoy/walkie-talkie.png", w: 512, h: 512 },
  findNearby: { src: "/icons/convoy/radar.png", w: 512, h: 512 },
  // Music (supplied artwork)
  music: { src: "/icons/music/spotify.png", w: 512, h: 512 },
  // Solo / Co-Pilot navigation (supplied artwork; the files show a pilot)
  copilot: { src: "/icons/navigation/copilot.png", w: 512, h: 512 },
  passengerQr: { src: "/icons/navigation/qr.png", w: 512, h: 512 },
  endCopilot: { src: "/icons/navigation/end-copilot.png", w: 2000, h: 2000 },
  // Small app-drawn glyphs (no supplied art for these)
  settings: { src: "/icons/ui/settings.svg", w: 24, h: 24 },
  changeDestination: { src: "/icons/ui/destination.svg", w: 24, h: 24 },
  editStops: { src: "/icons/ui/stops.svg", w: 24, h: 24 },
  members: { src: "/icons/ui/members.svg", w: 24, h: 24 },
  routeChoice: { src: "/icons/ui/route.svg", w: 24, h: 24 },
  // Spoken turn guidance on/off (I2-02)
  voiceOn: { src: "/icons/ui/voice-on.svg", w: 24, h: 24 },
  voiceOff: { src: "/icons/ui/voice-off.svg", w: 24, h: 24 },
  // Floating app navigation (I2-04)
  navHome: { src: "/icons/ui/nav-home.svg", w: 24, h: 24 },
  navConvoy: { src: "/icons/ui/nav-convoy.svg", w: 24, h: 24 },
  navSolo: { src: "/icons/ui/nav-solo.svg", w: 24, h: 24 },
  navCopilot: { src: "/icons/ui/nav-copilot.svg", w: 24, h: 24 },
  navMore: { src: "/icons/ui/nav-more.svg", w: 24, h: 24 },
} as const satisfies Record<string, IconAsset>;

export type IconKey = keyof typeof ICONS;
