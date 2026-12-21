import {
  boardRank,
  estimatedLineChance,
  fitFormWeight,
  historyChance,
  impliedFromAmerican,
  MIN_SAMPLES_TO_TUNE,
  recordStats,
  STAKE_DOLLARS,
  type RecordRow,
  type RecordStats,
} from "@flow/core";
import { playHistory, type Db } from "@flow/db";
import { logLoss } from "../learn/propfit.js";
import { getRecord, loadPicks } from "./report.js";

/**
 * The weekly model review (`pnpm review`): the numbers from the Dec 14 2026 CEO summary, recomputed from what's
 * stored, so a change to Flow's model is judged on fresh results and not on the data it was fit to.
 * Read-only.
 */
export interface ReviewLine {
  label: string;
  stats: RecordStats;
}

export interface ModelReview {
  from: string | null;
  to: string;
  picks: { overall: RecordStats; profit: number; breakEven: number | null };
  pickPrice: ReviewLine[];
  pickSignal: ReviewLine[];
  boardSignal: ReviewLine[];
  boardRank: ReviewLine[];
  /** Flow's chance on decided board plays, bucketed: average said vs hit rate */
  calibration: { label: string; n: number; said: number; hit: number }[];
  /**
   * The season-long prop chance against the formula it replaced, on plays saved with both. null until there are any.
   * These plays were saved before their games started, so neither formula has seen the results.
   */
  propChance: { n: number; before: number; now: number } | null;
  formWeight: ReturnType<typeof fitFormWeight>;
}

const priceBand = (o: number | null) =>
  o == null
    ? "No price"
    : o <= -300
      ? "-300 or shorter"
      : o <= -200
        ? "-200 to -299"
        : o <= -150
          ? "-150 to -199"
          : o < 100
            ? "-101 to -149"
            : "+100 or longer";
const PRICE_ORDER = [
  "+100 or longer",
  "-101 to -149",
  "-150 to -199",
  "-200 to -299",
  "-300 or shorter",
  "No price",
];

const signalBand = (s: number | null) =>
  s == null ? "No signal" : s >= 85 ? "85+" : s >= 80 ? "80-84" : s >= 65 ? "65-79" : "Under 65";
const SIGNAL_ORDER = ["Under 65", "65-79", "80-84", "85+", "No signal"];

function group<T>(
  rows: T[],
  key: (r: T) => string,
  toRow: (r: T) => RecordRow,
  order?: string[],
): ReviewLine[] {
  const m = new Map<string, RecordRow[]>();
  for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), toRow(r)]);
  const out = [...m].map(([label, rs]) => ({ label, stats: recordStats(rs) }));
  return order ? out.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label)) : out;
}

export function modelReview(db: Db, q: { from: string | null; to: string }): ModelReview {
  const rec = getRecord(db, { view: "picks", from: q.from, to: q.to });
  const singles = loadPicks(db, q).filter((p) => !p.parlay);
  const pickRow = (p: (typeof singles)[number]): RecordRow => ({
    outcome: p.outcome,
    odds: p.odds,
    chance: p.estimate,
    closeOdds: null,
  });
  const priced = singles.filter((p) => p.odds != null && (p.outcome === "win" || p.outcome === "loss"));
  const breakEven = priced.length
    ? priced.reduce((s, p) => s + impliedFromAmerican(p.odds!), 0) / priced.length
    : null;

  const hist = db
    .select()
    .from(playHistory)
    .all()
    .filter((h) => (!q.from || h.date >= q.from) && h.date <= q.to && h.onBoard)
    .filter((h) => h.outcome === "win" || h.outcome === "loss");
  const histRow = (h: (typeof hist)[number]): RecordRow => ({
    outcome: h.outcome as RecordRow["outcome"],
    odds: h.odds,
    chance: historyChance(h),
    closeOdds: null,
  });
  const points = (h: (typeof hist)[number]) =>
    Math.floor(
      boardRank({
        signal: h.signal,
        odds: h.odds,
        lineSource: h.lineSource === "estimated" ? "estimated" : "book",
        kind: h.kind,
        side: h.side,
      }) / 100,
    );

  const both = hist.filter((h) => h.chance != null && h.model != null && h.lineSource === "estimated");
  const lossOf = (chance: (h: (typeof hist)[number]) => number) =>
    logLoss(both.map((h) => ({ chance: chance(h), won: h.outcome === "win" })));

  const cal = new Map<string, { n: number; said: number; hit: number }>();
  for (const h of hist) {
    const c = historyChance(h);
    if (c == null) continue;
    const lo = Math.min(80, Math.max(40, Math.floor(c * 10) * 10));
    const label = lo === 80 ? "80%+" : lo === 40 ? "Under 50%" : `${lo}-${lo + 9}%`;
    const b = cal.get(label) ?? { n: 0, said: 0, hit: 0 };
    b.n++;
    b.said += c;
    b.hit += h.outcome === "win" ? 1 : 0;
    cal.set(label, b);
  }

  return {
    from: q.from,
    to: q.to,
    picks: { overall: rec.stats, profit: rec.profit, breakEven },
    pickPrice: group(singles, (p) => priceBand(p.odds), pickRow, PRICE_ORDER),
    pickSignal: group(singles, (p) => signalBand(p.signal), pickRow, SIGNAL_ORDER),
    boardSignal: group(hist, (h) => signalBand(h.signal), histRow, SIGNAL_ORDER),
    boardRank: group(hist, (h) => `Rank points ${points(h)}`, histRow).sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
    calibration: [...cal]
      .map(([label, b]) => ({ label, n: b.n, said: b.said / b.n, hit: b.hit / b.n }))
      .sort((a, b) => a.said - b.said),
    propChance: both.length
      ? {
          n: both.length,
          before: lossOf((h) => estimatedLineChance(h.model, h.side)!),
          now: lossOf((h) => h.chance!),
        }
      : null,
    formWeight: fitFormWeight(
      hist
        .filter((h) => h.model != null && h.odds != null)
        .map((h) => ({ model: h.model!, implied: impliedFromAmerican(h.odds!), won: h.outcome === "win" })),
    ),
  };
}

const pct = (x: number | null) => (x == null ? "-" : `${(x * 100).toFixed(1)}%`);
const money = (units: number) => `${units < 0 ? "-" : "+"}$${Math.abs(units * STAKE_DOLLARS).toFixed(2)}`;

function line(l: ReviewLine): string {
  const s = l.stats;
  const priced = s.priced ? `  ${money(s.units)} on ${s.priced} priced, ROI ${pct(s.roi)}` : "";
  return `  ${l.label.padEnd(18)} ${`${s.won}-${s.lost}-${s.push}`.padEnd(9)} ${pct(s.winRate).padStart(6)}${priced}`;
}

/** Plain text for the terminal and the weekly check-in. */
export function describeReview(r: ModelReview): string {
  const p = r.picks.overall;
  const out = [
    `Flow model review, ${r.from ?? "start"} to ${r.to}`,
    "",
    `Your picks: ${p.won}-${p.lost}-${p.push}, ${pct(p.winRate)} wins, ${r.picks.profit < 0 ? "-" : "+"}$${Math.abs(r.picks.profit).toFixed(2)} at $${STAKE_DOLLARS} a pick, ROI ${pct(p.roi)} (break-even ${pct(r.picks.breakEven)})`,
    "",
    "Your picks by price (parlays left out):",
    ...r.pickPrice.map(line),
    "",
    "Your picks by Flow Signal:",
    ...r.pickSignal.map(line),
    "",
    "Board plays by Flow Signal:",
    ...r.boardSignal.map(line),
    "",
    "Board plays by Best-first rank points (higher should hit more):",
    ...r.boardRank.map(line),
    "",
    "Are Flow's chances honest? (said vs hit, board plays)",
    ...r.calibration.map(
      (c) => `  ${c.label.padEnd(10)} said ${pct(c.said)}  hit ${pct(c.hit)}  (${c.n} plays)`,
    ),
    "",
    r.propChance
      ? `Prop chance on ${r.propChance.n} unpriced plays: error ${r.propChance.now.toFixed(4)}, old formula ${r.propChance.before.toFixed(4)} (lower is better)`
      : "Prop chance: no graded plays with the new formula yet",
    r.formWeight.best == null
      ? `Form weight: ${r.formWeight.current} (need ${MIN_SAMPLES_TO_TUNE} priced results to re-fit, have ${r.formWeight.n})`
      : `Form weight: now ${r.formWeight.current}, best fit ${r.formWeight.best} on ${r.formWeight.n} priced plays`,
  ];
  return out.join("\n");
}
