import {
  calibration,
  clvPoints,
  profitUnits,
  type Outcome,
  type RecordRow,
  type TuneResult,
} from "./record.js";

/**
 * Scorecard: is Flow's model right, and which kinds of plays should we trust?
 * Pure functions only. Every number and verdict on the scorecard page comes from here, by fixed rules.
 * Ranges are 90%: the true number sits inside about 9 times in 10. Small samples get wide ranges on purpose.
 */

/** z for a two-sided 90% range. */
export const Z90 = 1.645;
/** A group needs this many priced, decided plays before it gets a verdict. */
export const MIN_FOR_VERDICT = 100;
/** Before a "not working" group is hidden for good, it needs this many. Below it, hiding is a trial. */
export const MIN_FOR_FIRM_CUT = 150;
/** A calibration bucket needs this many decided plays before Flow suggests changing its chances there. */
export const MIN_BUCKET_FOR_CHANGE = 50;
/** Beat-the-close rates that back up (or contradict) a group's results. */
export const CLOSE_BACKS_UP = 0.52;
export const CLOSE_CONTRADICTS = 0.47;
/** A beat-the-close rate needs this many closing prices before a verdict leans on it. */
export const MIN_CLOSE_FOR_VERDICT = 30;

export type TrustStage = "too_early" | "early" | "building" | "solid";
export const TRUST_STAGES: { stage: TrustStage; from: number; label: string }[] = [
  { stage: "too_early", from: 0, label: "Too early" },
  { stage: "early", from: 100, label: "Early" },
  { stage: "building", from: 400, label: "Building" },
  { stage: "solid", from: 1000, label: "Solid" },
];

/** How far the overall numbers can be trusted, from the count of decided plays. */
export function trustStage(decided: number): TrustStage {
  let s: TrustStage = "too_early";
  for (const t of TRUST_STAGES) if (decided >= t.from) s = t.stage;
  return s;
}

export interface RoiRange {
  n: number;
  /** profit per unit staked */
  roi: number;
  low: number;
  high: number;
}

/**
 * ROI with a 90% range, from each play's profit on a 1-unit stake (wins at the price, -1 on a loss).
 * Uses the spread of the actual profits, so plus-money plays widen the range as they should. null under 2 plays.
 */
export function roiRange(profits: number[], z = Z90): RoiRange | null {
  const n = profits.length;
  if (n < 2) return null;
  const mean = profits.reduce((a, b) => a + b, 0) / n;
  const variance = profits.reduce((a, p) => a + (p - mean) ** 2, 0) / (n - 1);
  const half = (z * Math.sqrt(variance)) / Math.sqrt(n);
  return { n, roi: round(mean, 4), low: round(mean - half, 4), high: round(mean + half, 4) };
}

/** Wilson range for a hit rate: honest at small n and near 0% or 100%, unlike plus-or-minus. */
export function wilson(hits: number, n: number, z = Z90): { low: number; high: number } | null {
  if (n <= 0) return null;
  const p = hits / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { low: round((c - m) / d, 4), high: round((c + m) / d, 4) };
}

export type Verdict = "working" | "watch" | "not_working" | "too_few" | "needs_prices";

export interface VerdictInput {
  /** decided plays with a known price (the ROI sample) */
  priced: number;
  /** decided plays, priced or not */
  decided: number;
  range: RoiRange | null;
  /** plays whose price beat the close, out of closeN */
  closeBeat: number;
  closeN: number;
}

/**
 * The verdict rules, in order:
 *  - Needs prices: graded plays but too few with a real price (estimated lines have no ROI).
 *  - Too few: under MIN_FOR_VERDICT priced plays.
 *  - Working: the whole ROI range is above 0, and the close doesn't contradict it.
 *  - Not working: the whole ROI range is below 0, or ROI is negative and the price keeps losing to the close.
 *  - Watch: everything else (the range crosses 0).
 */
export function verdictFor(x: VerdictInput): Verdict {
  if (x.priced < MIN_FOR_VERDICT || !x.range)
    return x.decided >= MIN_FOR_VERDICT && x.priced < x.decided / 4 ? "needs_prices" : "too_few";
  const beat = x.closeN >= MIN_CLOSE_FOR_VERDICT ? x.closeBeat / x.closeN : null;
  if (x.range.low > 0 && (beat == null || beat >= CLOSE_BACKS_UP)) return "working";
  if (x.range.high < 0) return "not_working";
  if (x.range.roi < 0 && beat != null && beat < CLOSE_CONTRADICTS) return "not_working";
  return "watch";
}

/** A stored play or pick as the scorecard sees it. */
export interface ScoreRow extends RecordRow {
  date: string;
  /** short market text for the "latest plays" list */
  market: string;
}

export interface SegmentScore {
  plays: number;
  decided: number;
  won: number;
  lost: number;
  push: number;
  pending: number;
  priced: number;
  range: RoiRange | null;
  /** profit in units over priced plays */
  units: number;
  /** hit rate on decided plays, and Flow's average chance on the same plays */
  hitRate: number | null;
  said: number | null;
  close: { n: number; beat: number; beatRate: number | null; avg: number | null };
  verdict: Verdict;
  /** cumulative ROI after each day with priced results, oldest first */
  trend: { date: string; roi: number }[];
  /** newest graded first */
  recent: { date: string; market: string; odds: number | null; outcome: Outcome }[];
}

/** Score one group of plays. */
export function scoreSegment(rows: ScoreRow[], recentCount = 5): SegmentScore {
  let won = 0,
    lost = 0,
    push = 0,
    pending = 0,
    saidSum = 0,
    saidN = 0,
    closeSum = 0,
    closeN = 0,
    beat = 0;
  const profits: number[] = [];
  const byDay = new Map<string, number[]>();
  for (const r of rows) {
    if (r.odds != null && r.closeOdds != null) {
      const c = clvPoints(r.odds, r.closeOdds);
      closeSum += c;
      closeN++;
      if (c > 0) beat++;
    }
    if (r.outcome == null) {
      pending++;
      continue;
    }
    if (r.outcome === "win") won++;
    else if (r.outcome === "loss") lost++;
    else {
      push++;
      continue;
    }
    if (r.chance != null) {
      saidSum += r.chance;
      saidN++;
    }
    const p = profitUnits(r.outcome, r.odds);
    if (p != null) {
      profits.push(p);
      byDay.set(r.date, [...(byDay.get(r.date) ?? []), p]);
    }
  }
  const decided = won + lost;
  const range = roiRange(profits);
  let cum = 0,
    cumN = 0;
  const trend = [...byDay]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, ps]) => {
      cum += ps.reduce((a, b) => a + b, 0);
      cumN += ps.length;
      return { date, roi: round(cum / cumN, 4) };
    });
  const recent = rows
    .filter((r): r is ScoreRow & { outcome: Outcome } => r.outcome === "win" || r.outcome === "loss")
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, recentCount)
    .map((r) => ({ date: r.date, market: r.market, odds: r.odds, outcome: r.outcome }));
  return {
    plays: rows.length,
    decided,
    won,
    lost,
    push,
    pending,
    priced: profits.length,
    range,
    units: round(
      profits.reduce((a, b) => a + b, 0),
      4,
    ),
    hitRate: decided ? round(won / decided, 4) : null,
    said: saidN ? round(saidSum / saidN, 4) : null,
    close: {
      n: closeN,
      beat,
      beatRate: closeN ? round(beat / closeN, 4) : null,
      avg: closeN ? round(closeSum / closeN, 2) : null,
    },
    verdict: verdictFor({ priced: profits.length, decided, range, closeBeat: beat, closeN }),
    trend,
    recent,
  };
}

export interface CalibrationRange {
  from: number;
  to: number;
  n: number;
  predicted: number | null;
  actual: number | null;
  low: number | null;
  high: number | null;
}

/** Calibration buckets with a Wilson range on each hit rate, plus the average miss in percentage points. */
export function calibrationWithRanges(rows: { chance: number | null; outcome: Outcome | null }[]): {
  buckets: CalibrationRange[];
  n: number;
  /** average gap between Flow's chance and the hit rate, weighted by plays, in points */
  accuracy: number | null;
} {
  const c = calibration(rows);
  let gap = 0;
  const buckets = c.buckets.map((b) => {
    const r = b.actual == null ? null : wilson(Math.round(b.actual * b.n), b.n);
    if (b.actual != null && b.predicted != null) gap += b.n * Math.abs(b.predicted - b.actual);
    return { ...b, low: r?.low ?? null, high: r?.high ?? null };
  });
  return { buckets, n: c.n, accuracy: c.n ? round((gap / c.n) * 100, 2) : null };
}

/** Monday of the date's week, as YYYY-MM-DD. */
export function weekOf(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

/** Share of plays whose price beat the close, week by week (weeks start Monday). */
export function closeByWeek(
  rows: { date: string; odds: number | null; closeOdds: number | null }[],
): { week: string; n: number; beat: number; beatRate: number }[] {
  const weeks = new Map<string, { n: number; beat: number }>();
  for (const r of rows) {
    if (r.odds == null || r.closeOdds == null) continue;
    const w = weekOf(r.date);
    const x = weeks.get(w) ?? { n: 0, beat: 0 };
    x.n++;
    if (clvPoints(r.odds, r.closeOdds) > 0) x.beat++;
    weeks.set(w, x);
  }
  return [...weeks]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, x]) => ({ week, ...x, beatRate: round(x.beat / x.n, 4) }));
}

export type ChangeKind = "calibration" | "form_weight" | "hide_group";

export interface ModelChange {
  kind: ChangeKind;
  /** for hide_group: the segment id */
  target: string | null;
  /** true when the sample is big enough to act on; false = a trial or needs more data */
  ready: boolean;
  /** plays still needed before it is ready, when not ready */
  needed: number | null;
  /** numbers the page uses to write the sentence */
  facts: Record<string, number | string | null>;
}

/**
 * What the data says to change in the model. Fixed rules only:
 *  - Calibration: buckets with MIN_BUCKET_FOR_CHANGE plays whose whole hit-rate range sits below (too sure)
 *    or above (too shy) Flow's average chance.
 *  - Form weight: once fitFormWeight has a best weight that differs from today's.
 *  - Hide a group: every "not working" group. Ready at MIN_FOR_FIRM_CUT priced plays, a trial below it.
 * Nothing here changes the model. The page lists them for a person to approve.
 */
export function modelChanges(input: {
  buckets: CalibrationRange[];
  tuning: TuneResult;
  segments: { id: string; label: string; score: SegmentScore }[];
}): ModelChange[] {
  const out: ModelChange[] = [];
  const sure = input.buckets.filter(
    (b) => b.n >= MIN_BUCKET_FOR_CHANGE && b.high != null && b.predicted != null && b.high < b.predicted,
  );
  const shy = input.buckets.filter(
    (b) => b.n >= MIN_BUCKET_FOR_CHANGE && b.low != null && b.predicted != null && b.low > b.predicted,
  );
  for (const [dir, bs] of [
    ["too_sure", sure],
    ["too_shy", shy],
  ] as const) {
    if (!bs.length) continue;
    const worst = bs.reduce((a, b) =>
      Math.abs(b.predicted! - b.actual!) > Math.abs(a.predicted! - a.actual!) ? b : a,
    );
    out.push({
      kind: "calibration",
      target: dir,
      ready: true,
      needed: null,
      facts: {
        direction: dir,
        from: Math.min(...bs.map((b) => b.from)),
        to: Math.max(...bs.map((b) => b.to)),
        said: worst.predicted,
        won: worst.actual,
        n: bs.reduce((a, b) => a + b.n, 0),
      },
    });
  }
  const t = input.tuning;
  if (t.best != null && Math.abs(t.best - t.current) >= 0.05 - 1e-9)
    out.push({
      kind: "form_weight",
      target: null,
      ready: true,
      needed: null,
      facts: { current: t.current, best: t.best, n: t.n },
    });
  for (const s of input.segments) {
    if (s.score.verdict !== "not_working" || !s.score.range) continue;
    const ready = s.score.priced >= MIN_FOR_FIRM_CUT;
    out.push({
      kind: "hide_group",
      target: s.id,
      ready,
      needed: ready ? null : MIN_FOR_FIRM_CUT - s.score.priced,
      facts: {
        label: s.label,
        priced: s.score.priced,
        roi: s.score.range.roi,
        low: s.score.range.low,
        high: s.score.range.high,
        beatRate: s.score.close.beatRate,
      },
    });
  }
  return out;
}

function round(x: number, dp: number) {
  const f = 10 ** dp;
  return Math.round(x * f) / f;
}
