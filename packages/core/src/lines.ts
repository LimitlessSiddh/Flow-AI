import { mean } from "./form.js";
import type { League } from "./types.js";

/**
 * Estimated prop lines, for players the free odds feed doesn't price.
 *
 * Books aim for a line that splits a player's outcomes about evenly, always on a half point so there are no
 * pushes. Flow picks the half-point line where the player's games split closest to 50/50 (the last 10 count double,
 * as books lean on recent games), so the line itself says "coin flip" and only form against it moves the signal. (Rounding the average instead put
 * stars like a 2-point-a-game skater at 0.5 and made low-count Unders look like locks.)
 * It is a stand-in until you type in Betway's real line, and the board says so.
 */
export interface LineRule {
  /** Lowest line a book usually offers for this stat; below it, the player isn't worth a prop. */
  min: number;
  /** Yes/no props (anytime goal, anytime TD, 1+ point) always use 0.5, Over only. */
  fixed?: number;
}

export const LINE_RULES: Record<League, Record<string, LineRule>> = {
  NBA: {
    points: { min: 9.5 },
    rebounds: { min: 3.5 },
    assists: { min: 2.5 },
    threes: { min: 1.5 },
  },
  NHL: {
    points: { min: 0.5 },
    shots: { min: 1.5 },
    goals: { min: 0.5, fixed: 0.5 },
  },
  NFL: {
    passYds: { min: 150.5 },
    rushYds: { min: 9.5 },
    recYds: { min: 14.5 },
    receptions: { min: 1.5 },
    anytimeTd: { min: 0.5, fixed: 0.5 },
  },
};

/** Minimum role to rate a player at all: NBA minutes, NHL time on ice (last 10 average). */
export const MIN_ROLE_MINUTES: Partial<Record<League, number>> = { NBA: 20, NHL: 13 };

/** Fewer played games than this and Flow won't guess a line. */
export const MIN_GAMES_FOR_LINE = 8;

/**
 * If no half-point line splits the season within this much of 50/50, the stat is too lumpy to guess a line
 * for (a 1-shot-a-game player is under 1.5 in most games and over 0.5 in most games). Flow used to skip those;
 * now it keeps the line closest to 50/50 (or the stat's lowest line when the player clears it most nights).
 */
export const MAX_SPLIT_GAP = 0.15;

/** Why Flow did or didn't guess a line for a stat. */
export type LineVerdict =
  | { line: number; reason: "ok" | "fixed" | "floor" | "closest" }
  | { line: null; reason: "few-games" | "below-min"; nearest?: number; over?: number };

/**
 * Flow's guess at a book's line, with the reason when there isn't one. Every "no line" here is a market
 * that never reaches the board, so the scan logs the reason (see scan_drops).
 */
export function lineVerdict(values: number[], rule: LineRule): LineVerdict {
  if (values.length < MIN_GAMES_FOR_LINE) return { line: null, reason: "few-games" };
  if (rule.fixed != null) return { line: rule.fixed, reason: "fixed" };
  const center = 0.5 * mean(values) + 0.5 * mean(values.slice(-10));
  let best: { line: number; gap: number; dist: number; over: number } | null = null;
  const lo = Math.floor(Math.min(...values));
  const hi = Math.ceil(Math.max(...values));
  for (let k = lo; k <= hi; k++) {
    const line = k + 0.5;
    // Books lean on recent games, so the last 10 count double in the split.
    const recentFrom = values.length - 10;
    let w = 0;
    let wOver = 0;
    values.forEach((v, i) => {
      const wt = i >= recentFrom ? 2 : 1;
      w += wt;
      if (v > line) wOver += wt;
    });
    const over = wOver / w;
    const gap = Math.abs(over - 0.5);
    const dist = Math.abs(line - center);
    if (!best || gap < best.gap - 1e-9 || (Math.abs(gap - best.gap) <= 1e-9 && dist < best.dist))
      best = { line, gap, dist, over };
  }
  if (!best) return { line: null, reason: "few-games" };
  if (best.line < rule.min) return { line: null, reason: "below-min", nearest: best.line, over: best.over };
  if (best.gap <= MAX_SPLIT_GAP) return { line: best.line, reason: "ok" };
  // Books always post a stat's lowest line, so a steady player who clears it most nights
  // (Derrick White, 2+ threes in 9 straight) keeps that line instead of vanishing.
  if (best.line === rule.min && best.over > 0.5) return { line: best.line, reason: "floor" };
  // Siddh (Dec 11 2026): steady players with no 50/50 line stay too, at the line closest to 50/50.
  // The usual Signal bar still decides whether they make the board.
  return { line: best.line, reason: "closest" };
}

export function estimateLine(values: number[], rule: LineRule): number | null {
  return lineVerdict(values, rule).line;
}

/** The Odds API charges 3 credits for one league's game lines (moneyline, spread and total). */
export const GAME_LINE_CREDITS = 3;

interface CreditMonth {
  /** Days left in the credit month, counting today. */
  daysLeft: number;
  /** Leagues a morning scan buys game lines for. */
  leagues: number;
  /** Credits never spent. */
  reserve: number;
}

/**
 * Credits nothing else may touch: the reserve, plus game lines for one scan on every day left after today. The
 * free plan has 500 a month, so without this a few extra rescans would leave the last mornings with no prices.
 */
export function heldCredits(m: CreditMonth): number {
  return m.reserve + Math.max(0, m.daysLeft - 1) * m.leagues * GAME_LINE_CREDITS;
}

/** How many credits one scan may spend on player props: today's even share of what isn't held. */
export function propCreditBudget(m: CreditMonth & { remaining: number }): number {
  return Math.floor(Math.max(0, m.remaining - heldCredits(m)) / Math.max(1, m.daysLeft));
}

/** Days left until the credit month resets on `resetDay` (1 to 28), counting today. */
export function daysUntilReset(today: string, resetDay = 1): number {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const target = d < resetDay ? Date.UTC(y, m - 1, resetDay) : Date.UTC(y, m, resetDay);
  return Math.max(1, Math.round((target - Date.UTC(y, m - 1, d)) / 86_400_000));
}
