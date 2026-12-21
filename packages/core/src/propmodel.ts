import { stdev } from "./form.js";
import type { League } from "./types.js";

/**
 * Flow's chance for a player prop, from the player's own season: two inputs per stat, fit by logistic regression.
 *  - rate: how often he clears the line this season, pulled toward 50% by 6 games of coin-flip evidence
 *  - distance: how far his average (recent games count more) sits from the line, in standard deviations
 *
 * Last-5 and last-10 hit rates are left out on purpose: adding them didn't predict better on unseen games.
 * Weights come from `pnpm fit-props`, which prints them next to how they do on games they never saw.
 */
export interface PropWeights {
  base: number;
  rate: number;
  distance: number;
}

export const PROP_MODEL_VERSION = "prop1";

/** Fewer games than this and there is no chance to give. */
export const MIN_GAMES_FOR_PROP_CHANCE = 8;
/** A game this many games ago counts half as much toward the average. */
const HALF_LIFE_GAMES = 12;
const NEUTRAL_GAMES = 6;

export interface PropFeatures {
  /** log-odds of the season clear rate for the Over */
  rate: number;
  distance: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const logit = (p: number) => Math.log(p / (1 - p));

/** `values`: every game this season, oldest first. */
export function propFeatures(values: number[], line: number): PropFeatures | null {
  const n = values.length;
  if (n < MIN_GAMES_FOR_PROP_CHANCE) return null;
  const over = values.filter((v) => v > line).length;
  let sum = 0;
  let weight = 0;
  values.forEach((v, i) => {
    const w = 0.5 ** ((n - 1 - i) / HALF_LIFE_GAMES);
    sum += w * v;
    weight += w;
  });
  return {
    rate: logit((over + NEUTRAL_GAMES / 2) / (n + NEUTRAL_GAMES)),
    distance: clamp((sum / weight - line) / Math.max(stdev(values), 0.5), -3, 3),
  };
}

/** Stats with too few games to fit alone share one set of weights. */
export const propFitGroup = (league: League, stat: string): string =>
  league === "NFL" && /Yds$/.test(stat) ? "NFL.yards" : `${league}.${stat}`;

/** Fit Dec 21 2026 on 101,606 line checks from 1,816 players. On games they never saw, error fell on all 10 stats. */
export const PROP_WEIGHTS: Record<string, PropWeights> = {
  "NBA.assists": { base: -0.122, rate: 0.128, distance: 1.4 },
  "NBA.points": { base: -0.045, rate: 0.09, distance: 1.217 },
  "NBA.rebounds": { base: -0.195, rate: 0.012, distance: 1.377 },
  "NBA.threes": { base: -0.166, rate: 0.229, distance: 1.147 },
  "NFL.anytimeTd": { base: -0.644, rate: 0.461, distance: 0.89 },
  "NFL.receptions": { base: -0.224, rate: 0.331, distance: 0.931 },
  "NFL.yards": { base: -0.289, rate: -0.151, distance: 1.424 },
  "NHL.goals": { base: -0.58, rate: 0.519, distance: 0.788 },
  "NHL.points": { base: -0.366, rate: 0.278, distance: 1.0 },
  "NHL.shots": { base: -0.189, rate: 0.289, distance: 1.119 },
};

export function overChance(f: PropFeatures, w: PropWeights): number {
  return 1 / (1 + Math.exp(-(w.base + w.rate * f.rate + w.distance * f.distance)));
}

export function propChance(
  league: League,
  stat: string,
  values: number[],
  line: number,
  side: string,
): number | null {
  const w = PROP_WEIGHTS[propFitGroup(league, stat)];
  const f = propFeatures(values, line);
  if (!w || !f) return null;
  const over = clamp(overChance(f, w), 0.03, 0.97);
  return side === "Under" ? 1 - over : over;
}
