import { describe, expect, it } from "vitest";
import { openDb, playHistory, scanDrops, eq } from "@flow/db";
import type { Game, LeagueSource, OddsApi, Player, PlayerGame, Quote, TeamRef } from "@flow/data";
import { loadConfig } from "./config.js";
import { getBoard, setPlayState } from "./board.js";
import { runScan, type ScanDeps } from "./scan.js";
import { dailyCheck } from "./check.js";

// The bug Siddh caught on Dec 11 2026: Derrick White made 2+ threes in 9 straight games, so no line split his
// games near 50/50 and Flow dropped his Over 1.5 threes without a word. These tests keep that from coming back.

const DATE = "2026-12-11";
const BOS: TeamRef = { code: "BOS", name: "Boston Celtics", sourceId: "2" };
const LAC: TeamRef = { code: "LAC", name: "LA Clippers", sourceId: "12" };
const game: Game = {
  id: "nba-2026-12-11-lac-bos",
  league: "NBA",
  date: DATE,
  startTime: "2026-12-12T00:30:00Z",
  status: "scheduled",
  home: BOS,
  away: LAC,
  sourceId: "espn:1",
};
const white: Player = {
  id: "espn:3078576",
  name: "Derrick White",
  team: "BOS",
  league: "NBA",
  position: "G",
};
// Over 1.5 threes ~67% of nights, over 2.5 ~25%: no 50/50 line. Steady points/rebounds/assists.
const whiteThrees = [3, 2, 1, 1, 1, 2, 1, 1, 4, 1, 1, 3, 4, 1, 0, 2, 2, 2, 2, 2, 4, 2, 2];
// A lumpy 2-or-8 rebounder: over every line from 2.5 to 7.5 in 75% of games, so none is near 50/50.
const lumpyReb = [8, 8, 8, 2];
const log = (threes: number[], reb?: number[]): PlayerGame[] =>
  threes.map((t, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    stats: {
      points: 14 + (i % 5),
      rebounds: reb ? reb[i % reb.length]! : 4 + (i % 3),
      assists: 5 + (i % 3),
      threes: t,
    },
    minutes: 32,
  }));
const harden: Player = { id: "espn:3992", name: "James Harden", team: "LAC", league: "NBA", position: "G" };

function nba(opts: { clippersRosterFails?: boolean } = {}): LeagueSource {
  return {
    league: "NBA",
    games: async () => [game],
    teamResults: async () =>
      Array.from({ length: 10 }, (_, i) => ({
        date: `2026-11-${String(i + 1).padStart(2, "0")}`,
        opponent: "XXX",
        home: i % 2 === 0,
        scored: 110,
        allowed: 108,
      })),
    roster: async (t) => {
      if (t.code === "LAC" && opts.clippersRosterFails) throw new Error("ESPN 503");
      return t.code === "BOS" ? [white] : [harden];
    },
    playerLog: async (p) =>
      p.id === white.id
        ? log(whiteThrees)
        : log(
            whiteThrees.map(() => 3),
            lumpyReb,
          ),
  };
}
const empty = (league: "NFL" | "NHL"): LeagueSource => ({
  league,
  games: async () => [],
  teamResults: async () => [],
  roster: async () => [],
  playerLog: async () => [],
});

/** A fake Odds API that spells the Clippers the way the real one does. */
function fakeOdds(): OddsApi {
  const q = (side: string, odds: number): Quote => ({
    book: "fanduel",
    bookTitle: "FanDuel",
    gameId: game.id,
    kind: "prop",
    stat: "points",
    player: "James Harden",
    side,
    line: 24.5,
    odds,
    retrievedAt: new Date().toISOString(),
  });
  return {
    credits: { remaining: 300, used: 200 },
    gameLines: async () => [
      {
        book: "fanduel",
        bookTitle: "FanDuel",
        gameId: game.id,
        kind: "moneyline",
        side: "BOS",
        line: null,
        odds: -150,
        retrievedAt: "",
      },
      {
        book: "fanduel",
        bookTitle: "FanDuel",
        gameId: game.id,
        kind: "moneyline",
        side: "LAC",
        line: null,
        odds: 130,
        retrievedAt: "",
      },
    ],
    events: async () => [
      { id: "ev1", home: "Boston Celtics", away: "Los Angeles Clippers", commence: game.startTime },
    ],
    props: async function (this: { credits: { remaining: number } }) {
      this.credits.remaining -= 1;
      return [q("Over", -110), q("Under", -110)];
    },
  } as unknown as OddsApi;
}

function deps(over: Partial<ScanDeps> = {}, src = nba()): ScanDeps {
  return {
    sources: { NBA: src, NFL: empty("NFL"), NHL: empty("NHL") },
    odds: null,
    espnLines: async () => [],
    research: null,
    now: () => new Date(`${DATE}T14:00:00Z`),
    ...over,
  };
}
const cfg = { ...loadConfig({}), researchTopN: 0 };
const o = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: "Betway" };

describe("good plays never disappear silently", () => {
  it("keeps a lumpy rebounder at Flow's closest line", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const p = getBoard(db, DATE, o).plays.find((x) => x.subject === "James Harden" && x.stat === "rebounds");
    expect(p).toBeDefined();
  });

  it("keeps a steady shooter's Over 1.5 threes on the board", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const board = getBoard(db, DATE, o);
    const p = board.plays.find((x) => x.subject === "Derrick White" && x.stat === "threes");
    expect(p).toBeDefined();
    expect(p!.side).toBe("Over");
    expect(p!.line).toBe(1.5);
  });

  it("logs every market it leaves off, with the step and reason", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const drops = db.select().from(scanDrops).all();
    // Harden's lumpy rebounds now get a line, so whatever leaves is a side or a Signal call, with a reason.
    expect(drops.some((d) => d.code === "lumpy")).toBe(false);
    // Each logged market has a reason a person can read.
    for (const d of drops) expect(d.reason.length).toBeGreaterThan(10);
  });

  it("matches the Odds API's 'Los Angeles Clippers' to ESPN's 'LA Clippers' for prop prices", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps({ odds: fakeOdds() }));
    const drops = db.select().from(scanDrops).where(eq(scanDrops.stage, "odds")).all();
    expect(drops).toEqual([]);
    const board = getBoard(db, DATE, o);
    const harden = board.plays.find((x) => x.subject === "James Harden" && x.stat === "points");
    expect(harden?.line).toBe(24.5);
    expect(board.plays.some((x) => x.kind === "moneyline")).toBe(true);
  });

  it("says so when a roster fails to load, instead of losing the team quietly", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps({}, nba({ clippersRosterFails: true })));
    const drops = db.select().from(scanDrops).where(eq(scanDrops.stage, "roster")).all();
    expect(drops).toHaveLength(1);
    expect(drops[0]!.reason).toContain("LAC roster");
    const board = getBoard(db, DATE, o);
    expect(board.scan?.steps.some((s) => s.level === "warn" && s.text.includes("LAC roster"))).toBe(true);
    // Boston's players still get rated.
    expect(board.plays.some((x) => x.subject === "Derrick White")).toBe(true);
    const check = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`));
    expect(check.findings.find((f) => f.title === "Data failed to load")?.level).toBe("alert");
  });
});

// Dec 21 2026 review: 470 board plays were on players who had missed 3+ team games, and 90% never counted.
describe("players who aren't playing", () => {
  /** Boston has played `missed` games since White's last one. */
  const missing = (missed: number): LeagueSource => {
    const src = nba();
    return {
      ...src,
      teamResults: async (t, before) => [
        ...(await src.teamResults(t, before)),
        ...(t.code === "BOS"
          ? Array.from({ length: missed }, (_, i) => ({
              date: `2026-12-0${i + 1}`,
              opponent: "XXX",
              home: true,
              scored: 110,
              allowed: 108,
            }))
          : []),
      ],
    };
  };
  const scanned = async (missed: number, over: Partial<ScanDeps> = {}) => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps(over, missing(missed)));
    const plays = getBoard(db, DATE, o).plays.filter((x) => x.subject === "Derrick White");
    return { db, plays };
  };

  it("keeps a player out 3+ team games off the board and says why, once per prop", async () => {
    const { db, plays } = await scanned(3);
    expect(plays).toEqual([]);
    const out = db.select().from(scanDrops).where(eq(scanDrops.stage, "out")).all();
    expect(new Set(out.map((d) => d.stat)).size).toBe(out.length);
    expect(out[0]!.reason).toContain("last 3 games");
  });

  it("only warns about a player who missed the last 2", async () => {
    const { plays } = await scanned(2);
    expect(plays.length).toBeGreaterThan(0);
    expect(plays.every((x) => x.watch.some((w) => w.includes("last 2 games")))).toBe(true);
  });

  it("keeps a player a book has priced, however many games he missed", async () => {
    const odds = fakeOdds();
    odds.props = async () => [
      {
        book: "fanduel",
        bookTitle: "FanDuel",
        gameId: game.id,
        kind: "prop",
        stat: "points",
        player: "Derrick White",
        side: "Over",
        line: 13.5,
        odds: -110,
        retrievedAt: "",
      },
    ];
    const { plays } = await scanned(5, { odds });
    expect(plays.map((x) => x.stat)).toEqual(["points"]);
  });

  // Dec 22 2026: ten plays on six players ESPN had ruled out made the board, because they'd missed only 1 or 2 games.
  const listed = (status: string, returnDate?: string): Partial<ScanDeps> => ({
    injuries: async () => [{ playerId: white.id, name: white.name, team: BOS.name, status, returnDate }],
  });

  it("keeps a ruled-out player off the board and says why", async () => {
    const { db, plays } = await scanned(0, listed("Out", "2026-12-14"));
    expect(plays).toEqual([]);
    const out = db.select().from(scanDrops).where(eq(scanDrops.stage, "out")).all();
    expect(out[0]!.reason).toContain("Out, back Dec 14, 2026 at the earliest");
    expect(getBoard(db, DATE, o).plays.some((x) => x.subject === "James Harden")).toBe(true);
  });

  it.each([
    ["Day-To-Day", "2026-12-14"],
    ["Out", DATE], // ESPN's way of saying questionable tonight
    ["Out", undefined],
  ])("keeps a player listed %s (back %s) with a warning", async (status, back) => {
    const { plays } = await scanned(0, listed(status, back));
    expect(plays.length).toBeGreaterThan(0);
    expect(plays.every((x) => x.watch.some((w) => w.includes("questionable")))).toBe(true);
  });

  it("warns on a starred play when a rescan finds the player ruled out", async () => {
    const { db, plays } = await scanned(0);
    setPlayState(db, plays[0]!.id, { saved: true });
    await runScan(db, cfg, DATE, deps(listed("Out", "2026-12-14")));
    const after = getBoard(db, DATE, o).plays.filter((x) => x.subject === "Derrick White");
    expect(after.map((x) => x.id)).toEqual([plays[0]!.id]);
    expect(after[0]!.watch.some((w) => w.includes("Listed as out"))).toBe(true);
  });

  it("still builds the board when the injury list doesn't load", async () => {
    const { db, plays } = await scanned(0, {
      injuries: async () => {
        throw new Error("ESPN 503");
      },
    });
    expect(plays.length).toBeGreaterThan(0);
    const check = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`));
    expect(JSON.stringify(check.findings)).toContain("injury list not loaded");
  });
});

describe("daily check", () => {
  const hist = (date: string, outcome: "win" | "loss") => ({
    playId: `h-${date}`,
    date,
    gameId: `nba-${date}-x`,
    league: "NBA",
    kind: "prop",
    subject: "Derrick White",
    team: "BOS",
    stat: "threes",
    side: "Over",
    line: 1.5,
    lineSource: "estimated",
    startTime: `${date}T00:00:00Z`,
    signal: 70,
    quality: 2,
    origin: "scan",
    modelVersion: "test",
    firstSeenAt: `${date}T13:00:00Z`,
    snapshotAt: `${date}T13:00:00Z`,
    outcome,
  });

  it("flags a steady winner missing from today's board, the way Siddh had to", async () => {
    const db = openDb(":memory:");
    for (const d of ["2026-12-05", "2026-12-07", "2026-12-09"])
      db.insert(playHistory).values(hist(d, "win")).run();
    // A scan where White's threes can't be judged (too few games): he has a game but no play.
    const src = nba();
    await runScan(
      db,
      cfg,
      DATE,
      deps(
        {},
        { ...src, playerLog: async (p) => (p.id === white.id ? log([2, 2, 3]) : src.playerLog(p, DATE)) },
      ),
    );
    const check = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`));
    const f = check.findings.find((x) => x.title === "Steady winners missing from today's board");
    expect(f?.level).toBe("alert");
    expect(f!.detail[0]).toContain("Derrick White threes Over");
  });

  it("says all clear on a normal day", async () => {
    const db = openDb(":memory:");
    const { scans } = await import("@flow/db");
    for (const d of ["2026-12-08", "2026-12-09", "2026-12-10"])
      db.insert(scans)
        .values({ id: d, date: d, startedAt: `${d}T14:00:00Z`, status: "done", steps: [] })
        .run();
    await runScan(db, cfg, DATE, deps({}, { ...nba(), playerLog: async () => log(whiteThrees) }));
    const check = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`));
    expect(check.findings.filter((f) => f.level === "alert").map((f) => [f.title, f.detail])).toEqual([]);
  });

  it("alerts when no scan ran on a game day", async () => {
    const db = openDb(":memory:");
    const { games } = await import("@flow/db");
    db.insert(games)
      .values({ ...game, homeScore: null, awayScore: null, updatedAt: new Date().toISOString() })
      .run();
    const check = dailyCheck(db, DATE);
    expect(check.findings[0]).toMatchObject({ level: "alert", title: "No scan ran today" });
  });
});

describe("missed mornings", () => {
  it("flags days with no board and asks for a catch-up scan after 9 AM", async () => {
    const { needsCatchUpScan } = await import("./check.js");
    const db = openDb(":memory:");
    expect(needsCatchUpScan(db, DATE, 8)).toBe(false); // before 9 AM: wait for the morning job
    expect(needsCatchUpScan(db, DATE, 14)).toBe(true); // woke at 2 PM, no board yet
    await runScan(db, cfg, DATE, deps());
    expect(needsCatchUpScan(db, DATE, 14)).toBe(false); // only once
    const check = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`));
    const f = check.findings.find((x) => x.title === "Days with no board");
    expect(f?.level).toBe("alert");
    expect(f!.detail[0]).toContain("2026-12-08, 2026-12-09, 2026-12-10");
  });
});

// Dec 18 2026: the Mac woke at noon and the scan ran before the internet came back. Every schedule failed,
// the scan was still marked done with 0 games, and the catch-up scan never ran, so the board stayed empty.
describe("offline mornings", () => {
  const offline = (league: "NBA" | "NFL" | "NHL"): LeagueSource => ({
    league,
    games: () => Promise.reject(new Error("getaddrinfo ENOTFOUND site.api.espn.com")),
    teamResults: async () => [],
    roster: async () => [],
    playerLog: async () => [],
  });
  const offlineDeps = (): ScanDeps =>
    deps({ sources: { NBA: offline("NBA"), NFL: offline("NFL"), NHL: offline("NHL") } });

  it("fails a scan when no schedule loads, keeps today's board, and lets the catch-up try again", async () => {
    const { needsCatchUpScan, NO_SCHEDULES } = await import("./index.js");
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const before = getBoard(db, DATE, o).plays.length;
    expect(before).toBeGreaterThan(0);

    // A rescan while offline fails and leaves the board alone.
    await expect(runScan(db, cfg, DATE, offlineDeps())).rejects.toThrow(NO_SCHEDULES);
    expect(getBoard(db, DATE, o).plays.length).toBe(before);

    // A morning with only offline failures: the catch-up keeps trying until a scan works.
    const db2 = openDb(":memory:");
    await expect(runScan(db2, cfg, DATE, offlineDeps())).rejects.toThrow(NO_SCHEDULES);
    expect(needsCatchUpScan(db2, DATE, 12)).toBe(true);
    await expect(runScan(db2, cfg, DATE, offlineDeps())).rejects.toThrow(NO_SCHEDULES);
    expect(needsCatchUpScan(db2, DATE, 12)).toBe(true);
    await runScan(db2, cfg, DATE, deps());
    expect(needsCatchUpScan(db2, DATE, 12)).toBe(false);
    expect(getBoard(db2, DATE, o).plays.length).toBeGreaterThan(0);
  });

  it("doesn't retry a scan that failed for another reason, so it can't spend credits all day", async () => {
    const { needsCatchUpScan } = await import("./index.js");
    const { scans } = await import("@flow/db");
    const db = openDb(":memory:");
    const at = `${DATE}T14:00:00Z`;
    const failed = (text: string) => ({
      id: text,
      date: DATE,
      startedAt: at,
      status: "failed" as const,
      steps: [{ at, text, level: "error" as const }],
    });
    db.insert(scans).values(failed("Scan failed: The Odds API returned 500")).run();
    expect(needsCatchUpScan(db, DATE, 12)).toBe(false);
  });

  it("still counts a day as missed when its only scan failed", async () => {
    const db = openDb(":memory:");
    const prev = "2026-12-10";
    await expect(runScan(db, cfg, prev, offlineDeps())).rejects.toThrow();
    const f = dailyCheck(db, DATE, new Date(`${DATE}T15:00:00Z`)).findings.find(
      (x) => x.title === "Days with no board",
    );
    expect(f?.detail[0]).toContain(prev);
  });
});
