// Manoeuvre arrows from Google Routes structured `maneuver` types. Unknown/absent types get a neutral "continue" arrow.

type Shape = { angle: number } | { uturn: "left" | "right" } | { roundabout: "left" | "right" } | "arrive" | "ferry" | "generic";

const SHAPES: Record<string, Shape> = {
  DEPART: { angle: 0 }, STRAIGHT: { angle: 0 }, NAME_CHANGE: { angle: 0 },
  TURN_SLIGHT_LEFT: { angle: -45 }, TURN_LEFT: { angle: -90 }, TURN_SHARP_LEFT: { angle: -135 },
  TURN_SLIGHT_RIGHT: { angle: 45 }, TURN_RIGHT: { angle: 90 }, TURN_SHARP_RIGHT: { angle: 135 },
  RAMP_LEFT: { angle: -35 }, RAMP_RIGHT: { angle: 35 }, FORK_LEFT: { angle: -30 }, FORK_RIGHT: { angle: 30 }, MERGE: { angle: 20 },
  UTURN_LEFT: { uturn: "left" }, UTURN_RIGHT: { uturn: "right" },
  ROUNDABOUT_LEFT: { roundabout: "left" }, ROUNDABOUT_RIGHT: { roundabout: "right" },
  FERRY: "ferry", FERRY_TRAIN: "ferry",
};

const WORDS: Record<string, string> = {
  DEPART: "Start", STRAIGHT: "Continue straight", NAME_CHANGE: "Continue",
  TURN_SLIGHT_LEFT: "Slight left", TURN_LEFT: "Turn left", TURN_SHARP_LEFT: "Sharp left",
  TURN_SLIGHT_RIGHT: "Slight right", TURN_RIGHT: "Turn right", TURN_SHARP_RIGHT: "Sharp right",
  RAMP_LEFT: "Take the ramp on the left", RAMP_RIGHT: "Take the ramp on the right", FORK_LEFT: "Keep left", FORK_RIGHT: "Keep right",
  MERGE: "Merge", UTURN_LEFT: "Make a U-turn", UTURN_RIGHT: "Make a U-turn",
  ROUNDABOUT_LEFT: "Enter the roundabout", ROUNDABOUT_RIGHT: "Enter the roundabout", FERRY: "Take the ferry", FERRY_TRAIN: "Take the train ferry",
};

/** Short spoken/visible verb for a manoeuvre; "Continue" for unknown types. */
export const maneuverWords = (m: string | undefined | "ARRIVE") => (m === "ARRIVE" ? "Arrive" : (m && WORDS[m]) || "Continue");

export function ManeuverIcon({ maneuver, className = "size-14" }: { maneuver?: string | "ARRIVE"; className?: string }) {
  const shape: Shape = maneuver === "ARRIVE" ? "arrive" : (maneuver && SHAPES[maneuver]) || "generic";
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 3.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  let body;
  if (shape === "arrive") {
    body = <><path d="M9 28V5" {...common} /><path d="M9 6h14l-3 5 3 5H9" {...common} fill="currentColor" /></>;
  } else if (shape === "ferry") {
    body = <><path d="M5 20h22l-3 6H8z" {...common} /><path d="M10 20v-7h12v7M16 13V7" {...common} /></>;
  } else if (shape === "generic") {
    body = <><path d="M16 28V8" {...common} /><path d="M9 14l7-7 7 7" {...common} /></>;
  } else if ("uturn" in shape) {
    const flip = shape.uturn === "right" ? "scale(-1 1) translate(-32 0)" : undefined;
    body = <g transform={flip}><path d="M21 28V13a6 6 0 0 0-12 0v8" {...common} /><path d="M4 16l5 6 5-6" {...common} /></g>;
  } else if ("roundabout" in shape) {
    const flip = shape.roundabout === "left" ? "scale(-1 1) translate(-32 0)" : undefined;
    body = <g transform={flip}><circle cx="16" cy="13" r="5.5" {...common} /><path d="M16 29v-10.5M21 9l5-4" {...common} /><path d="M20 4.5h6.5V11" {...common} /></g>;
  } else {
    // Stem up from the bottom, then bend by `angle` (negative = left).
    const a = (shape.angle * Math.PI) / 180;
    const ex = 16 + 11 * Math.sin(a), ey = 13 - 11 * Math.cos(a);
    const h = (d: number) => [ex - 6 * Math.sin(a + d), ey + 6 * Math.cos(a + d)];
    const [l1, l2] = h(-0.7), [r1, r2] = h(0.7);
    body = <><path d={`M16 29V13L${ex.toFixed(1)} ${ey.toFixed(1)}`} {...common} /><path d={`M${l1.toFixed(1)} ${l2.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}L${r1.toFixed(1)} ${r2.toFixed(1)}`} {...common} /></>;
  }
  return <svg viewBox="0 0 32 32" aria-hidden className={className}>{body}</svg>;
}
