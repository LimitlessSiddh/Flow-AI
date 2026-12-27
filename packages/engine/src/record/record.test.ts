import { describe, expect, it } from "vitest";
import { openDb, picks as picksT, playHistory, plays as playsT, userState, eq, type GameRow } from "@flow/db";
import type { Game, LeagueSource, Player, PlayerGame, Quote, TeamGameResult, TeamRef } from "@flow/data";
import { FORM_WEIGHT } from "@flow/core";
import { loadConfig } from "../config.js";
import {
  clearStarred,
  getBoard,
  moveStarred,
  restoreStarred,
  setManualPrice,
  setPlayState,
} from "../board.js";
import { runScan, type ScanDeps } from "../scan.js";
import { settleDate } from "../settle.js";
import { captureCloses } from "./close.js";
import { snapshotDate } from "./history.js";
import {
  deletePick,
  fillPickChances,
  findTeam,
  importPicks,
  logFinalList,
  logPick,
  migrateTrackedPlays,
  pickFromPlay,
  PickError,
  updatePick,
} from "./picks.js";
import { exportCsv, getRecord } from "./report.js";
import { describeReview, modelReview } from "./review.js";

const DATE = "2026-11-27";
const START = "2026-11-28T00:00:00Z";
const BOS: TeamRef = { code: "BOS", name: "Boston Celtics", sourceId: "2" };
const ORL: TeamRef = { code: "ORL", name: "Orlando Magic", sourceId: "19" };
const game: Game = {
  id: "nba-2026-11-27-bos-orl",
  league: "NBA",
  date: DATE,
  startTime: START,
  status: "scheduled",
  home: ORL,
  away: BOS,
  sourceId: "espn:1",
};
const hale: Player = { id: "espn:9", name: "Marcus Hale", team: "BOS", league: "NBA", position: "F" };
const pts = [22, 25, 19, 28, 24, 31, 29, 33, 27, 34, 30, 32];
const haleLog: PlayerGame[] = pts.map((v, i) => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  stats: { points: v },
  minutes: 34,
}));
const results = (wins: boolean[]): TeamGameResult[] =>
  wins.map((w, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    opponent: "XXX",
    home: i % 2 === 0,
    scored: w ? 115 : 101,
    allowed: w ? 104 : 110,
  }));

function nba(final: boolean): LeagueSource {
  return {
    league: "NBA",
    games: async () => [final ? { ...game, status: "final", homeScore: 99, awayScore: 112 } : game],
    teamResults: async (t) =>
      t.code === "BOS"
        ? results([true, true, false, true, true, true, false, true, true, true])
        : results([false, false, true, false, false, true, false, false, true, false]),
    roster: async (t) => (t.code === "BOS" ? [hale] : []),
    playerLog: async (_p, before) =>
      [...haleLog, ...(before > DATE ? [{ date: DATE, stats: { points: 29 } }] : [])].filter(
        (g) => g.date < before,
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

const q = (x: Partial<Quote> & Pick<Quote, "kind" | "side" | "odds">): Quote => ({
  book: "betmgm_ca_on",
  bookTitle: "BetMGM",
  gameId: game.id,
  line: null,
  retrievedAt: "2026-11-27T16:00:00Z",
  ...x,
});
const quotes: Quote[] = [
  q({ kind: "prop", stat: "points", player: "Marcus Hale", side: "Over", line: 26.5, odds: -115 }),
  q({ kind: "prop", stat: "points", player: "Marcus Hale", side: "Under", line: 26.5, odds: -105 }),
  q({ kind: "moneyline", side: "BOS", odds: -180 }),
  q({ kind: "moneyline", side: "ORL", odds: 150 }),
];

function harness() {
  const clock = { now: new Date("2026-11-27T17:00:00Z") };
  let final = false;
  let lines = quotes;
  const deps: ScanDeps = {
    get sources() {
      return { NBA: nba(final), NFL: empty("NFL"), NHL: empty("NHL") };
    },
    odds: null,
    espnLines: async (lg) => (lg === "NBA" ? lines : []),
    research: null,
    now: () => clock.now,
  };
  return {
    db: openDb(":memory:"),
    deps,
    clock,
    goFinal: () => (final = true),
    setLines: (l: Quote[]) => (lines = l),
  };
}

const cfg = { ...loadConfig({}), estimatedLines: false };
const o = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: "Betway" };

describe("My Record", () => {
  it("redoes Flow's chance for a pick on an alt line", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const prop = getBoard(h.db, DATE, o).plays.find((p) => p.kind === "prop" && p.side === "Over")!;
    const board = h.db.select().from(playsT).where(eq(playsT.id, prop.id)).get()!;
    const safer = board.line! - 3;
    const pick = await logPick(
      h.db,
      h.deps.sources,
      {
        date: DATE,
        league: "NBA",
        kind: "prop",
        subject: "Marcus Hale",
        stat: board.stat,
        side: "Over",
        line: safer,
        odds: "-200",
      },
      o,
      h.clock.now,
    );
    expect(pick).toMatchObject({ playId: prop.id, line: safer, flowLine: board.line });
    expect(pick.model!).toBeGreaterThan(board.model!);
    expect(pick.estimate).not.toBeNull();
    const view = getRecord(h.db, { view: "picks", from: null, to: DATE }).picks.find(
      (p) => p.id === pick.id,
    )!;
    expect(view.altFrom).toBe(board.line);

    // a second line on the same market isn't linked, but still gets Flow's numbers
    const second = await logPick(
      h.db,
      h.deps.sources,
      {
        date: DATE,
        league: "NBA",
        kind: "prop",
        subject: "Marcus Hale",
        stat: board.stat,
        side: "Over",
        line: safer - 2,
        odds: "-300",
      },
      o,
      h.clock.now,
    );
    expect(second.playId).toBeNull();
    expect(second.model!).toBeGreaterThanOrEqual(pick.model!);

    // picks logged before this existed are filled in once
    h.db.update(picksT).set({ signal: null, model: null, estimate: null, value: null, flowLine: null }).run();
    expect(fillPickChances(h.db, h.clock.now)).toEqual({ filled: 2, missing: 0 });
    const again = h.db.select().from(picksT).where(eq(picksT.id, pick.id)).get()!;
    expect(again.model).toBeCloseTo(pick.model!, 6);
    expect(again.flowLine).toBe(board.line);

    // a pick that came in with a signal but no chance gets the chance, and keeps its signal
    h.db.update(picksT).set({ signal: 42, model: null, estimate: null }).where(eq(picksT.id, pick.id)).run();
    expect(fillPickChances(h.db, h.clock.now)).toEqual({ filled: 1, missing: 0 });
    const kept = h.db.select().from(picksT).where(eq(picksT.id, pick.id)).get()!;
    expect(kept.signal).toBe(42);
    expect(kept.model).toBeCloseTo(pick.model!, 6);
    expect(kept.estimate).not.toBeNull();
  });

  it("saves the board's price with every play, one at a time or from the final list", async () => {
    for (const save of ["one", "list"] as const) {
      const h = harness();
      await runScan(h.db, cfg, DATE, h.deps, { research: false });
      const shown = getBoard(h.db, DATE, o).plays;
      expect(shown.length).toBeGreaterThan(1);
      if (save === "one") for (const p of shown) pickFromPlay(h.db, p.id, o, h.clock.now);
      else {
        moveStarred(
          h.db,
          shown.map((p) => p.id),
          "list",
        );
        logFinalList(h.db, DATE, o, h.clock.now);
      }
      const saved = h.db.select().from(picksT).all();
      expect(Object.fromEntries(saved.map((p) => [p.playId, [p.odds, p.book]]))).toEqual(
        Object.fromEntries(shown.map((p) => [p.id, [p.price!.odds, p.price!.book]])),
      );
    }
  });

  it("keeps every play, grades it, and reports the record", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const board = getBoard(h.db, DATE, o);
    const stored = h.db.select().from(playHistory).all();
    expect(stored).toHaveLength(board.plays.length);
    const prop = board.plays.find((p) => p.kind === "prop")!;
    const ml = board.plays.find((p) => p.kind === "moneyline")!;
    expect(stored.find((r) => r.playId === prop.id)).toMatchObject({
      odds: -115,
      book: "betmgm_ca_on",
      onBoard: true,
      subjectId: "espn:9",
      modelVersion: expect.stringContaining(`form${FORM_WEIGHT}`),
    });

    // you type your Betway price and log the bet
    setManualPrice(h.db, prop.id, 105, null);
    snapshotDate(h.db, DATE, o, h.clock.now);
    const pick = pickFromPlay(h.db, prop.id, o, h.clock.now);
    expect(pick).toMatchObject({ odds: 105, book: "betway", source: "board" });
    expect(pick.estimate).not.toBeNull();
    expect(getBoard(h.db, DATE, o).plays.find((p) => p.id === prop.id)!.pick?.id).toBe(pick.id);

    // a bet typed in by team name links to Flow's moneyline play
    const mlPick = await logPick(
      h.db,
      h.deps.sources,
      { date: DATE, league: "NBA", kind: "moneyline", subject: "Celtics", odds: "-170" },
      o,
      h.clock.now,
    );
    expect(mlPick).toMatchObject({ playId: ml.id, side: "BOS", odds: -170 });
    expect(mlPick.estimate).not.toBeNull();
    // one Flow never listed
    const spread = await logPick(
      h.db,
      h.deps.sources,
      { date: DATE, league: "NBA", kind: "spread", subject: "orl", line: 4.5, odds: "1.91" },
      o,
      h.clock.now,
    );
    expect(spread).toMatchObject({ playId: null, side: "ORL", line: 4.5, odds: -110, estimate: null });

    // closing prices, 20 minutes before the start: Boston got shorter, so you beat the close
    h.clock.now = new Date("2026-11-27T23:40:00Z");
    h.setLines([
      ...quotes.filter((x) => x.kind !== "moneyline"),
      q({ kind: "moneyline", side: "BOS", odds: -200 }),
    ]);
    const c = await captureCloses(h.db, h.deps, cfg);
    expect(c.updated).toBeGreaterThanOrEqual(2);

    // after the start, a rescan with new prices can't rewrite what Flow said
    h.clock.now = new Date("2026-11-28T00:30:00Z");
    snapshotDate(h.db, DATE, o, h.clock.now);
    expect(h.db.select().from(playHistory).where(eq(playHistory.playId, prop.id)).get()!.odds).toBe(105);

    h.goFinal();
    const s = await settleDate(h.db, h.deps.sources, DATE, h.clock.now);
    expect(s).toMatchObject({ picks: 3 });
    expect(s.history).toBe(board.plays.length);

    const mine = getRecord(h.db, { view: "picks", from: null, to: DATE });
    // Hale 29 over 26.5 wins, Boston wins by 13, Orlando +4.5 loses by 13
    expect(mine.stats).toMatchObject({ won: 2, lost: 1, pending: 0 });
    expect(mine.profit).toBeCloseTo(10.5 + 5.88 - 10, 1);
    // your +105 beat the -115 close, and -170 beat -200; the spread had no close
    expect(mine.stats.clv).toMatchObject({ n: 2, beat: 2 });
    expect(mine.byKind.map((k) => k.key)).toEqual(["prop", "moneyline", "spread"]);
    expect(mine.picks.find((p) => p.kind === "moneyline")!.clv).toBeGreaterThan(0);
    expect(mine.stage).toBe("early");
    expect(mine.byDay[0]).toMatchObject({ date: DATE });

    const all = getRecord(h.db, { view: "all", from: null, to: DATE });
    expect(all.stats.graded).toBe(board.plays.length);
    expect(all.calibration.n).toBe(board.plays.length);
    expect(all.tuning).toMatchObject({ best: null, needed: 150 });

    const csv = exportCsv(h.db, { view: "picks", from: null, to: DATE });
    expect(csv.split("\n")[0]).toContain("profit_at_10");
    expect(csv.trim().split("\n")).toHaveLength(4);
  });

  it("waits for a lagging game log, and voids only players missing from the box score", async () => {
    const h = harness();
    const pick = (subject: string) =>
      logPick(
        h.db,
        h.deps.sources,
        { date: DATE, league: "NBA", kind: "prop", subject, stat: "points", side: "Over", line: 26.5 },
        o,
        h.clock.now,
      );
    const p = await pick("marcus hale");
    h.goFinal();
    // ESPN hasn't added tonight's row to the log yet
    let lagging = true;
    let box: Set<string> | null = null;
    const src = () => {
      const nb = h.deps.sources.NBA;
      return {
        ...h.deps.sources,
        NBA: {
          ...nb,
          played: async () => box,
          playerLog: async (pl: Player, before: string) =>
            (await nb.playerLog(pl, before)).filter((g) => !lagging || g.date !== DATE),
        },
      };
    };
    const row = () => h.db.select().from(picksT).where(eq(picksT.id, p.id)).get()!;
    await settleDate(h.db, src(), DATE, new Date("2026-11-28T03:00:00Z"));
    expect(row().outcome).toBeNull();
    lagging = false;
    await settleDate(h.db, src(), DATE, new Date("2026-11-28T09:00:00Z"));
    expect(row()).toMatchObject({ outcome: "win", resultValue: 29 });

    // a day on with no row: the box score decides. Listed = played, so don't void it
    lagging = true;
    updatePick(h.db, p.id, { outcome: null });
    box = new Set([hale.id]);
    await settleDate(h.db, src(), DATE, new Date("2026-11-29T01:00:00Z"));
    expect(row().outcome).toBeNull();
    // not in the box score = did not play
    box = new Set(["espn:1"]);
    await settleDate(h.db, src(), DATE, new Date("2026-11-29T02:00:00Z"));
    expect(row().outcome).toBe("void");
  });

  it("keeps a result you entered, and hands grading back when you clear it", async () => {
    const h = harness();
    const p = await logPick(
      h.db,
      h.deps.sources,
      {
        date: DATE,
        league: "NBA",
        kind: "prop",
        subject: "marcus hale",
        stat: "points",
        side: "Under",
        line: 30.5,
        outcome: "loss",
      },
      o,
      h.clock.now,
    );
    expect(p).toMatchObject({ subject: "Marcus Hale", gradedBy: "you", outcome: "loss", odds: null });
    h.goFinal();
    expect((await settleDate(h.db, h.deps.sources, DATE)).picks).toBe(0);

    updatePick(h.db, p.id, { outcome: null, odds: "+120" });
    await settleDate(h.db, h.deps.sources, DATE);
    // 29 points: the under 30.5 hit
    expect(h.db.select().from(picksT).where(eq(picksT.id, p.id)).get()).toMatchObject({
      outcome: "win",
      gradedBy: "flow",
      odds: 120,
      resultValue: 29,
    });
    expect(getRecord(h.db, { view: "picks", from: DATE, to: DATE }).profit).toBe(12);
    expect(deletePick(h.db, p.id)).toBe(true);
  });

  it("gives clear errors for bets it can't place on the schedule", async () => {
    const h = harness();
    const bad = (subject: string) =>
      logPick(h.db, h.deps.sources, { date: DATE, league: "NBA", kind: "moneyline", subject }, o);
    await expect(bad("Knicks")).rejects.toThrow(PickError);
    await expect(
      logPick(
        h.db,
        h.deps.sources,
        { date: DATE, league: "NBA", kind: "spread", subject: "BOS", odds: "50" },
        o,
      ),
    ).rejects.toThrow(/Couldn't read the price/);
    const g = {
      home: { code: "NYR", name: "New York Rangers" },
      away: { code: "NYI", name: "New York Islanders" },
    };
    expect(() => findTeam([g as GameRow], "New York")).toThrow(/Use the team code/);
    expect(findTeam([g as GameRow], "islanders").code).toBe("NYI");
  });

  it("turns plays tracked before picks existed into picks", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const id = getBoard(h.db, DATE, o).plays[0]!.id;
    h.db.insert(userState).values({ playId: id, tracked: true }).run();
    expect(migrateTrackedPlays(h.db, o)).toBe(1);
    expect(migrateTrackedPlays(h.db, o)).toBe(0);
    expect(h.db.select().from(picksT).all()).toHaveLength(1);
  });

  it("imports a file of past bets, one row at a time", async () => {
    const h = harness();
    const r = await importPicks(
      h.db,
      h.deps.sources,
      {
        picks: [
          {
            date: DATE,
            league: "NBA",
            kind: "prop",
            subject: "Marcus Hale",
            stat: "points",
            side: "Over",
            line: 8.5,
            outcome: "win",
          },
          {
            date: DATE,
            league: "NBA",
            kind: "spread",
            subject: "Magic",
            line: 10.5,
            odds: 2.1,
            outcome: "win",
          },
          { date: DATE, league: "NBA", kind: "moneyline", subject: "Knicks", outcome: "loss" },
          { date: DATE, league: "MLB", kind: "moneyline", subject: "Jays" },
        ],
      },
      o,
    );
    expect(r.logged.map((p) => [p.subject, p.odds, p.outcome, p.source])).toEqual([
      ["Marcus Hale", null, "win", "import"],
      ["ORL", 110, "win", "import"],
    ]);
    expect(r.errors).toHaveLength(2);
    expect(r.errors[0]).toContain("Knicks");
  });

  it("counts a parlay once, keeps the book you named, and keeps grades on a re-import", async () => {
    const h = harness();
    const legs = [
      {
        date: DATE,
        league: "NBA",
        kind: "moneyline",
        subject: "Magic",
        odds: "+100",
        outcome: "win",
        parlay: "p1",
      },
      {
        date: DATE,
        league: "NBA",
        kind: "prop",
        subject: "Marcus Hale",
        stat: "points",
        side: "Over",
        line: 8.5,
        odds: "-110",
        book: "betmgm_ca_on",
        outcome: "loss",
        parlay: "p1",
      },
    ];
    const first = await importPicks(h.db, h.deps.sources, legs, o);
    expect(first.errors).toEqual([]);
    expect(first.logged.map((p) => [p.book, p.parlay])).toEqual([
      ["betway", "p1"],
      ["betmgm_ca_on", "p1"],
    ]);
    // the same file again, without results, keeps the grades
    const again = await importPicks(
      h.db,
      h.deps.sources,
      legs.map(({ outcome: _, ...l }) => l),
      o,
    );
    expect(again.logged.map((p) => p.outcome)).toEqual(["win", "loss"]);
    const r = getRecord(h.db, { view: "picks", from: null, to: DATE });
    expect([r.stats.won, r.stats.lost, r.stats.priced]).toEqual([0, 1, 1]);
    expect(r.profit).toBe(-10);
    expect(r.byKind.find((k) => k.key === "parlay")?.stats.lost).toBe(1);
    expect(r.picks.every((p) => p.profit == null)).toBe(true);
  });

  it("builds the weekly model review from stored picks and plays", async () => {
    const h = harness();
    await importPicks(
      h.db,
      h.deps.sources,
      [{ date: DATE, league: "NBA", kind: "moneyline", subject: "Magic", odds: "-350", outcome: "win" }],
      o,
    );
    const r = modelReview(h.db, { from: null, to: DATE });
    expect(r.picks.overall.won).toBe(1);
    expect(r.pickPrice.map((l) => l.label)).toEqual(["-300 or shorter"]);
    expect(describeReview(r)).toContain("Your picks: 1-0-0");
  });

  it("logs a second line on the same market as its own pick, and a repeat as no copy", async () => {
    const h = harness();
    const bet = (line: number, odds: string) =>
      logPick(
        h.db,
        h.deps.sources,
        {
          date: DATE,
          league: "NBA",
          kind: "prop",
          subject: "Marcus Hale",
          stat: "points",
          side: "Over",
          line,
          odds,
        },
        o,
      );
    const a = await bet(8.5, "1.90");
    const b = await bet(12.5, "2.40");
    expect(b.id).not.toBe(a.id);
    expect((await bet(8.5, "1.95")).id).toBe(a.id);
    const rows = h.db.select().from(picksT).all();
    expect(rows.map((p) => [p.line, p.odds]).sort()).toEqual(
      [
        [12.5, 140],
        [8.5, -105],
      ].sort(),
    );
  });
});

describe("Starred", () => {
  it("stars plays, moves them through review, list and scratched, and logs the final list", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const [a, b] = getBoard(h.db, DATE, o).plays;
    const star = (id: string) => getBoard(h.db, DATE, o).plays.find((p) => p.id === id)!;

    setPlayState(h.db, a!.id, { saved: true }, new Date("2026-11-27T17:01:00Z"));
    expect(star(a!.id)).toMatchObject({ saved: true, star: { stage: "review", reason: null } });
    expect(star(b!.id).star).toBeNull();

    // scratch a with a reason; a reason doesn't stick outside scratched, and restoring clears it
    // scratching takes the star off (Board, badge) but keeps it on the Starred page
    setPlayState(h.db, a!.id, { stage: "cut", cutReason: "Too risky" });
    expect(star(a!.id)).toMatchObject({ saved: false, star: { stage: "cut", reason: "Too risky" } });
    setPlayState(h.db, a!.id, { stage: "review" });
    expect(star(a!.id).star).toMatchObject({ stage: "review", reason: null });
    setPlayState(h.db, a!.id, { cutReason: "Gut call" });
    expect(star(a!.id).star?.reason).toBeNull();

    // b goes straight to the list (which stars it), then a joins; only the list is logged, in that order
    setPlayState(h.db, b!.id, { stage: "list" }, new Date("2026-11-27T17:02:00Z"));
    setPlayState(h.db, a!.id, { stage: "list" }, new Date("2026-11-27T17:03:00Z"));
    const first = logFinalList(h.db, DATE, o, h.clock.now);
    expect(first.logged).toBe(2);
    expect(
      h.db
        .select()
        .from(picksT)
        .all()
        .map((p) => p.playId),
    ).toEqual([b!.id, a!.id]);
    // logging twice doesn't duplicate, and keeps a price you typed in My record
    updatePick(h.db, first.picks[0]!, { odds: "+150" });
    const again = logFinalList(h.db, DATE, o, h.clock.now);
    expect(again).toMatchObject({ logged: 0, already: 2, picks: first.picks });
    expect(h.db.select().from(picksT).all()).toHaveLength(2);
    expect(h.db.select().from(picksT).where(eq(picksT.id, first.picks[0]!)).get()?.odds).toBe(150);

    // unstarring clears the stage
    setPlayState(h.db, a!.id, { saved: false });
    expect(star(a!.id)).toMatchObject({ saved: false, star: null });
    expect(h.db.select().from(userState).where(eq(userState.playId, a!.id)).get()?.stage).toBeNull();
  });

  it("keeps ticked plays in on-screen order, and Undo puts them back", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const [a, b] = getBoard(h.db, DATE, o).plays;
    const at = new Date("2026-11-27T17:00:00Z");
    for (const p of [a, b]) setPlayState(h.db, p!.id, { saved: true }, at);
    // the screen shows b above a: both are kept in one go, b first
    const prev = moveStarred(h.db, [b!.id, a!.id], "list", new Date("2026-11-27T17:02:00Z"));
    expect(prev.map((p) => p.stage)).toEqual(["review", "review"]);
    logFinalList(h.db, DATE, o, h.clock.now);
    expect(
      h.db
        .select()
        .from(picksT)
        .all()
        .map((p) => p.playId),
    ).toEqual([b!.id, a!.id]);
    restoreStarred(h.db, prev);
    const stage = (id: string) => getBoard(h.db, DATE, o).plays.find((p) => p.id === id)!.star?.stage;
    expect([stage(a!.id), stage(b!.id)]).toEqual(["review", "review"]);
  });

  it("starring a scratched play puts it back in review instead of wiping it", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const [a] = getBoard(h.db, DATE, o).plays;
    const get = () => getBoard(h.db, DATE, o).plays.find((p) => p.id === a!.id)!;
    setPlayState(h.db, a!.id, { stage: "cut", cutReason: "Bad price" });
    expect(get()).toMatchObject({ saved: false, star: { stage: "cut" } });
    setPlayState(h.db, a!.id, { saved: true });
    expect(get()).toMatchObject({ saved: true, star: { stage: "review", reason: null } });
  });

  it("reads scratched rows saved by the old version as not starred", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const [a] = getBoard(h.db, DATE, o).plays;
    h.db.insert(userState).values({ playId: a!.id, saved: true, stage: "cut" }).run();
    const p = getBoard(h.db, DATE, o).plays.find((x) => x.id === a!.id)!;
    expect(p).toMatchObject({ saved: false, star: { stage: "cut" } });
    // the badge counts only starred plays
    expect(getBoard(h.db, DATE, o).plays.filter((x) => x.saved)).toHaveLength(0);
  });

  it("scratches the rest, clears all, and undoes both exactly", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const [a, b] = getBoard(h.db, DATE, o).plays;
    const stages = () =>
      Object.fromEntries(
        getBoard(h.db, DATE, o)
          .plays.filter((p) => p.star)
          .map((p) => [
            p.id,
            { saved: p.saved, stage: p.star!.stage, reason: p.star!.reason, at: p.star!.at },
          ]),
      );
    setPlayState(h.db, a!.id, { stage: "list" }, new Date("2026-11-27T17:01:00Z"));
    setPlayState(h.db, b!.id, { saved: true }, new Date("2026-11-27T17:02:00Z"));
    logFinalList(h.db, DATE, o, h.clock.now);
    const before = stages();

    // scratch the rest: only the play in review moves
    const rest = clearStarred(h.db, DATE, "rest");
    expect(rest.map((r) => r.id)).toEqual([b!.id]);
    expect(stages()[b!.id]).toMatchObject({ saved: false, stage: "cut" });
    expect(stages()[a!.id]).toMatchObject({ saved: true, stage: "list" });
    restoreStarred(h.db, rest);
    expect(stages()).toEqual(before);

    // clear all takes scratched and kept plays off too, and undo puts back reasons and list order
    setPlayState(h.db, b!.id, { stage: "cut", cutReason: "Gut call" }, new Date("2026-11-27T17:03:00Z"));
    const mid = stages();
    const all = clearStarred(h.db, DATE, "all");
    expect(all).toHaveLength(2);
    expect(getBoard(h.db, DATE, o).plays.filter((p) => p.star || p.saved)).toHaveLength(0);
    // My record keeps the pick you saved
    expect(
      h.db
        .select()
        .from(picksT)
        .all()
        .map((p) => p.playId),
    ).toEqual([a!.id]);
    restoreStarred(h.db, all);
    expect(stages()).toEqual(mid);

    // other days are untouched
    expect(clearStarred(h.db, "2026-11-01", "all")).toEqual([]);
  });

  it("a rescan drops plays you unstarred but keeps starred and scratched ones", async () => {
    const h = harness();
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const base = h.db.select().from(playsT).all()[0]!;
    // plays an earlier scan listed that this scan won't bring back
    for (const id of ["gone-unstarred", "gone-starred", "gone-cut", "gone-untouched"])
      h.db
        .insert(playsT)
        .values({ ...base, id })
        .run();
    setPlayState(h.db, "gone-unstarred", { saved: true });
    setPlayState(h.db, "gone-unstarred", { saved: false });
    setPlayState(h.db, "gone-starred", { saved: true });
    setPlayState(h.db, "gone-cut", { stage: "cut" });
    await runScan(h.db, cfg, DATE, h.deps, { research: false });
    const left = new Set(
      h.db
        .select({ id: playsT.id })
        .from(playsT)
        .all()
        .map((r) => r.id),
    );
    expect([...left].filter((id) => id.startsWith("gone-")).sort()).toEqual(["gone-cut", "gone-starred"]);
  });
});
