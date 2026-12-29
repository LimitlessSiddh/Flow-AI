import { describe, expect, it } from "vitest";
import { jobRuns, openDb, picks as picksT, playHistory, settings, eq, type Db } from "@flow/db";
import type { Game, LeagueSource, OddsApi, Quote, TeamGameResult, TeamRef } from "@flow/data";
import { loadConfig } from "../config.js";
import { runScan, type ScanDeps } from "../scan.js";
import { logPick, updatePick } from "./picks.js";
import {
  closeSoonGames,
  describeGradeRun,
  gradeOpenPlays,
  openDates,
  runJob,
  STALE_LOCK_MIN,
} from "./nightly.js";

const BOS: TeamRef = { code: "BOS", name: "Boston Celtics", sourceId: "2" };
const ORL: TeamRef = { code: "ORL", name: "Orlando Magic", sourceId: "19" };
const MIA: TeamRef = { code: "MIA", name: "Miami Heat", sourceId: "14" };
const NYK: TeamRef = { code: "NYK", name: "New York Knicks", sourceId: "18" };

const mk = (date: string, start: string, home: TeamRef, away: TeamRef): Game => ({
  id: `nba-${date}-${away.code}-${home.code}`.toLowerCase(),
  league: "NBA",
  date,
  startTime: start,
  status: "scheduled",
  home,
  away,
  sourceId: `espn:${date}`,
});
// two nights: the 25th and the 27th. Siddh's Mac is off on the 26th, so nothing grades until the 28th.
const g25 = mk("2026-11-25", "2026-11-26T00:00:00Z", ORL, BOS);
const g27 = mk("2026-11-27", "2026-11-28T00:30:00Z", NYK, MIA);

const form = (wins: boolean[]): TeamGameResult[] =>
  wins.map((w, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    opponent: "XXX",
    home: i % 2 === 0,
    scored: w ? 115 : 101,
    allowed: w ? 104 : 110,
  }));

function setup() {
  const clock = { now: new Date("2026-11-27T17:00:00Z") };
  const final = new Set<string>();
  const calls = { games: 0, events: 0, props: 0 };
  const quotes: Quote[] = [
    {
      kind: "moneyline",
      side: "MIA",
      odds: 120,
      book: "betmgm_ca_on",
      bookTitle: "BetMGM",
      gameId: g27.id,
      line: null,
      retrievedAt: "",
    },
    {
      kind: "moneyline",
      side: "NYK",
      odds: -140,
      book: "betmgm_ca_on",
      bookTitle: "BetMGM",
      gameId: g27.id,
      line: null,
      retrievedAt: "",
    },
  ];
  const nba: LeagueSource = {
    league: "NBA",
    games: async (date) => {
      calls.games++;
      return [g25, g27]
        .filter((g) => g.date === date)
        .map((g) =>
          final.has(g.id) ? { ...g, status: "final" as const, homeScore: 100, awayScore: 110 } : g,
        );
    },
    teamResults: async (t) =>
      form(Array.from({ length: 10 }, (_, i) => (t.code === "MIA" ? i % 4 !== 0 : i % 3 === 0))),
    roster: async () => [],
    playerLog: async () => [],
  };
  const none = (league: "NFL" | "NHL"): LeagueSource => ({
    league,
    games: async () => [],
    teamResults: async () => [],
    roster: async () => [],
    playerLog: async () => [],
  });
  const odds = {
    credits: { remaining: null as number | null, used: null },
    events: async () => {
      calls.events++;
      return [{ id: "ev1", home: NYK.name, away: MIA.name, commence: g27.startTime }];
    },
    props: async () => {
      calls.props++;
      odds.credits.remaining = 300;
      return []; // the book has no price for this player
    },
  };
  const deps: ScanDeps = {
    sources: { NBA: nba, NFL: none("NFL"), NHL: none("NHL") },
    odds: odds as unknown as OddsApi,
    espnLines: async () => quotes,
    research: null,
    now: () => clock.now,
  };
  return { db: openDb(":memory:"), deps, clock, final, calls, odds };
}

const cfg = { ...loadConfig({}), estimatedLines: false, timezone: "America/Toronto" };
const o = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: "Betway" };

async function logBets(db: Db, deps: ScanDeps, now: Date) {
  await logPick(
    db,
    deps.sources,
    { date: "2026-11-25", league: "NBA", kind: "moneyline", subject: "Celtics", odds: "-150" },
    o,
    now,
  );
  await logPick(
    db,
    deps.sources,
    { date: "2026-11-27", league: "NBA", kind: "moneyline", subject: "Heat", odds: "+120" },
    o,
    now,
  );
}

describe("Nightly grading", () => {
  it("catches up every open night, oldest first, and a second run changes nothing", async () => {
    const h = setup();
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    await logBets(h.db, h.deps, h.clock.now);
    const history = h.db.select().from(playHistory).all().length;
    expect(history).toBeGreaterThan(0);

    // the Mac wakes on the 28th at 9 AM: both nights' games are over
    h.clock.now = new Date("2026-11-28T14:00:00Z");
    h.final.add(g25.id).add(g27.id);
    expect(openDates(h.db, "2026-11-21", "2026-11-28")).toEqual(["2026-11-25", "2026-11-27"]);

    const r = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(r.status).toBe("ok");
    expect(r.summary!.dates.map((d) => d.date)).toEqual(["2026-11-25", "2026-11-27"]);
    expect(r.summary!.graded).toMatchObject({ picks: 2, history });
    expect(r.summary).toMatchObject({ waiting: 0, needsLook: 0 });
    // Boston won by 10 away; Miami won by 10 away
    const mine = h.db.select().from(picksT).all();
    expect(mine.every((p) => p.outcome === "win" && p.gradedBy === "flow")).toBe(true);
    expect(describeGradeRun(r.summary!)).toMatch(/^Graded \d+ Flow plays? and 2 of your picks\.$/);

    const row = h.db.select().from(jobRuns).where(eq(jobRuns.id, r.id!)).get()!;
    expect(row).toMatchObject({ job: "grade", trigger: "schedule", status: "ok" });
    expect(row.finishedAt).not.toBeNull();

    const again = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(again.summary!.graded).toEqual({ picks: 0, history: 0, plays: 0 });
    expect(again.summary!.dates.map((d) => d.date)).toEqual(["2026-11-27"]); // yesterday, for final scores
    expect(describeGradeRun(again.summary!)).toBe("Nothing new to grade.");
  });

  it("never overwrites a result you set, and keeps waiting on games that aren't over", async () => {
    const h = setup();
    await logBets(h.db, h.deps, h.clock.now);
    const [p25] = h.db.select().from(picksT).where(eq(picksT.date, "2026-11-25")).all();
    updatePick(h.db, p25!.id, { outcome: "loss" }, h.clock.now);

    // 2 AM on the 28th: the 27th's late game is still on (or postponed)
    h.clock.now = new Date("2026-11-28T07:00:00Z");
    h.final.add(g25.id);
    const r = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(r.summary!.graded.picks).toBe(0);
    expect(h.db.select().from(picksT).where(eq(picksT.id, p25!.id)).get()).toMatchObject({
      outcome: "loss",
      gradedBy: "you",
    });
    expect(r.summary).toMatchObject({ waiting: 1, needsLook: 0 });

    // still no final a day later: it's flagged for a look, and the next run keeps trying
    h.clock.now = new Date("2026-11-29T14:00:00Z");
    const later = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(later.summary).toMatchObject({ waiting: 0, needsLook: 1 });
    expect(later.summary!.dates.map((d) => d.date)).toContain("2026-11-27");
    expect(describeGradeRun(later.summary!)).toBe("Nothing new to grade. 1 needs a look.");
  });

  it("skips a run while another is grading, and clears a lock left by a run that died", async () => {
    const h = setup();
    const now = h.clock.now;
    h.db
      .insert(jobRuns)
      .values({
        id: "live",
        job: "grade",
        trigger: "app",
        startedAt: new Date(now.getTime() - 60_000).toISOString(),
        status: "running",
      })
      .run();
    const r = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(r).toMatchObject({ id: null, status: "skipped" });
    expect(h.calls.games).toBe(0);

    h.clock.now = new Date(now.getTime() + STALE_LOCK_MIN * 60_000);
    const r2 = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(r2.status).toBe("ok");
    expect(h.db.select().from(jobRuns).where(eq(jobRuns.id, "live")).get()).toMatchObject({
      status: "failed",
      error: "Stopped before it finished",
    });
  });

  it("records a failed run with its error", async () => {
    const h = setup();
    const r = await runJob(h.db, "grade", "manual", h.deps.now, async () => {
      throw new Error("ESPN is down");
    });
    expect(r).toMatchObject({ status: "failed", error: "ESPN is down" });
    expect(h.db.select().from(jobRuns).get()).toMatchObject({ status: "failed", error: "ESPN is down" });
  });
});

describe("Closing prices from the scheduler", () => {
  it("does nothing (and keeps no history) when no game starts soon", async () => {
    const h = setup();
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    const r = await closeSoonGames(h.db, cfg, h.deps, "schedule");
    expect(r).toEqual({ games: 0, updated: 0 });
    expect(h.db.select().from(jobRuns).all()).toHaveLength(0);
  });

  it("pays for a prop close at most once per game, and respects the credit reserve", async () => {
    const h = setup();
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    // a prop pick logged by hand for a player Flow doesn't know yet
    h.db
      .insert(picksT)
      .values({
        id: "prop1",
        date: "2026-11-27",
        league: "NBA",
        gameId: g27.id,
        startTime: g27.startTime,
        kind: "prop",
        subject: "Jalen Test",
        stat: "points",
        side: "Over",
        line: 20.5,
        odds: -110,
        source: "manual",
      })
      .onConflictDoNothing()
      .run();

    // 15 and 5 minutes before the start: the scheduler runs twice, the book has no price either time
    h.clock.now = new Date("2026-11-28T00:15:00Z");
    const first = await closeSoonGames(h.db, cfg, h.deps, "schedule");
    expect(first.games).toBe(1);
    expect(first.updated).toBeGreaterThan(0); // game lines from ESPN, free
    h.clock.now = new Date("2026-11-28T00:25:00Z");
    await closeSoonGames(h.db, cfg, h.deps, "schedule");
    expect(h.calls.props).toBe(1);
    expect(h.db.select().from(jobRuns).all()).toHaveLength(2);

    // a new game near the reserve: no paid call
    h.db.delete(settings).run();
    h.odds.credits.remaining = cfg.oddsMinCredits;
    await closeSoonGames(h.db, cfg, h.deps, "schedule");
    expect(h.calls.props).toBe(1);
  });
});

describe("Recovering missed closing prices", () => {
  const closes: Quote[] = [
    {
      kind: "moneyline",
      side: "MIA",
      odds: 105,
      book: "espn:draftkings",
      bookTitle: "DraftKings",
      gameId: g27.id,
      line: null,
      retrievedAt: "",
    },
  ];
  const miami = (db: Db) =>
    db
      .select()
      .from(playHistory)
      .all()
      .find((r) => r.side === "MIA" && r.kind === "moneyline")!;

  it("fills what the sleeping Mac missed, and leaves a live close alone", async () => {
    const h = setup();
    let asked = 0;
    h.deps.espnCloses = async () => {
      asked++;
      return closes;
    };
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    await logBets(h.db, h.deps, h.clock.now);
    expect(miami(h.db).closeAt).toBeNull();

    h.clock.now = new Date("2026-11-28T14:00:00Z");
    h.final.add(g25.id).add(g27.id);
    const r = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(r.summary!.recovered).toBe(2); // the play and your pick
    expect(describeGradeRun(r.summary!)).toContain("Recovered 2 missed closing prices.");
    const saved = { closeOdds: 105, closeBook: "DraftKings", closeSource: "recovered" };
    expect(miami(h.db)).toMatchObject({ ...saved, closeAt: h.clock.now.toISOString() });
    expect(h.db.select().from(picksT).where(eq(picksT.date, "2026-11-27")).get()).toMatchObject(saved);

    // a price Flow saw live never changes
    h.db.update(playHistory).set({ closeOdds: 111, closeSource: "live" }).run();
    asked = 0;
    const again = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(again.summary!.recovered).toBe(0);
    expect(miami(h.db).closeOdds).toBe(111);
    expect(asked).toBeLessThanOrEqual(1); // only Boston's game on the 25th still has no close
  });

  it("waits for the game to end, and grades as usual when ESPN is down", async () => {
    const h = setup();
    let asked = 0;
    h.deps.espnCloses = async () => {
      asked++;
      throw new Error("ESPN is down");
    };
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    h.clock.now = new Date("2026-11-28T02:00:00Z");
    await gradeOpenPlays(h.db, cfg, h.deps, "app");
    expect(asked).toBe(0);

    h.clock.now = new Date("2026-11-28T14:00:00Z");
    h.final.add(g27.id);
    const r = await gradeOpenPlays(h.db, cfg, h.deps, "schedule");
    expect(asked).toBe(1);
    expect(r).toMatchObject({ status: "ok", summary: { recovered: 0 } });
    expect(r.summary!.graded.history).toBeGreaterThan(0);
    expect(miami(h.db)).toMatchObject({ outcome: "win", closeOdds: null, closeAt: null });
  });

  it("marks a close Flow saw before the start as live", async () => {
    const h = setup();
    await runScan(h.db, cfg, "2026-11-27", h.deps, { research: false });
    h.clock.now = new Date("2026-11-28T00:15:00Z");
    await closeSoonGames(h.db, cfg, h.deps, "schedule");
    expect(miami(h.db).closeSource).toBe("live");
  });
});
