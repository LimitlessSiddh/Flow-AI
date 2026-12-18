import { addDays } from "@flow/core";
import {
  and,
  desc,
  eq,
  games as gamesT,
  gte,
  jobRuns,
  lt,
  ne,
  playHistory,
  plays as playsT,
  scanDrops,
  scans,
  type Db,
} from "@flow/db";
import { randomUUID } from "node:crypto";
import { NO_SCHEDULES } from "./scan.js";

/**
 * The daily check: looks over today's board and Flow's own logs for anything that costs good plays, so Siddh
 * never has to catch it himself. Read-only; it never changes a play, a price or a score.
 */
export interface Finding {
  /** alert: something is wrong or a good play is missing. note: worth a look, not urgent. */
  level: "alert" | "note";
  title: string;
  detail: string[];
}

export interface CheckReport {
  date: string;
  at: string;
  findings: Finding[];
}

/** Hits in the last 10 that count as "this player has been cashing it". */
export const HOT_LAST10 = 8;
/** A steady play: on the board on this many of the last 7 days, and won the last `STEADY_WINS` graded. */
export const STEADY_DAYS = 3;
export const STEADY_WINS = 3;
/** Board shrank under this share of its usual plays per game. */
export const SMALL_BOARD = 0.5;
export const LOW_CREDITS = 60;
/** Look back this many days for days with no scan at all. */
export const MISSED_LOOKBACK = 3;

/**
 * The 9 AM scan only runs if the Mac is awake then. This lets a job that runs often (closing prices, every
 * 10 minutes while awake) build today's board late instead of not at all: after 9 AM, if no scan has
 * finished or is running today. A scan that failed because no schedule loaded (offline) is retried on each
 * run; it spent nothing. Any other failure is not retried, so a broken scan can't burn odds credits all day.
 */
export function needsCatchUpScan(db: Db, date: string, localHour: number, scanHour = 9): boolean {
  if (localHour < scanHour) return false;
  const today = db.select().from(scans).where(eq(scans.date, date)).all();
  return today.every((s) => s.status === "failed" && failedOffline(s.steps));
}

/** The scan stopped because no schedule loaded (see NO_SCHEDULES in scan.ts). */
export const failedOffline = (steps: { text: string; level: string }[]) =>
  steps.some((st) => st.level === "error" && st.text.includes(NO_SCHEDULES));

/** A scan that got far enough to put a board up (or is still building one). */
const builtBoard = (db: Db, date: string) =>
  db
    .select({ id: scans.id })
    .from(scans)
    .where(and(eq(scans.date, date), ne(scans.status, "failed")))
    .get();

const list = (xs: string[], n = 8) => (xs.length > n ? [...xs.slice(0, n), `and ${xs.length - n} more`] : xs);

export function dailyCheck(db: Db, date: string, now = new Date()): CheckReport {
  const findings: Finding[] = [];
  const alert = (title: string, detail: string[] = []) => findings.push({ level: "alert", title, detail });
  const note = (title: string, detail: string[] = []) => findings.push({ level: "note", title, detail });

  const todayGames = db.select().from(gamesT).where(eq(gamesT.date, date)).all();
  const scan = db.select().from(scans).where(eq(scans.date, date)).orderBy(desc(scans.startedAt)).get();

  // 1. Did today's board get built?
  if (todayGames.length && !scan)
    alert("No scan ran today", [`${todayGames.length} games are on the slate.`]);
  if (scan?.status === "failed")
    alert("Today's scan failed", [scan.steps.filter((s) => s.level === "error").at(-1)?.text ?? ""]);
  if (scan?.status === "running" && minutesSince(scan.startedAt, now) > 30)
    alert("Today's scan is stuck", [`Started ${scan.startedAt} and never finished.`]);

  // 1b. Days the Mac slept through: no board at all, so nothing else here could warn about them.
  const missed: string[] = [];
  for (let i = 1; i <= MISSED_LOOKBACK; i++) {
    const d = addDays(date, -i);
    if (!builtBoard(db, d)) missed.push(d);
  }
  if (missed.length)
    alert("Days with no board", [
      `No board was built on ${missed.reverse().join(", ")}. The Mac was probably asleep, off or offline at 9 AM.`,
    ]);

  // 2. Warnings the scan wrote (sources down, prices missing, research failing).
  const warns = [...new Set((scan?.steps ?? []).filter((s) => s.level !== "info").map((s) => s.text))];
  if (warns.length) note("The scan hit problems", list(warns));

  const board = db.select().from(playsT).where(eq(playsT.date, date)).all();
  const drops = scan ? db.select().from(scanDrops).where(eq(scanDrops.scanId, scan.id)).all() : [];

  // 3. A league with games but nothing on the board.
  for (const lg of new Set(todayGames.map((g) => g.league))) {
    const n = board.filter((p) => p.league === lg).length;
    const g = todayGames.filter((x) => x.league === lg).length;
    if (scan && !n) alert(`No ${lg} plays today`, [`${g} ${lg} games on the slate, 0 plays on the board.`]);
  }

  // 4. Board much smaller than usual for the number of games.
  if (scan?.status === "done" && todayGames.length) {
    const perGame = board.length / todayGames.length;
    const past: number[] = [];
    for (let i = 1; i <= 14; i++) {
      const d = addDays(date, -i);
      const g = db.select({ id: gamesT.id }).from(gamesT).where(eq(gamesT.date, d)).all().length;
      const p = db
        .select({ id: playHistory.playId })
        .from(playHistory)
        .where(eq(playHistory.date, d))
        .all().length;
      if (g && p) past.push(p / g);
    }
    const usual = median(past);
    if (usual && perGame < usual * SMALL_BOARD)
      alert("The board is much smaller than usual", [
        `${board.length} plays for ${todayGames.length} games (${perGame.toFixed(1)} a game). Usually ${usual.toFixed(1)} a game.`,
      ]);
  }

  // 5. Games with no real prices (a team name the odds feed spells differently, or a feed gap).
  const odds = drops.filter((d) => d.stage === "odds");
  if (odds.length) alert("Games missing real prices", list(odds.map((d) => `${d.market}: ${d.reason}`)));

  // 6. Data that failed to load or players that didn't match.
  const roster = drops.filter((d) => d.stage === "roster" || d.stage === "data");
  if (roster.length) alert("Data failed to load", list(roster.map((d) => `${d.market}: ${d.reason}`)));
  const unmatched = drops.filter((d) => d.stage === "match");
  if (unmatched.length)
    note(
      "Players Flow couldn't match",
      list(
        [...new Set(unmatched.map((d) => d.subject ?? d.market))].map(
          (s) => `${s} (name differs between sources)`,
        ),
      ),
    );

  // 7. Hot props that got cut. A rule doing its job is a note; anything else is an alert.
  const hot = (d: (typeof drops)[number]) => d.last10Hits != null && d.last10Hits >= HOT_LAST10;
  const fmt = (d: (typeof drops)[number]) =>
    `${d.market}: hit ${d.last10Hits} of last ${d.last10Games}. ${d.reason}`;
  const cutHot = drops.filter(
    (d) => hot(d) && (d.stage === "line" || d.stage === "match" || d.stage === "rescan"),
  );
  if (cutHot.length) alert("Hot props cut from the board", list(cutHot.map(fmt)));
  const ruledHot = drops.filter((d) => hot(d) && d.stage === "rating");
  if (ruledHot.length) note("Hot props your rating rule kept off", list(ruledHot.map(fmt)));
  const weakHot = drops.filter((d) => hot(d) && d.stage === "signal");
  if (weakHot.length)
    note("Hot lately but Flow Signal under 55 (season numbers pull it down)", list(weakHot.map(fmt)));

  // 8. Steady plays missing today: on the board often this week and cashing, with a game today, but gone.
  if (scan) {
    const since = addDays(date, -7);
    const hist = db
      .select()
      .from(playHistory)
      .where(and(gte(playHistory.date, since), lt(playHistory.date, date), eq(playHistory.kind, "prop")))
      .all();
    const byKey = new Map<string, typeof hist>();
    for (const h of hist) {
      const k = `${h.league}|${h.subject}|${h.stat}|${h.side}`;
      byKey.set(k, [...(byKey.get(k) ?? []), h]);
    }
    const playingToday = (lg: string, team: string | null) =>
      !!team && todayGames.some((g) => g.league === lg && (g.home.code === team || g.away.code === team));
    const onBoard = new Set(board.map((p) => `${p.league}|${p.subject}|${p.stat}|${p.side}`));
    const missing: string[] = [];
    for (const [k, rows] of byKey) {
      const days = new Set(rows.map((r) => r.date)).size;
      const graded = rows
        .filter((r) => r.outcome === "win" || r.outcome === "loss")
        .sort((a, b) => b.date.localeCompare(a.date));
      const last = graded.slice(0, STEADY_WINS);
      const r = rows[0]!;
      if (
        days >= STEADY_DAYS &&
        last.length === STEADY_WINS &&
        last.every((x) => x.outcome === "win") &&
        playingToday(r.league, r.team) &&
        !onBoard.has(k)
      ) {
        const why = drops.find((d) => d.subject === r.subject && d.stat === r.stat);
        missing.push(
          `${r.subject} ${r.stat} ${r.side}: on the board ${days} of the last 7 days, won the last ${STEADY_WINS}. ${why ? `Today: ${why.reason}` : "No reason logged."}`,
        );
      }
    }
    if (missing.length) alert("Steady winners missing from today's board", list(missing));
  }

  // 9. Plays that left the board on a rescan.
  const gone = drops.filter((d) => d.stage === "rescan");
  if (gone.length)
    note("Plays that left the board on a rescan", list(gone.map((d) => `${d.market}: ${d.reason}`)));

  // 10. Odds credits.
  const credits = scan?.oddsCreditsRemaining;
  if (credits != null && credits < LOW_CREDITS)
    (credits < 25 ? alert : note)("Odds API credits are running low", [`${credits} left this month.`]);

  // 11. Grading backlog: plays from finished games still not graded after a day.
  const stale = db
    .select({ onBoard: playHistory.onBoard, outcome: playHistory.outcome })
    .from(playHistory)
    .where(and(lt(playHistory.date, addDays(date, -1)), gte(playHistory.date, addDays(date, -8))))
    .all()
    .filter((h) => h.onBoard && h.outcome == null);
  if (stale.length)
    alert("Plays still not graded", [`${stale.length} plays from the last week have no result yet.`]);

  return { date, at: now.toISOString(), findings };
}

/** Run the check and keep the result in job_runs (job "check"). */
export function runDailyCheck(db: Db, date: string, trigger: "schedule" | "manual", now = new Date()) {
  const report = dailyCheck(db, date, now);
  const alerts = report.findings.filter((f) => f.level === "alert").length;
  db.insert(jobRuns)
    .values({
      id: randomUUID(),
      job: "check",
      trigger,
      startedAt: report.at,
      finishedAt: new Date().toISOString(),
      status: alerts ? "partial" : "ok",
      summary: report as unknown as Record<string, unknown>,
    })
    .run();
  return report;
}

export function describeCheck(r: CheckReport): string {
  if (!r.findings.length) return `Daily check ${r.date}: all clear.`;
  const lines = [`Daily check ${r.date}:`];
  for (const f of [...r.findings].sort((a, b) => (a.level === b.level ? 0 : a.level === "alert" ? -1 : 1))) {
    lines.push(`${f.level === "alert" ? "!!" : " -"} ${f.title}`);
    for (const d of f.detail) if (d) lines.push(`     ${d}`);
  }
  return lines.join("\n");
}

function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const minutesSince = (iso: string, now: Date) => (now.getTime() - new Date(iso).getTime()) / 60_000;
