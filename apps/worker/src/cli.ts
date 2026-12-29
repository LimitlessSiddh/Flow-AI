import { addDays, isIsoDate, LEAGUES, localDate, localHour, pickLeaks, type League } from "@flow/core";
import { openDb, picks, scans, eq } from "@flow/db";
import {
  closeSoonGames,
  defaultDeps,
  describeCheck,
  describePropFit,
  describeReportCard,
  describeReview,
  fitProps,
  loadSeasons,
  propSamples,
  modelReview,
  reportCard,
  reportCardBanner,
  runReportCard,
  needsCatchUpScan,
  NO_SCHEDULES,
  runDailyCheck,
  describeGradeRun,
  getRecord,
  gradeOpenPlays,
  bookOrderOf,
  fillPickChances,
  fillPickPrices,
  importPicks,
  loadConfig,
  MANUAL_BOOK,
  migrateTrackedPlays,
  ratingRuleReport,
  importRatings,
  importBookCheck,
  importWaitingChecks,
  describeBookCheck,
  describeResearch,
  importResearch,
  importWaitingResearch,
  refreshRatings,
  recoverCloses,
  runScan,
  type RatingsFile,
  settleDate,
} from "@flow/engine";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { doctor } from "./doctor.js";
import {
  defaultPaths,
  install,
  jobSpecs,
  notify,
  onBattery,
  powerReminder,
  remove,
  status,
  trimLog,
} from "./schedule.js";

const HELP = `Flow worker

  pnpm scan [YYYY-MM-DD] [--no-research] [--league NBA,NHL]
      Build the board for a date (default: today). Your Mac runs this at 9 AM.
  pnpm settle [YYYY-MM-DD]
      Grade a date's plays, Flow's history and your picks once games are final (default: yesterday).
  pnpm grade
      Grade every play and pick still open from the last 7 days. Your Mac runs this at 2, 5 and 8 AM.
  pnpm close
      Save closing prices for games starting in the next 40 minutes. Runs every 10 minutes in the background.
  pnpm close --recover YYYY-MM-DD
      Fill missed closing game lines since a date from ESPN, free. Grading does this by itself for the last 7 days.
  pnpm schedule [install|remove|status]
      Set up (or remove) the background jobs on this Mac, so the morning scan, grading and closing prices run
      with Flow closed.
  pnpm record [YYYY-MM-DD]
      Print your record and Flow's record up to a date (default: today).
  pnpm review [--from YYYY-MM-DD] [YYYY-MM-DD]
      Weekly model review: your picks by price and Signal, Flow's board by Signal and Best-first rank, whether
      Flow's chances are honest, and the best-fitting form weight. Read-only.
  pnpm report-card [YYYY-MM-DD]
      How Flow's plays did that day and week (default: yesterday), each model version, shopping for price, and
      alarms. Read-only. The Mac runs it once a day after grading and shows one banner.
  pnpm fit-props [--from YYYY-MM-DD]
      Re-learn the prop chance from this season's box scores and check it on games it never saw (default: the last
      4 weeks). Prints the result; it never changes the model.
  pnpm picks chances
      Add Flow's chance to picks that have none, from the board play for the same market (redone at your line).
  pnpm picks prices
      Add the price Flow saved to picks that have none (same player, stat, side, line and day). Runs by itself too.
  pnpm picks import <file.json>
      Log bets from a file: { "picks": [{ "date", "league", "kind", "subject", "stat", "side", "line", "odds", "outcome" }] }
      Optional per pick: "book" (e.g. "betmgm_ca_on" when Betway had no price) and "parlay" (same id on every leg).
  pnpm ratings [--force] [--league NBA,NHL]
      Refresh video game overalls (NBA 2K, Madden, NHL) shown next to player names. Scans do this every 3 days.
  pnpm ratings import <file.json>
      Save full NBA 2K rosters read from 2kratings.com in a browser: { league, game, source, readAt, players }.
  pnpm rating-rule
      Check the rating rule (no Overs under 80 overall, no Unders 80+) against graded picks and Flow's plays.
  pnpm book-check <file.json>
      Load what a sportsbook listed, so the board can show which plays it has. Files dropped in data/book-checks
      load by themselves within 10 minutes.
  pnpm research <file.json>
      Load claims and paper bets for the Research page. Files dropped in data/research load by themselves within 10
      minutes.
  pnpm health
      Check every data source and your research tool from this computer.
  pnpm daily-check [YYYY-MM-DD]
      Look over a day's board for anything that cost good plays: missing scans, games without prices, data that
      failed, hot props that got cut, steady winners that disappeared. Runs after the 9 AM scan and at 11 AM.
  pnpm power-check
      Say if the Mac is on battery. At 10 PM the Mac runs this and shows a plug-in reminder when it is.
`;

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const cfg = loadConfig();
  const today = localDate(new Date(), cfg.timezone);
  const date = rest.find(isIsoDate);
  const flag = (f: string) => rest.includes(f);
  const leaguesArg = rest[rest.indexOf("--league") + 1];
  const leagues =
    rest.includes("--league") && leaguesArg
      ? (leaguesArg
          .toUpperCase()
          .split(",")
          .filter((l) => (LEAGUES as readonly string[]).includes(l)) as League[])
      : undefined;

  if (cmd === "doctor") return doctor(cfg);
  if (cmd === "schedule") return schedule(rest[0]);
  if (cmd === "power-check") {
    const msg = powerReminder(onBattery(), localHour(new Date(), cfg.timezone));
    const at = new Date().toLocaleString("en-CA", { timeZone: cfg.timezone, hour12: false });
    console.log(`${at}  ${msg ?? "Plugged in (or outside 8 PM to midnight), so no reminder."}`);
    if (msg && flag("--scheduled")) notify("Flow", msg);
    return;
  }
  if (
    ![
      "scan",
      "settle",
      "grade",
      "close",
      "record",
      "picks",
      "ratings",
      "rating-rule",
      "daily-check",
      "review",
      "fit-props",
      "report-card",
      "book-check",
      "research",
    ].includes(cmd ?? "")
  ) {
    console.log(HELP);
    return;
  }

  const db = openDb(cfg.databasePath);
  const deps = defaultDeps(cfg);
  const o = { bookOrder: [MANUAL_BOOK, ...cfg.bookmakers], preferredBook: cfg.preferredBook };
  migrateTrackedPlays(db, o);

  const scheduled = flag("--scheduled");
  const stamp = () => new Date().toLocaleString("en-CA", { timeZone: cfg.timezone, hour12: false });
  if (scheduled) for (const j of jobSpecs(defaultPaths())) trimLog(j.log);

  /** Once a day: build last night's report card, print it and show a banner. False when there's none to show. */
  const showReportCard = () => {
    const card = runReportCard(db, cfg.timezone);
    if (!card) return false;
    console.log(describeReportCard(card));
    notify(card.alarms.length ? "Flow model alarm" : "Flow report card", reportCardBanner(card));
    return true;
  };

  if (cmd === "grade") {
    const r = await gradeOpenPlays(db, cfg, deps, scheduled ? "schedule" : "manual");
    if (r.status === "skipped") {
      console.log(`${stamp()}  Grading is already running; skipped.`);
      // the app is grading: last night's card still comes out if enough plays have a result
      if (scheduled) showReportCard();
      return;
    }
    if (!r.summary) {
      console.error(`${stamp()}  Grading failed: ${r.error}`);
      process.exitCode = 1;
      return;
    }
    for (const d of r.summary.dates)
      console.log(
        `${stamp()}  ${d.date}: ${d.error ? `failed (${d.error})` : `${d.history} Flow plays, ${d.picks} picks, ${d.plays} board plays`}`,
      );
    const line = describeGradeRun(r.summary);
    console.log(`${stamp()}  ${line}`);
    if (scheduled && !showReportCard() && r.summary.graded.history + r.summary.graded.picks > 0)
      notify("Flow", line);
    if (r.status === "partial") process.exitCode = 1;
    return;
  }

  if (cmd === "book-check") {
    if (!rest[0]) throw new Error("Usage: pnpm book-check <file.json>");
    const path = resolve(process.env.INIT_CWD ?? process.cwd(), rest[0]);
    console.log(
      describeBookCheck(importBookCheck(db, JSON.parse(readFileSync(path, "utf8")), bookOrderOf(cfg))),
    );
    return;
  }

  if (cmd === "research") {
    if (!rest[0]) throw new Error("Usage: pnpm research <file.json>");
    const path = resolve(process.env.INIT_CWD ?? process.cwd(), rest[0]);
    console.log(describeResearch(importResearch(db, JSON.parse(readFileSync(path, "utf8")))));
    return;
  }

  if (cmd === "close" && flag("--recover")) {
    const from = rest.find(isIsoDate);
    if (!from) throw new Error("Usage: pnpm close --recover YYYY-MM-DD");
    const r = await recoverCloses(db, deps, cfg, { from, to: today });
    console.log(`Recovered ${r.updated} missed closing prices from ${r.games} finished games.`);
    return;
  }

  if (cmd === "close") {
    for (const c of [
      ...importWaitingChecks(db, cfg.bookCheckDir, bookOrderOf(cfg)),
      ...importWaitingResearch(db, cfg.researchDir),
    ])
      console.log(`${stamp()}  ${c.name}: ${c.text}`);
    const r = await closeSoonGames(db, cfg, deps, scheduled ? "schedule" : "manual");
    // the scheduler runs this every 10 minutes; only log runs that did something
    if (!scheduled || r.games)
      console.log(
        r.skipped
          ? `${stamp()}  Closing prices are already being saved; skipped.`
          : `${stamp()}  Saved ${r.updated} closing prices for ${r.games} games starting soon.`,
      );
    // The Mac slept through 9 AM: build today's board now (once), then run the daily check.
    const hour = Number(
      new Date().toLocaleString("en-CA", { timeZone: cfg.timezone, hour: "2-digit", hour12: false }),
    );
    if (scheduled && needsCatchUpScan(db, today, hour)) {
      console.log(`${stamp()}  No board yet today. Scanning now.`);
      try {
        await runScan(db, cfg, today, deps, {});
      } catch (e) {
        // Offline (no schedule loaded): nothing was saved; the next run in 10 minutes tries again, quietly.
        console.log(`${stamp()}  Scan didn't finish (${e instanceof Error ? e.message : String(e)}).`);
        return;
      }
      notify("Flow", `Today's board is ready (${today}). Built late.`);
      const check = runDailyCheck(db, today, "schedule");
      console.log(describeCheck(check));
      alertCheck(check, true);
    }
    return;
  }

  if (cmd === "ratings" && rest[0] === "import") {
    const file = rest[1];
    if (!file) throw new Error("Usage: pnpm ratings import <file.json>");
    const data = JSON.parse(
      readFileSync(resolve(process.env.INIT_CWD ?? process.cwd(), file), "utf8"),
    ) as RatingsFile;
    const n = importRatings(db, data);
    console.log(`${data.league}: saved ${n} ${data.game} ratings from ${data.source} (read ${data.readAt})`);
    return;
  }

  if (cmd === "ratings") {
    const res = await refreshRatings(db, deps.ratings, { leagues, force: flag("--force") });
    for (const r of res) {
      if (r.status === "updated") console.log(`${r.league}: saved ${r.count} ${r.game} ratings`);
      else if (r.status === "fresh")
        console.log(`${r.league}: ${r.count} ratings, updated recently (--force to refresh)`);
      else {
        console.error(`${r.league}: couldn't update ratings (${r.error})`);
        process.exitCode = 1;
      }
    }
    return;
  }

  if (cmd === "rating-rule") {
    const r = ratingRuleReport(db);
    const pct = (x: number | null) => (x == null ? "  -  " : `${(x * 100).toFixed(0)}%`.padStart(4));
    for (const [title, rows] of [
      ["Your picks", r.picks],
      ["Every Flow play", r.flow],
    ] as const) {
      console.log(`\n${title} (graded player props, today's ratings)`);
      for (const b of rows)
        console.log(
          `  ${b.label.padEnd(16)} ${pct(b.hitRate)}  ${b.wins}-${b.losses}${b.ruledOut ? "  (rule keeps these off)" : ""}`,
        );
    }
    return;
  }

  if (cmd === "record") {
    const to = date ?? today;
    const pct = (x: number | null) => (x == null ? "-" : `${(x * 100).toFixed(1)}%`);
    for (const view of ["picks", "all"] as const) {
      const r = getRecord(db, { view, from: null, to });
      const s = r.stats;
      const sign = r.profit >= 0 ? "+" : "-";
      console.log(view === "picks" ? "Your picks" : "Every play Flow showed");
      console.log(
        `  ${s.won}-${s.lost}${s.push ? `-${s.push}` : ""} (${s.pending} waiting), win rate ${pct(s.winRate)}`,
      );
      console.log(
        `  Profit at $${r.stake} a play: ${sign}$${Math.abs(r.profit).toFixed(2)} over ${s.priced} priced plays, ROI ${pct(s.roi)}`,
      );
      if (r.ungraded)
        console.log("  " + r.ungraded + " couldn't be graded from the stats source. Check them by hand.");
      if (s.clv.n) console.log(`  Beat the closing price on ${s.clv.beat} of ${s.clv.n}`);
    }
    return;
  }

  if (cmd === "review") {
    const fromArg = rest[rest.indexOf("--from") + 1];
    const from = rest.includes("--from") && fromArg && isIsoDate(fromArg) ? fromArg : null;
    const to = rest.filter((x) => x !== from).find(isIsoDate) ?? today;
    console.log(describeReview(modelReview(db, { from, to })));
    return;
  }

  if (cmd === "report-card") {
    console.log(describeReportCard(reportCard(db, date ?? addDays(today, -1))));
    return;
  }

  if (cmd === "fit-props") {
    const from = flag("--from") && date ? date : addDays(today, -28);
    const { players, failed } = await loadSeasons(db, deps.sources, today);
    if (failed) console.log(`Couldn't load ${failed} players; left them out.`);
    console.log(describePropFit(fitProps(propSamples(players), from)));
    return;
  }

  if (cmd === "picks" && rest[0] === "chances") {
    const { filled, missing } = fillPickChances(db);
    console.log(`Added Flow's chance to ${filled} picks. ${missing} had no Flow play to work from.`);
    return;
  }

  if (cmd === "picks" && rest[0] === "prices") {
    const filled = fillPickPrices(db, o.bookOrder);
    for (const p of filled)
      console.log(
        `  ${p.date} ${p.subject}  ${p.odds} at ${p.book}${p.from === "close" ? " (closing price)" : ""}`,
      );
    console.log(`Added a price to ${filled.length} picks.`);
    return;
  }

  if (cmd === "picks") {
    const file = rest[0] === "import" ? rest[1] : undefined;
    if (!file) {
      console.log(HELP);
      process.exitCode = 1;
      return;
    }
    // pnpm runs scripts from apps/worker; read the path from where you typed the command
    const path = resolve(process.env.INIT_CWD ?? process.cwd(), file);
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
    // your record before this file, for the warnings below
    const past = db.select().from(picks).all();
    const { logged, errors } = await importPicks(db, deps.sources, raw, o);
    for (const p of logged) {
      const what =
        p.kind === "prop"
          ? `${p.stat} ${p.side} ${p.line}`
          : p.kind === "spread"
            ? `spread ${p.line}`
            : p.kind;
      console.log(`  ok  ${p.date} ${p.subject} ${what}${p.outcome ? ` (${p.outcome})` : ""}`);
      for (const leak of pickLeaks(p, past)) console.log(`      ! ${leak}`);
    }
    for (const e of errors) console.log(`  x   ${e}`);
    console.log(`Logged ${logged.length} picks${errors.length ? `, ${errors.length} need fixing` : ""}.`);
    if (errors.length) process.exitCode = 1;
    return;
  }

  if (cmd === "scan") {
    const d = date ?? today;
    console.log(`Scanning ${d}...`);
    if (scheduled) console.log(`${stamp()}  Morning scan for ${d}`);
    const id = await runScan(db, cfg, d, deps, { research: !flag("--no-research"), leagues }).catch((e) => {
      if (scheduled && e instanceof Error && e.message === NO_SCHEDULES)
        console.log(`${stamp()}  ${NO_SCHEDULES}. Trying again every 10 minutes while the Mac is awake.`);
      throw e;
    });
    const s = db.select().from(scans).where(eq(scans.id, id)).get()!;
    for (const st of s.steps)
      console.log(`${st.level === "info" ? " " : st.level === "warn" ? "!" : "x"} ${st.text}`);
    if (scheduled) notify("Flow", `Today's board is ready (${d}).`);
    const check = runDailyCheck(db, d, scheduled ? "schedule" : "manual");
    console.log(describeCheck(check));
    alertCheck(check, scheduled);
    if (s.oddsCreditsRemaining != null)
      console.log(`  Odds API credits left this month: ${s.oddsCreditsRemaining}`);
    return;
  }

  if (cmd === "daily-check") {
    const d = date ?? today;
    const check = runDailyCheck(db, d, scheduled ? "schedule" : "manual");
    console.log(`${scheduled ? stamp() + "  " : ""}${describeCheck(check)}`);
    alertCheck(check, scheduled);
    return;
  }

  const d = date ?? addDays(today, -1);
  const n = await settleDate(db, deps.sources, d);
  console.log(`Graded ${d}: ${n.picks} of your picks, ${n.history} Flow plays, ${n.plays} on the board.`);
}

/** A banner when the daily check finds something that needs a look. */
function alertCheck(r: ReturnType<typeof runDailyCheck>, scheduled: boolean) {
  const alerts = r.findings.filter((f) => f.level === "alert");
  if (!scheduled || !alerts.length) return;
  notify("Flow daily check", `${alerts.length} to look at: ${alerts.map((a) => a.title).join("; ")}`);
}

function schedule(action = "status") {
  if (action === "install") {
    for (const l of install()) console.log(`  ok  ${l}`);
    console.log(
      "The board scans at 9 AM. Grading runs at 2, 5 and 8 AM (and when you log in). Closing prices every 10 minutes. A plug-in reminder at 10 PM if the Mac is on battery.",
    );
    return;
  }
  if (action === "remove") {
    for (const l of remove()) console.log(`  ok  ${l}`);
    return;
  }
  for (const s of status()) {
    const state = !s.installed
      ? "not installed (pnpm schedule install)"
      : s.staleNode
        ? "points at an old Node version (run pnpm schedule install again)"
        : s.loaded
          ? `on${s.lastExit ? `, last exit ${s.lastExit}` : ""}`
          : "installed but not loaded (run pnpm schedule install again)";
    console.log(`  ${s.label}: ${state}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
