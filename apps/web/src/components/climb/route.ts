/** Where things sit on the mountain drawing, in its own 0 to 640 units. */
export interface Spot {
  x: number;
  y: number;
}

export const PEAK: Spot = { x: 600, y: 78 };
const FOOT_Y = 588;

/** The zigzag path up: the foot of the mountain, one camp per level, and the summit last. */
export function routeFor(levels: number): Spot[] {
  return Array.from({ length: levels + 1 }, (_, k) => {
    if (k === levels) return PEAK;
    const y = FOOT_Y - (k * (FOOT_Y - PEAK.y)) / levels;
    const swing = Math.min(165, (y - PEAK.y + 14) * 0.46);
    return { x: PEAK.x + (k % 2 ? swing : -swing) * (k ? 1 : 0.75), y };
  });
}

/** The spot between two camps. `level` counts from 1, `progress` from 0 to 1. */
export function spotAt(route: Spot[], level: number, progress: number): Spot {
  const a = route[level - 1]!;
  const b = route[level]!;
  return { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress };
}

export const pathOf = (spots: Spot[]) =>
  `M${spots.map((s) => `${s.x.toFixed(1)} ${s.y.toFixed(1)}`).join("L")}`;
