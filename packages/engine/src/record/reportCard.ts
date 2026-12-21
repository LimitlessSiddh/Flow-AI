import {
  addDays,
  errorDrop,
  estimatedLineChance,
  gameRange,
  historyChance,
  impliedFromAmerican,
  localDate,
  MODEL_VERSION,
  profitUnits,
  recordStats,
  STAKE_DOLLARS,
  type Estimate,
  type Outcome,
  type RecordStats,
} from "@flow/core";
import { and, desc, eq, gte, jobRuns, lte, playHistory, type Db, type HistoryRow } from "@flow/db";
import { randomUUID } from "node:crypto";

/**
 * The nightly report card: how Flow's plays did yesterday and this week, how each model version is doing, whether
 * shopping for price would have paid, and alarms when the model slips. Everything comes from play_history, which
 * is frozen before each game starts. Read-only; it never changes the model.
 */
export interface VersionLine {
  version: string;
  stats: RecordStats;
}

export interface ReportCard {
  date: string;
  day: RecordStats;
  week: RecordStats;
  /** the 7 days before `week` */
  weekBefore: RecordStats;
  versions: VersionLine[];
  /** season-long prop chance against the formula it replaced, last 7 days; above zero = the new one is better */
  propChance: Estimate | null;
  /** plays with 2 or more books on the same line, since tracking began. Returns are per $1 bet. */
  shopping: { n: number; used: number; best: number; cheap: Estimate | null } | null;
  /** share of yesterday's plays that have a result */
  graded: number;
  alarms: string[];
}

const WEEK = 7;
/** Alarms stay quiet on fewer plays than this, where luck swings too much. */
export const ALARM_MIN_PLAYS = 200;
/** Said and actual win rates this far apart, with luck ruled out, mean the chances are off. */
export const ALARM_DRIFT = 0.05;
export const ALARM_VOID_SHARE = 0.1;
/** "Cheap" = Flow's price beats the other books' average by this much implied probability. */
export const CHEAP_BY = 0.01;

const decided = (h: HistoryRow) => h.outcome === "win" || h.outcome === "loss";
const won = (h: HistoryRow) => h.outcome === "win";
const units = (h: HistoryRow, odds: number) => profitUnits(h.outcome as Outcome, odds) ?? 0;

const stats = (rows: HistoryRow[]) =>
  recordStats(
    rows.map((h) => ({
      outcome: h.outcome as Outcome | null,
      odds: h.odds,
      chance: historyChance(h),
      closeOdds: null,
    })),
  );

export function reportCard(db: Db, date: string): ReportCard {
  const rows = db
    .select()
    .from(playHistory)
    .where(and(lte(playHistory.date, date), eq(playHistory.onBoard, true)))
    .all();
  const between = (from: string, to: string) => rows.filter((h) => h.date >= from && h.date <= to);
  const day = between(date, date);
  const week = between(addDays(date, 1 - WEEK), date);

  const versions = new Map<string, HistoryRow[]>();
  for (const h of rows) versions.set(h.modelVersion, [...(versions.get(h.modelVersion) ?? []), h]);

  // judged on the live version's plays only, so a fixed problem stops alarming right away
  const live = week.filter((h) => h.modelVersion === MODEL_VERSION);
  const both = live.filter(
    (h) => decided(h) && h.chance != null && h.model != null && h.lineSource === "estimated",
  );
  const propChance = errorDrop(
    both.map((h) => ({
      game: h.gameId,
      won: won(h),
      current: estimatedLineChance(h.model, h.side)!,
      challenger: h.chance!,
    })),
  );

  return {
    date,
    day: stats(day),
    week: stats(week),
    weekBefore: stats(between(addDays(date, 1 - 2 * WEEK), addDays(date, -WEEK))),
    versions: [...versions]
      .map(([version, hs]) => ({
        version,
        stats: stats(hs),
        last: hs
          .map((h) => h.date)
          .sort()
          .at(-1)!,
      }))
      .sort((a, b) => b.last.localeCompare(a.last))
      .map(({ version, stats }) => ({ version, stats })),
    propChance,
    shopping: shopping(rows),
    graded: day.length ? day.filter((h) => h.outcome != null).length / day.length : 1,
    alarms: alarms(live, propChance),
  };
}

function shopping(rows: HistoryRow[]): ReportCard["shopping"] {
  const seen = rows.filter(
    (h) => decided(h) && h.odds != null && h.bestOdds != null && h.othersImplied != null,
  );
  if (!seen.length) return null;
  const mean = (f: (h: HistoryRow) => number) => seen.reduce((s, h) => s + f(h), 0) / seen.length;
  const cheap = seen.filter((h) => h.othersImplied! - impliedFromAmerican(h.odds!) >= CHEAP_BY);
  return {
    n: seen.length,
    used: mean((h) => units(h, h.odds!)),
    best: mean((h) => units(h, h.bestOdds!)),
    cheap: gameRange(cheap.map((h) => ({ game: h.gameId, value: units(h, h.odds!) }))),
  };
}

function alarms(live: HistoryRow[], propChance: Estimate | null): string[] {
  const out: string[] = [];
  if (propChance && propChance.n >= ALARM_MIN_PLAYS && propChance.high < 0)
    out.push(
      `The new prop chance did worse than the old one on ${propChance.n} plays this week. Consider going back to the last version.`,
    );

  const said = live.filter(decided).flatMap((h) => {
    const chance = historyChance(h);
    return chance == null ? [] : [{ game: h.gameId, value: (won(h) ? 1 : 0) - chance }];
  });
  const gap = gameRange(said);
  if (gap && gap.n >= ALARM_MIN_PLAYS && Math.abs(gap.mean) > ALARM_DRIFT && (gap.low > 0 || gap.high < 0))
    out.push(
      `Plays won ${points(Math.abs(gap.mean))} ${gap.mean < 0 ? "less" : "more"} often than Flow said this week (${gap.n} plays).`,
    );

  const props = live.filter((h) => h.kind === "prop" && h.outcome != null);
  const voids = props.filter((h) => h.outcome === "void").length / props.length;
  if (props.length >= ALARM_MIN_PLAYS && voids > ALARM_VOID_SHARE)
    out.push(`${pct(voids)} of this week's props never counted because the player sat out.`);
  return out;
}

const JOB = "report-card";
/** Below this, last night is still being graded. Not higher: a player who sat out takes 24 hours to confirm. */
const READY_SHARE = 0.7;

/**
 * Runs after each scheduled grading. Keeps the card in job_runs once last night is graded, at most once a day, and
 * returns it only then, so the Mac shows one banner a day. Yesterday is always the date judged.
 */
export function runReportCard(db: Db, timeZone: string, now = new Date()): ReportCard | null {
  const today = localDate(now, timeZone);
  const last = db
    .select({ at: jobRuns.startedAt })
    .from(jobRuns)
    .where(and(eq(jobRuns.job, JOB), gte(jobRuns.startedAt, addDays(today, -1))))
    .orderBy(desc(jobRuns.startedAt))
    .limit(1)
    .get();
  if (last && localDate(new Date(last.at), timeZone) === today) return null;
  const card = reportCard(db, addDays(today, -1));
  if (card.graded < READY_SHARE) return null;
  db.insert(jobRuns)
    .values({
      id: randomUUID(),
      job: JOB,
      trigger: "schedule",
      startedAt: now.toISOString(),
      finishedAt: now.toISOString(),
      status: card.alarms.length ? "partial" : "ok",
      summary: card as unknown as Record<string, unknown>,
    })
    .run();
  return card;
}

const pct = (x: number | null) => (x == null ? "-" : `${(x * 100).toFixed(1)}%`);
const signed = (x: number) => `${x < 0 ? "-" : "+"}${Math.abs(x * 100).toFixed(1)}%`;
const points = (x: number) => `${(x * 100).toFixed(1)} points`;
const money = (u: number) => `${u < 0 ? "-" : "+"}$${Math.abs(u * STAKE_DOLLARS).toFixed(2)}`;

const line = (label: string, s: RecordStats) =>
  s.won + s.lost
    ? `  ${label.padEnd(12)} ${`${s.won}-${s.lost}`.padEnd(10)} ${pct(s.winRate).padStart(6)}${s.priced ? `   ${money(s.units)} on ${s.priced} priced, return ${pct(s.roi)}` : "   no priced plays"}`
    : `  ${label.padEnd(12)} no graded plays`;

/** The Mac banner: one glance, alarms first. */
export function reportCardBanner(r: ReportCard): string {
  const d = r.day;
  const day =
    d.won + d.lost
      ? `Yesterday ${d.won}-${d.lost} (${pct(d.winRate)})${d.priced ? `, ${money(d.units)} on ${d.priced} priced` : ""}.`
      : "No graded plays yesterday.";
  return r.alarms.length ? `${r.alarms.join(" ")} ${day}` : `${day} No alarms.`;
}

export function describeReportCard(r: ReportCard): string {
  const c = r.propChance;
  const s = r.shopping;
  return [
    `Flow report card, ${r.date} (every play at $${STAKE_DOLLARS})`,
    line("That day", r.day),
    line("Last 7 days", r.week),
    line("7 before", r.weekBefore),
    ...(r.graded < 1 ? [`  ${pct(1 - r.graded)} of that day's plays have no result yet.`] : []),
    "",
    "By model version (newest first)",
    ...r.versions.map((v) => line(v.version, v.stats)),
    "",
    c
      ? `New prop chance against the old one, last 7 days: error ${c.mean < 0 ? "up" : "down"} ${Math.abs(c.mean).toFixed(4)} on ${c.n} plays (range ${c.low.toFixed(4)} to ${c.high.toFixed(4)}, above zero is better)`
      : "New prop chance: no graded plays yet",
    s
      ? `Shopping for price: ${s.n} plays, return ${signed(s.used)} at Flow's price, ${signed(s.best)} at the best price`
      : "Shopping for price: no graded plays with 2 or more books yet",
    ...(s?.cheap
      ? [
          `  When Flow's price beat the other books by a point: ${signed(s.cheap.mean)} on ${s.cheap.n} plays (range ${signed(s.cheap.low)} to ${signed(s.cheap.high)})`,
        ]
      : []),
    "",
    ...(r.alarms.length ? ["Alarms", ...r.alarms.map((a) => `  ! ${a}`)] : ["No alarms."]),
  ].join("\n");
}
