import { addDays, localDate } from "@flow/core";
import {
  and,
  desc,
  eq,
  gte,
  isNull,
  jobRuns,
  like,
  lte,
  picks as picksT,
  playHistory,
  plays as playsT,
  results as resultsT,
  settings,
  sql,
  type Db,
  type JobRunRow,
} from "@flow/db";
import { randomUUID } from "node:crypto";
import type { Config } from "../config.js";
import type { ScanDeps } from "../scan.js";
import { settleDate } from "../settle.js";
import { bookOrderOf } from "../prices.js";
import { freePropsForOpenBets } from "../propPrices.js";
import { captureCloses, recoverCloses, type CloseConfig } from "./close.js";
import { fillPickPrices } from "./pickPrices.js";
import { UNGRADED_AFTER_HOURS } from "./report.js";

/** Each grading run looks back this far for plays that still have no result (late stats, postponed games). */
export const GRADE_LOOKBACK_DAYS = 7;
/** A `running` row older than this is a run that died (Mac slept mid-run, process killed); it no longer locks. */
export const STALE_LOCK_MIN = 30;
/** Job history older than this is deleted by the grading run. */
export const KEEP_RUNS_DAYS = 60;

export type JobName = "grade" | "close";
export type JobTrigger = "schedule" | "manual" | "app";
export type JobStatus = "running" | "ok" | "partial" | "failed" | "skipped";

export interface DateGrade {
  date: string;
  picks: number;
  history: number;
  plays: number;
  error?: string;
}

export interface GradeRunSummary {
  dates: DateGrade[];
  /** rows that got a result in this run, across every date */
  graded: { picks: number; history: number; plays: number };
  /** ungraded rows whose games haven't finished yet (tonight's games, postponed games) */
  waiting: number;
  /** ungraded rows whose games should be over: the stats source had no answer, so check them by hand */
  needsLook: number;
  /** closing prices read from ESPN after the game because Flow missed them live */
  recovered?: number;
}

export interface JobResult<T> {
  id: string | null;
  status: JobStatus;
  summary: T | null;
  error?: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Runs a job with a lock and a row in `job_runs`. If the same job is already running (the app and the
 * scheduler overlapping), this run is skipped and nothing is written. A run that never finished is treated as
 * dead after STALE_LOCK_MIN minutes, marked failed, and no longer blocks.
 */
export async function runJob<T>(
  db: Db,
  job: JobName,
  trigger: JobTrigger,
  now: () => Date,
  fn: () => Promise<{ summary: T; status?: Exclude<JobStatus, "running" | "skipped"> }>,
): Promise<JobResult<T>> {
  const id = randomUUID();
  const started = now();
  const staleBefore = new Date(started.getTime() - STALE_LOCK_MIN * 60_000).toISOString();

  // claim the lock in one transaction so two processes can't both start
  const claimed = db.transaction((tx) => {
    const running = tx
      .select()
      .from(jobRuns)
      .where(and(eq(jobRuns.job, job), eq(jobRuns.status, "running")))
      .all();
    for (const r of running) {
      if (r.startedAt >= staleBefore) return false;
      tx.update(jobRuns)
        .set({ status: "failed", finishedAt: started.toISOString(), error: "Stopped before it finished" })
        .where(eq(jobRuns.id, r.id))
        .run();
    }
    tx.insert(jobRuns)
      .values({ id, job, trigger, startedAt: started.toISOString(), status: "running" })
      .run();
    return true;
  });
  if (!claimed) return { id: null, status: "skipped", summary: null };

  try {
    const { summary, status = "ok" } = await fn();
    db.update(jobRuns)
      .set({ status, summary: summary as Record<string, unknown>, finishedAt: now().toISOString() })
      .where(eq(jobRuns.id, id))
      .run();
    return { id, status, summary };
  } catch (e) {
    const error = errText(e);
    db.update(jobRuns)
      .set({ status: "failed", error, finishedAt: now().toISOString() })
      .where(eq(jobRuns.id, id))
      .run();
    return { id, status: "failed", summary: null, error };
  }
}

/** Dates in [from, to] that still have a play, history row or pick without a result. Oldest first. */
export function openDates(db: Db, from: string, to: string): string[] {
  const dates = new Set<string>();
  db.select({ d: playsT.date })
    .from(playsT)
    .leftJoin(resultsT, eq(resultsT.playId, playsT.id))
    .where(and(gte(playsT.date, from), lte(playsT.date, to), isNull(resultsT.playId)))
    .groupBy(playsT.date)
    .all()
    .forEach((r) => dates.add(r.d));
  db.select({ d: playHistory.date })
    .from(playHistory)
    .where(and(gte(playHistory.date, from), lte(playHistory.date, to), isNull(playHistory.outcome)))
    .groupBy(playHistory.date)
    .all()
    .forEach((r) => dates.add(r.d));
  db.select({ d: picksT.date })
    .from(picksT)
    .where(and(gte(picksT.date, from), lte(picksT.date, to), isNull(picksT.outcome)))
    .groupBy(picksT.date)
    .all()
    .forEach((r) => dates.add(r.d));
  return [...dates].sort();
}

/** Count ungraded on-board history rows and picks, split into "game not over yet" and "should be over". */
export function ungradedCounts(db: Db, now: Date): { waiting: number; needsLook: number } {
  const cutoff = new Date(now.getTime() - UNGRADED_AFTER_HOURS * 3_600_000).toISOString();
  const count = (rows: { startTime: string | null }[]) => {
    let waiting = 0;
    let needsLook = 0;
    for (const r of rows) {
      if (r.startTime != null && r.startTime < cutoff) needsLook++;
      else waiting++;
    }
    return { waiting, needsLook };
  };
  const h = count(
    db
      .select({ startTime: playHistory.startTime })
      .from(playHistory)
      .where(and(isNull(playHistory.outcome), eq(playHistory.onBoard, true)))
      .all(),
  );
  const p = count(
    db.select({ startTime: picksT.startTime }).from(picksT).where(isNull(picksT.outcome)).all(),
  );
  return { waiting: h.waiting + p.waiting, needsLook: h.needsLook + p.needsLook };
}

/**
 * The nightly grading run: grades every date in the last GRADE_LOOKBACK_DAYS that still has open plays or
 * picks, oldest first, plus yesterday (so last night's final scores land on the board). One date failing
 * doesn't stop the others. Safe to run any number of times: settleDate only fills in rows without a result
 * and never touches a result you set yourself.
 */
export async function gradeOpenPlays(
  db: Db,
  cfg: Pick<Config, "timezone" | "bookmakers">,
  deps: Pick<ScanDeps, "sources" | "espnCloses" | "now">,
  trigger: JobTrigger,
  lookbackDays = GRADE_LOOKBACK_DAYS,
): Promise<JobResult<GradeRunSummary>> {
  return runJob(db, "grade", trigger, deps.now, async () => {
    const today = localDate(deps.now(), cfg.timezone);
    const dates = [
      ...new Set([...openDates(db, addDays(today, -lookbackDays), today), addDays(today, -1)]),
    ].sort();
    const out: GradeRunSummary = {
      dates: [],
      graded: { picks: 0, history: 0, plays: 0 },
      waiting: 0,
      needsLook: 0,
    };
    for (const date of dates) {
      try {
        const r = await settleDate(db, deps.sources, date, deps.now());
        out.dates.push({ date, ...r });
        out.graded.picks += r.picks;
        out.graded.history += r.history;
        out.graded.plays += r.plays;
      } catch (e) {
        out.dates.push({ date, picks: 0, history: 0, plays: 0, error: errText(e) });
      }
    }
    out.recovered = (
      await recoverCloses(db, deps, cfg, { from: addDays(today, -lookbackDays), to: today })
    ).updated;
    Object.assign(out, ungradedCounts(db, deps.now()));
    pruneRuns(db, deps.now());
    return { summary: out, status: out.dates.some((d) => d.error) ? "partial" : "ok" };
  });
}

/**
 * Closing prices from the scheduler, then a price for any bet still missing one. Cheap when there's nothing to do: with no game starting within the
 * window it reads the database and stops, with no network call. Only runs that found games are recorded.
 */
export async function closeSoonGames(
  db: Db,
  cfg: CloseConfig,
  deps: Pick<ScanDeps, "espnLines" | "espnProps" | "odds" | "now">,
  trigger: JobTrigger,
): Promise<{ games: number; updated: number; skipped?: boolean }> {
  let result = { games: 0, updated: 0 };
  const run = await runJob(db, "close", trigger, deps.now, async () => {
    result = await captureCloses(db, deps, cfg);
    await freePropsForOpenBets(db, deps, bookOrderOf(cfg));
    fillPickPrices(db, bookOrderOf(cfg), {}, deps.now());
    return { summary: result };
  });
  if (run.status === "skipped") return { ...result, skipped: true };
  if (run.status === "failed") throw new Error(run.error);
  // don't keep 144 empty rows a day
  if (run.id && result.games === 0) db.delete(jobRuns).where(eq(jobRuns.id, run.id)).run();
  return result;
}

function pruneRuns(db: Db, now: Date) {
  const before = new Date(now.getTime() - KEEP_RUNS_DAYS * 86_400_000).toISOString();
  db.delete(jobRuns)
    .where(and(sql`${jobRuns.startedAt} < ${before}`, sql`${jobRuns.status} != 'running'`))
    .run();
  // markers that stop a second paid prop-close call for the same game
  db.delete(settings)
    .where(and(like(settings.key, "prop_close_tried:%"), sql`${settings.value} < ${before}`))
    .run();
}

/** The most recent finished-or-running run of a job, for the health check and the app. */
export function lastRun(db: Db, job: JobName): JobRunRow | undefined {
  return db
    .select()
    .from(jobRuns)
    .where(eq(jobRuns.job, job))
    .orderBy(desc(jobRuns.startedAt))
    .limit(1)
    .get();
}

/** One line for the Mac notification and the log, in plain words. */
export function describeGradeRun(s: GradeRunSummary): string {
  const n = s.graded.history + s.graded.picks;
  const parts = [
    n
      ? `Graded ${s.graded.history} Flow play${s.graded.history === 1 ? "" : "s"} and ${s.graded.picks} of your pick${s.graded.picks === 1 ? "" : "s"}.`
      : "Nothing new to grade.",
  ];
  if (s.recovered)
    parts.push(`Recovered ${s.recovered} missed closing price${s.recovered === 1 ? "" : "s"}.`);
  if (s.needsLook) parts.push(`${s.needsLook} need${s.needsLook === 1 ? "s" : ""} a look.`);
  if (s.waiting) parts.push(`${s.waiting} still waiting on games.`);
  return parts.join(" ");
}
