import type { CalibrationRange, ScorecardReport, ScorecardSegment, ScoreGroup } from "@flow/core";
import { MIN_BUCKET_DOTS } from "../../../components/scorecard/charts";

/** Calibration groups big enough to plot, the same cut the desktop chart makes. */
export const calDots = (buckets: CalibrationRange[]) =>
  buckets.filter((b) => b.n >= MIN_BUCKET_DOTS && b.predicted != null && b.actual != null);

/** The dot to show first: the one with the most plays, so the readout opens on the firmest number. */
export function biggestIndex(xs: { n: number }[]): number {
  let best = -1;
  xs.forEach((x, i) => {
    if (best < 0 || x.n > xs[best]!.n) best = i;
  });
  return best;
}

/** Which of `count` evenly spaced points sits under a finger at `x` across a plot `width` wide. */
export function nearestIndex(x: number, width: number, count: number): number {
  if (count <= 1 || width <= 0) return 0;
  const i = Math.round((x / width) * (count - 1));
  return Math.max(0, Math.min(count - 1, i));
}

/** Segments in the desktop's group order, each group with its rows; empty groups are left out. */
export function groupSegments(
  segments: ScorecardSegment[],
  groups: { key: ScoreGroup; label: string }[],
): { key: ScoreGroup; label: string; rows: ScorecardSegment[] }[] {
  return groups
    .map((g) => ({ ...g, rows: segments.filter((s) => s.group === g.key) }))
    .filter((g) => g.rows.length > 0);
}

/** "Model signal-v2+form0.1" reads as "signal-v2 · form 0.1", as on the desktop. */
export const versionLabel = (v: string) => v.replace("+form", " · form ");

/** Total plays with a closing price across the weeks shown. */
export const closeTotal = (r: Pick<ScorecardReport, "closeWeeks">) =>
  r.closeWeeks.reduce((a, w) => a + w.n, 0);
