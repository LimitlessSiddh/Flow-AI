import { RATING_CUTOFF, type PlaySummary } from "@flow/core";

/**
 * A range of video game overalls. The scale runs 60 to 99, where nearly every player with a prop sits. Its ends
 * are open: 60 means "60 or lower", so no player can fall off the scale.
 */
export const RATING_LOW = 60;
export const RATING_HIGH = 99;

export interface RatingRange {
  min: number;
  max: number;
  /** also show players their game doesn't rate */
  unrated: boolean;
}

export const ANY_RATING: RatingRange = { min: RATING_LOW, max: RATING_HIGH, unrated: true };

export const ratingOn = (r: RatingRange) => r.min > RATING_LOW || r.max < RATING_HIGH || !r.unrated;

export const sameRating = (a: RatingRange, b: RatingRange) =>
  a.min === b.min && a.max === b.max && a.unrated === b.unrated;

/** Does a play's player fit the range? Team bets have no player, so any range leaves them out. */
export function fitsRating(p: Pick<PlaySummary, "kind" | "overall">, r: RatingRange): boolean {
  if (!ratingOn(r)) return true;
  if (p.kind !== "prop") return false;
  if (p.overall == null) return r.unrated;
  const at = onScale(p.overall);
  return at >= r.min && at <= r.max;
}

/** An overall's place on the scale: anything under 60 counts at 60. */
export const onScale = (n: number) => Math.min(RATING_HIGH, Math.max(RATING_LOW, Math.round(n)));

/**
 * Move one end. The other end gives way instead of blocking it. No rating counts as low, the way the rating
 * rule treats it: a lower limit leaves those players out, and taking the limit off brings them back.
 */
export function moveEnd(r: RatingRange, end: "min" | "max", to: number): RatingRange {
  const v = onScale(to);
  const next =
    end === "min" ? { ...r, min: v, max: Math.max(v, r.max) } : { ...r, max: v, min: Math.min(v, r.min) };
  const limited = next.min > RATING_LOW;
  return limited === r.min > RATING_LOW ? next : { ...next, unrated: !limited };
}

/** Short enough for the filter row: "80+", "<80", "80–84", "87". */
export function ratingWords(r: RatingRange): string {
  const low = r.min === RATING_LOW;
  const high = r.max === RATING_HIGH;
  if (low && high) return r.unrated ? "Any" : "Rated";
  if (r.min === r.max) return low ? `≤${r.max}` : String(r.min);
  return low ? `<${r.max + 1}` : high ? `${r.min}+` : `${r.min}–${r.max}`;
}

/** The same in a sentence: "Rated 80 to 84 or not rated". */
export function ratingSentence(r: RatingRange): string {
  const low = r.min === RATING_LOW;
  const high = r.max === RATING_HIGH;
  if (low && high) return r.unrated ? "Any rating" : "Rated players only";
  const range = low
    ? `Rated ${r.max} or lower`
    : high
      ? `Rated ${r.min} or higher`
      : r.min === r.max
        ? `Rated ${r.min}`
        : `Rated ${r.min} to ${r.max}`;
  return r.unrated ? `${range}, or not rated` : range;
}

export const RATING_SHORTCUTS: { name: string; range: RatingRange }[] = [
  { name: `Under ${RATING_CUTOFF}`, range: { min: RATING_LOW, max: RATING_CUTOFF - 1, unrated: true } },
  ...[80, 85, 90].map((n) => ({ name: `${n}+`, range: { min: n, max: RATING_HIGH, unrated: false } })),
];

/** A saved range, checked before it's used. Anything odd means no range. */
export function savedRating(x: unknown): RatingRange {
  const r = x as Partial<RatingRange> | null | undefined;
  const ok = (n: unknown) => Number.isInteger(n) && onScale(n as number) === n;
  if (!r || !ok(r.min) || !ok(r.max) || r.min! > r.max! || typeof r.unrated !== "boolean") return ANY_RATING;
  return { min: r.min!, max: r.max!, unrated: r.unrated };
}

/** Plays at each overall, 60 first, plus those with no rating. */
export interface RatingCounts {
  at: number[];
  unrated: number;
}

export function countRatings(plays: Pick<PlaySummary, "kind" | "overall">[]): RatingCounts {
  const at = Array<number>(RATING_HIGH - RATING_LOW + 1).fill(0);
  let unrated = 0;
  for (const p of plays) {
    if (p.kind !== "prop") continue;
    if (p.overall == null) unrated++;
    else at[onScale(p.overall) - RATING_LOW]!++;
  }
  return { at, unrated };
}
