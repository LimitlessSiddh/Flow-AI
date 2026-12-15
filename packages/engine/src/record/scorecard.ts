import {
  calibrationWithRanges,
  closeByWeek,
  fitFormWeight,
  impliedFromAmerican,
  MIN_SAMPLES_TO_TUNE,
  MODEL_VERSION,
  modelChanges,
  scoreSegment,
  STAKE_DOLLARS,
  tier,
  trustStage,
  valueLabel,
  type Outcome,
  type RecordView,
  type ScoreGroup,
  type ScorecardReport,
  type ScorecardSegment,
  type ScoreRow,
  historyChance,
} from "@flow/core";
import { STAT_LABEL, type StatKey } from "@flow/data";
import { and, eq, gte, lte, picks as picksT, playHistory, sql, type Db } from "@flow/db";
import { marketLabel } from "../analyze.js";

export interface ScorecardQuery {
  view: RecordView;
  /** inclusive; null = all time */
  from: string | null;
  to: string;
  league?: string | null;
  /** null = the current model, or the version with the most plays if the current one has none */
  version?: string | null;
}

/** A stored row with what grouping needs. */
interface Row extends ScoreRow {
  league: string;
  kind: string;
  stat: string | null;
  signal: number | null;
  value: number | null;
}

const KIND_LABEL: Record<string, string> = {
  prop: "Player props",
  moneyline: "Moneylines",
  spread: "Spreads",
  total: "Totals",
};
const TIER_SUB: Record<string, string> = { Hot: "80 and up", Warm: "65 to 79", Mild: "under 65" };
const VALUE_SUB: Record<string, string> = {
  "Good price": "3+ pts",
  "Small edge": "0 to 3 pts",
  "Priced in": "under 0",
};

/** The close only counts against the price when it's for the same line. */
const sameLine = (a: number | null, b: number | null) => a === b;

export function getScorecard(db: Db, q: ScorecardQuery): ScorecardReport {
  const versions = listVersions(db);
  const version =
    q.version ??
    (versions.some((v) => v.version === MODEL_VERSION)
      ? MODEL_VERSION
      : (versions[0]?.version ?? MODEL_VERSION));
  const rows = q.view === "picks" ? loadPicks(db, q, version) : loadHistory(db, q, version);

  const overall = scoreSegment(rows);
  const segments: ScorecardSegment[] = [];
  const add = (
    group: ScoreGroup,
    keyOf: (r: Row) => string | null,
    describe: (key: string, sample: Row) => { label: string; sub: string | null; name?: string },
    order?: string[],
  ) => {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const k = keyOf(r);
      if (k != null) groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const keys = [...groups.keys()].sort((a, b) =>
      order ? order.indexOf(a) - order.indexOf(b) : groups.get(b)!.length - groups.get(a)!.length,
    );
    for (const k of keys) {
      const g = groups.get(k)!;
      const d = describe(k, g[0]!);
      segments.push({
        id: `${group}:${k}`,
        group,
        label: d.label,
        sub: d.sub,
        name: d.name ?? d.label,
        score: scoreSegment(g),
      });
    }
  };
  add(
    "league",
    (r) => r.league,
    (k) => ({ label: k, sub: null }),
    ["NHL", "NBA", "NFL"],
  );
  add(
    "kind",
    (r) => r.kind,
    (k) => ({ label: KIND_LABEL[k] ?? k, sub: null }),
    ["prop", "moneyline", "spread", "total"],
  );
  add(
    "stat",
    (r) => (r.kind === "prop" && r.stat ? `${r.league}:${r.stat}` : null),
    (_k, r) => {
      const label = STAT_LABEL[r.stat as StatKey]?.label ?? r.stat!;
      return { label, sub: r.league, name: `${r.league} ${label.toLowerCase()}` };
    },
  );
  add(
    "tier",
    (r) => (r.signal == null ? null : tier(r.signal)),
    (k) => ({ label: k, sub: TIER_SUB[k] ?? null, name: `${k} plays` }),
    ["Hot", "Warm", "Mild"],
  );
  add(
    "value",
    (r) => (r.value == null ? null : valueLabel(r.value)),
    (k) => ({ label: k, sub: VALUE_SUB[k] ?? null, name: `"${k}" plays` }),
    ["Good price", "Small edge", "Priced in"],
  );

  const cal = calibrationWithRanges(rows);
  const tuning = fitFormWeight(
    loadHistory(db, { ...q, view: "all" }, version)
      .filter((r) => r.model != null && r.odds != null && (r.outcome === "win" || r.outcome === "loss"))
      .map((r) => ({ model: r.model!, implied: impliedFromAmerican(r.odds!), won: r.outcome === "win" })),
  );
  const changes = modelChanges({
    buckets: cal.buckets,
    tuning,
    // group-level totals (sport, bet type) are too broad to hide; only the finer groups are candidates
    segments: segments
      .filter((s) => s.group !== "league" && s.group !== "kind")
      .map((s) => ({ id: s.id, label: s.name, score: s.score })),
  });

  return {
    view: q.view,
    from: q.from,
    to: q.to,
    league: q.league ?? null,
    version,
    versions,
    stake: STAKE_DOLLARS,
    stage: trustStage(overall.decided),
    overall,
    profit: Math.round(overall.units * STAKE_DOLLARS * 100) / 100,
    calibration: cal,
    closeWeeks: closeByWeek(rows),
    segments,
    changes,
    tuning: { ...tuning, needed: MIN_SAMPLES_TO_TUNE },
    range: overall.range,
  };
}

type HistoryRow = Row & { model: number | null };

function loadHistory(db: Db, q: ScorecardQuery, version: string): HistoryRow[] {
  const where = [
    eq(playHistory.onBoard, true),
    eq(playHistory.modelVersion, version),
    lte(playHistory.date, q.to),
  ];
  if (q.from) where.push(gte(playHistory.date, q.from));
  if (q.league) where.push(eq(playHistory.league, q.league));
  return db
    .select()
    .from(playHistory)
    .where(and(...where))
    .all()
    .map((h) => ({
      date: h.date,
      league: h.league,
      kind: h.kind,
      stat: h.stat,
      signal: h.signal,
      value: h.value,
      model: h.model,
      market: `${h.kind === "prop" ? `${h.subject} · ` : ""}${marketLabel({
        kind: h.kind as never,
        stat: (h.stat ?? undefined) as StatKey | undefined,
        side: h.side,
        line: h.line,
        subject: h.subject,
      })}`,
      outcome: (h.outcome as Outcome | null) ?? null,
      odds: h.odds,
      // with no price: the estimated-line chance, else the form rate
      chance: historyChance(h),
      closeOdds: h.odds != null && sameLine(h.closeLine, h.line) ? h.closeOdds : null,
    }));
}

/** Your bets. Bets logged without a Flow play have no model version; they count under every version. */
function loadPicks(db: Db, q: ScorecardQuery, version: string): Row[] {
  const where = [
    lte(picksT.date, q.to),
    sql`(${picksT.modelVersion} = ${version} or ${picksT.modelVersion} is null)`,
  ];
  if (q.from) where.push(gte(picksT.date, q.from));
  if (q.league) where.push(eq(picksT.league, q.league));
  return db
    .select()
    .from(picksT)
    .where(and(...where))
    .all()
    .map((p) => ({
      date: p.date,
      league: p.league,
      kind: p.kind,
      stat: p.stat,
      signal: p.signal,
      value: p.value,
      market: `${p.kind === "prop" ? `${p.subject} · ` : ""}${marketLabel({
        kind: p.kind as never,
        stat: (p.stat ?? undefined) as StatKey | undefined,
        side: p.side,
        line: p.line,
        subject: p.subject,
      })}`,
      outcome: (p.outcome as Outcome | null) ?? null,
      odds: p.odds,
      chance: p.estimate,
      closeOdds: p.odds != null && sameLine(p.closeLine, p.line) ? p.closeOdds : null,
    }));
}

/** Model versions with plays on the board, most plays first. Your bets use the same list. */
function listVersions(db: Db): { version: string; plays: number }[] {
  return db
    .select({ version: playHistory.modelVersion, plays: sql<number>`count(*)` })
    .from(playHistory)
    .where(eq(playHistory.onBoard, true))
    .groupBy(playHistory.modelVersion)
    .all()
    .sort((a, b) => b.plays - a.plays);
}
