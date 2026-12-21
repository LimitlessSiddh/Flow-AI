import { impliedFromAmerican } from "./odds.js";
import { HEAVY_FAVORITE_ODDS } from "./score.js";

/**
 * "Best first" order for the board. It only orders plays: which plays make the board is still the Flow Signal
 * bar (and the rating rule), so nothing is cut by this.
 *
 * Built from the Dec 14 2026 review of 3,371 graded board plays and Siddh's own 101 picks:
 *  - Warm plays (Signal 65 to 79) hit more than Hot ones. Signal 85+ hit 45% on the board; Siddh's Hot picks
 *    went 23-19 and his Warm picks 21-7.
 *  - Prices from -150 to -299 were Siddh's sweet spot. At -300 or shorter a play needs ~75% to break even.
 *  - On lines Flow estimated (no book price), Overs hit 47.8% and Unders 61%.
 * Plays graded on these points hit 47% (score -1) up to 63% (score 4). That was measured on the same data the
 * points came from, so `pnpm review` re-checks it each week.
 */
export interface RankInput {
  signal: number | null;
  /** price Flow shows, American; null when unpriced */
  odds: number | null;
  lineSource: "book" | "estimated";
  kind: string;
  side: string;
}

/**
 * Dec 21 2026 re-tune on 5,600+ graded board plays (Nov 27 to Dec 20), and it held in both weeks apart:
 *  - With a book price, Signal 80+ lost money (hit 54%, ROI -12% on 127 plays): the price already has it.
 *  - Without one (Flow's estimated line), the hit rate keeps climbing: 65-79 hit 59%, 80+ hit 71% (222 plays).
 * So a hot Signal only earns points when no book has priced it in.
 */
export function signalPoints(signal: number | null, odds: number | null = null): number {
  if (signal == null || signal < 65) return 0;
  if (signal < 80) return 2;
  return odds == null ? 3 : 0;
}

export function pricePoints(odds: number | null): number {
  if (odds == null) return 0;
  if (odds <= -300) return -1;
  if (odds <= -150) return 2;
  if (odds <= -101) return 1;
  return 0;
}

/** Estimated-line props: Unders have hit, Overs haven't. Book lines get nothing either way. */
export function estimatedLinePoints(p: Pick<RankInput, "lineSource" | "kind" | "side">): number {
  if (p.lineSource !== "estimated" || p.kind !== "prop") return 0;
  return p.side === "Under" ? 1 : -1;
}

/** One reason Best first moved a play: plain words and the points it gave (+) or took (-). */
export interface RankReason {
  points: number;
  text: string;
}

/** Why Best first put a play where it is. Only the parts that moved it; empty when nothing did. */
export function rankReasons(p: RankInput): RankReason[] {
  const out: RankReason[] = [];
  const sig = signalPoints(p.signal, p.odds);
  if (sig === 2) out.push({ points: 2, text: "Warm signal (65 to 79): Flow's best money zone" });
  if (sig === 3) out.push({ points: 3, text: "Hot signal with no book price: these have hit 71%" });
  if (p.signal != null && p.signal >= 80 && sig === 0)
    out.push({ points: 0, text: "Hot signal (80+) gets no boost when priced: the price already has it" });
  const price = pricePoints(p.odds);
  if (price === 2) out.push({ points: 2, text: "Priced -150 to -299: your sweet spot" });
  if (price === 1) out.push({ points: 1, text: "Priced -101 to -149" });
  if (price === -1) out.push({ points: -1, text: `Priced ${p.odds}: needs 75%+ to break even` });
  const est = estimatedLinePoints(p);
  if (est === 1) out.push({ points: 1, text: "Under on an estimated line: these have hit 61%" });
  if (est === -1) out.push({ points: -1, text: "Over on an estimated line: these have hit 48%" });
  return out;
}

/** Higher ranks first. Points times 100, then the Signal breaks ties. */
export function boardRank(p: RankInput): number {
  const points = signalPoints(p.signal, p.odds) + pricePoints(p.odds) + estimatedLinePoints(p);
  return points * 100 + (p.signal ?? 0);
}

/**
 * Flow's chance on an estimated line. The form rate alone ran hot there (it said ~57% for both sides), so it is
 * pulled halfway toward 50% and nudged by side. Fit Dec 14 2026 on 2,078 graded estimated-line plays.
 */
export const ESTIMATED_SHRINK = 0.55;
export const ESTIMATED_SIDE_SHIFT = 0.06;

export function estimatedLineChance(model: number | null, side: string): number | null {
  if (model == null) return null;
  const shift = side === "Under" ? ESTIMATED_SIDE_SHIFT : -ESTIMATED_SIDE_SHIFT;
  return Math.min(0.97, Math.max(0.03, 0.5 + ESTIMATED_SHRINK * (model - 0.5) + shift));
}

/**
 * Flow's chance for a saved board play: its priced estimate, else the season-long prop chance on an estimated
 * line, else the form rate.
 */
export function historyChance(h: {
  estimate: number | null;
  model: number | null;
  /** null on plays saved before the season-long chance existed; those keep the older formula */
  chance?: number | null;
  lineSource: string;
  kind: string;
  side: string;
}): number | null {
  if (h.estimate != null) return h.estimate;
  if (h.lineSource === "estimated" && h.kind === "prop")
    return h.chance ?? estimatedLineChance(h.model, h.side);
  return h.model;
}

/**
 * Patterns that cost Siddh money in the Dec 14 2026 review, said back when a pick is logged. Warnings only:
 * the pick is saved either way.
 */
export function pickLeaks(p: {
  kind: string;
  side: string | null;
  odds: number | null;
  signal: number | null;
  parlay: string | null;
}): string[] {
  const out: string[] = [];
  if (p.parlay) out.push("Parlay leg: your Dec 6 parlay legs went 7-6 and the parlay lost.");
  if (p.kind === "prop" && p.side === "Under") out.push("Prop Under: your Unders are 4-7 so far.");
  if (p.odds != null && p.odds <= HEAVY_FAVORITE_ODDS)
    out.push(`Priced ${p.odds}: needs ${Math.round(impliedFromAmerican(p.odds) * 100)}% to break even.`);
  else if (p.kind === "prop" && p.odds != null && p.odds < 0 && p.odds > -150)
    out.push("Near-even prop price: your props from -101 to -149 went 17-15 and lost money.");
  if (p.signal != null && p.signal >= 85)
    out.push("Signal 85+: your picks here are 11-16 (Dec 21). Your 65-79 picks are 30-7-2.");
  return out;
}
