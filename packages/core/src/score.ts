import { impliedFromAmerican } from "./odds.js";
import type { FormSummary, Quality, Tier, ValueLabel } from "./types.js";

export const SIGNAL_VERSION = "signal-v2";
export const MIN_GAMES_FOR_SIGNAL = 5;
export const MIN_GAMES_FOR_ESTIMATE = 8;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Flow Signal, 0 to 100: how strongly recent form points the way of the play.
 * It ignores the price on purpose. Three parts:
 *  - recent clear rate (last 5, 8, 10 weighted .5/.3/.2), 50%
 *  - lift: recent average against the season average, in standard deviations, 25%
 *  - cushion: last-5 average against the line, in standard deviations, 25%
 * Each part maps to 0..1; a neutral player sits near 50.
 */
export function flowSignal(form: FormSummary, line: number, side: "Over" | "Under" = "Over"): number | null {
  if (form.season.games < MIN_GAMES_FOR_SIGNAL) return null;
  const w = (n: number) => form.windows.find((x) => x.n === n);
  const parts: [number, number][] = [];
  const weights: Record<number, number> = { 5: 0.5, 8: 0.3, 10: 0.2 };
  for (const n of [5, 8, 10]) {
    const win = w(n);
    if (win) parts.push([win.rate, weights[n]!]);
  }
  const totalW = parts.reduce((a, [, wt]) => a + wt, 0);
  const recentRate = totalW ? parts.reduce((a, [r, wt]) => a + r * wt, 0) / totalW : form.season.rate;

  const sd = Math.max(form.season.sd, 0.5);
  const dir = side === "Under" ? -1 : 1;
  const recent = w(10) ?? w(8) ?? w(5);
  const lift = recent ? clamp((dir * (recent.avg - form.season.avg)) / sd, -2, 2) : 0;
  const last5 = w(5);
  const cushion = last5 ? clamp((dir * (last5.avg - line)) / sd, -2, 2) : 0;

  const score = 0.5 * recentRate + 0.25 * ((lift + 2) / 4) + 0.25 * ((cushion + 2) / 4);
  return Math.round(clamp(score, 0, 1) * 100);
}

/** How much of the Flow Signal comes from Flow's own chance the play hits (the rest is recent form). */
export const MODEL_WEIGHT_IN_SIGNAL = 0.4;

/**
 * Turns a chance into signal points: 50% is 50 points, 65% is 75, 80% or more is 100, 20% or less is 0.
 */
export function modelPoints(model: number): number {
  return clamp(50 + ((model - 0.5) / 0.3) * 50, 0, 100);
}

/**
 * The Flow Signal shown on the board: recent form, pulled toward Flow's own chance the play hits.
 * Without this, a hot streak could rank a play near the top even when Flow's model rates it a coin flip.
 * Still ignores the price. With no model chance, the signal is recent form alone.
 */
export function blendSignal(
  formSignal: number | null,
  model: number | null,
  weight = MODEL_WEIGHT_IN_SIGNAL,
): number | null {
  if (formSignal == null) return null;
  if (model == null) return formSignal;
  return Math.round((1 - weight) * formSignal + weight * modelPoints(model));
}

export function tier(signal: number): Tier {
  return signal >= 80 ? "Hot" : signal >= 65 ? "Warm" : "Mild";
}

/** Games of "coin flip" evidence added to the season rate, so a short season can't claim certainty. */
export const NEUTRAL_PRIOR_GAMES = 6;

/**
 * Flow's chance the play hits, in two steps:
 *  1. Season rate, pulled toward 50% by NEUTRAL_PRIOR_GAMES. Early in a season (or in the NFL, where the
 *     last 10 is nearly the whole season) a 9-of-10 run would otherwise read as a 90% chance.
 *  2. The last-10 clear rate, shrunk toward that season rate. k means "k games of season evidence".
 * Returns null when the sample is too thin.
 */
export function modelProbability(form: FormSummary, k = 12): number | null {
  if (form.season.games < MIN_GAMES_FOR_ESTIMATE) return null;
  const recent = form.windows.find((x) => x.n === 10) ?? form.windows.find((x) => x.n === 8);
  if (!recent) return null;
  const seasonHits = form.season.rate * form.season.games;
  const seasonRate = (seasonHits + NEUTRAL_PRIOR_GAMES * 0.5) / (form.season.games + NEUTRAL_PRIOR_GAMES);
  const p = (recent.hits + k * seasonRate) / (recent.games + k);
  return clamp(p, 0.03, 0.97);
}

/**
 * How far Flow moves away from the market. Betting markets are hard to beat, so Flow's estimate starts at the
 * price's own chance and moves part of the way toward what recent form says. 0.10 = 10% of the way.
 * Dec 14 2026 review: on 1,248 graded priced plays the price alone predicted best (fitted weight 0 to 0.05),
 * and plays where form disagreed with the price by 3+ points hit 47.5%. Was 0.35. Re-fit with `pnpm review`.
 */
export const FORM_WEIGHT = 0.1;

/** Flow's chance the play hits, given its form-based rate and the price. */
export function flowEstimate(model: number | null, odds: number | null, weight = FORM_WEIGHT): number | null {
  if (model == null || odds == null) return null;
  const implied = impliedFromAmerican(odds);
  return implied + weight * (model - implied);
}

/** Bet value in percentage points: Flow's chance minus the chance the price needs. */
export function betValue(model: number | null, odds: number | null): number | null {
  const est = flowEstimate(model, odds);
  if (est == null || odds == null) return null;
  return (est - impliedFromAmerican(odds)) * 100;
}

/**
 * Lowest chance Flow needs before a long-shot prop can show on price alone. Below it the sample is mostly
 * noise, even when the odds look generous.
 */
export const MIN_CHANCE_FOR_PRICE_SHOW = 0.2;

/**
 * Lowest chance the book's own price must give before a yes/no prop can show on price alone.
 * Dec 14 2026 review: anytime TD plays priced under 30% (longer than about +233) went 2-27; the ones at 30%
 * or more went 10-8. Plays that clear the normal Signal bar still show whatever their price.
 */
export const MIN_IMPLIED_FOR_PRICE_SHOW = 0.3;

/**
 * Long-shot yes/no props like anytime touchdown hit in under half of games by nature, so the hit-rate Signal
 * hides them even at a good price. They show when Flow's chance beats the price's chance instead, as long as
 * the price itself isn't a long shot.
 */
export function beatsPrice(model: number | null, odds: number | null): boolean {
  if (model == null || model < MIN_CHANCE_FOR_PRICE_SHOW) return false;
  if (odds == null || impliedFromAmerican(odds) < MIN_IMPLIED_FOR_PRICE_SHOW) return false;
  const v = betValue(model, odds);
  return v != null && v > 0;
}

export function valueLabel(v: number): ValueLabel {
  return v >= 3 ? "Good price" : v >= 0 ? "Small edge" : "Priced in";
}

/** Expected profit per 1 unit staked at these odds. */
export function expectedValuePerUnit(model: number, odds: number): number {
  const dec = odds < 0 ? 1 + 100 / -odds : 1 + odds / 100;
  return model * (dec - 1) - (1 - model);
}

export interface WatchInput {
  form: FormSummary;
  sourceCount: number;
  availability?: "ok" | "questionable" | "out" | "unknown";
  /** team games missed in a row up to today; stat logs only list games played, so form can't show this */
  missedGames?: number | null;
}

/**
 * A player who missed this many team games in a row and has no book price stays off the board. Nov 28 to Dec 19
 * 2026: 470 such plays, and 90% never counted because the player didn't suit up.
 */
export const OUT_AFTER_MISSED = 3;

/**
 * At this price or shorter a play needs about 75% to break even. Dec 14 2026 review: Siddh's picks here went
 * 12-5 (71%) and still lost money. A Watch note, not a block: the play stays on the board.
 */
export const HEAVY_FAVORITE_ODDS = -300;

/**
 * Reasons to label a play "Watch" from its evidence: it can still show, but the evidence is thin.
 * Price warnings live in `priceWatchReasons`, worked out each time the board loads, because prices change.
 * A missing price is not a Watch reason: the row already says "est. line".
 */
export function watchReasons(input: WatchInput): string[] {
  const r: string[] = [];
  if (input.form.season.games < MIN_GAMES_FOR_ESTIMATE)
    r.push(`Only ${input.form.season.games} games this season, too few to estimate a chance.`);
  else if (input.form.playedRecent < 7)
    r.push(`Played ${input.form.playedRecent} of the last 10 games, so recent form is patchy.`);
  if (input.missedGames)
    r.push(
      `Missed the team's last ${input.missedGames === 1 ? "game" : `${input.missedGames} games`}. Check the injury report.`,
    );
  if (input.availability === "out") r.push("Listed as out. Check the final injury report.");
  if (input.availability === "questionable") r.push("Listed as questionable. Check the final injury report.");
  if (input.sourceCount === 0) r.push("No news source confirmed the context yet.");
  return r;
}

/**
 * Signal at or above this, with a book price, gets a Watch note. Dec 21 2026: these hit 53% and lost 13% on the
 * board (55 plays), and Siddh's 85+ picks went 11-16. Without a book price they hit 73%, so no note there.
 */
export const HOT_PRICED_SIGNAL = 85;

/** A price older than this, before the game starts, gets a Watch note. */
export const STALE_PRICE_MINUTES = 180;

/** Watch reasons from the price Flow shows right now. `started`: the game has begun, so age no longer matters. */
export function priceWatchReasons(input: {
  odds: number | null;
  priceAgeMinutes: number | null;
  started: boolean;
  /** the play's Flow Signal; a hot one with a book price gets a "priced in" note */
  signal?: number | null;
}): string[] {
  const r: string[] = [];
  if (!input.started && input.priceAgeMinutes != null && input.priceAgeMinutes > STALE_PRICE_MINUTES)
    r.push(`The price is ${Math.round(input.priceAgeMinutes / 60)} hours old. Check it before betting.`);
  if (input.odds != null && input.odds <= HEAVY_FAVORITE_ODDS)
    r.push(
      `Priced ${input.odds}, so it needs to hit ${Math.round(impliedFromAmerican(input.odds) * 100)}% just to break even.`,
    );
  if (input.odds != null && input.signal != null && input.signal >= HOT_PRICED_SIGNAL)
    r.push("Hot and priced in: Signal 85+ plays with a book price have lost money so far. Check the price.");
  return r;
}

/**
 * Price warnings that older scans saved with the play. They are worked out live now, so the board drops the
 * saved copies instead of showing a stale one.
 */
export const isSavedPriceReason = (r: string) =>
  r.startsWith("No price found") ||
  /^The price is \d+ hours old/.test(r) ||
  /^Priced -\d+, so it needs/.test(r) ||
  r.startsWith("Hot and priced in");

export function evidenceQuality(form: FormSummary, sourceCount: number, corroborated: number): Quality {
  let q = 1;
  if (form.season.games >= 10 && form.playedRecent >= 8) q++;
  if (sourceCount >= 2 && corroborated >= 1) q++;
  return Math.min(3, q) as Quality;
}
