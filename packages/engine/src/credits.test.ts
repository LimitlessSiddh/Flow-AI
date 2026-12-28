import type { Game, LeagueSource, OddsApi, Quote, TeamGameResult, TeamRef } from "@flow/data";
import { openDb, playHistory, scans, eq } from "@flow/db";
import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { runScan, type ScanDeps } from "./scan.js";

const NYK: TeamRef = { code: "NYK", name: "New York Knicks", sourceId: "18" };
const MIA: TeamRef = { code: "MIA", name: "Miami Heat", sourceId: "14" };
const DATE = "2026-12-22";
const game: Game = {
  id: "nba-2026-12-22-mia-nyk",
  league: "NBA",
  date: DATE,
  startTime: "2026-12-23T00:30:00Z",
  status: "scheduled",
  home: NYK,
  away: MIA,
  sourceId: "espn:1",
};
const cfg = { ...loadConfig({}), estimatedLines: false };

/** A slate with one game, a player who scores 25 to 30 every night, and an odds feed that counts its credits. */
function setup(remaining: number) {
  const calls = { lines: 0, props: 0 };
  const clock = { now: new Date("2026-12-22T14:00:00Z") };
  const quote = (book: string, odds: number, more: Partial<Quote>): Quote => ({
    book,
    bookTitle: book,
    gameId: game.id,
    kind: "moneyline",
    side: "NYK",
    line: null,
    odds,
    retrievedAt: clock.now.toISOString(),
    ...more,
  });
  const credits = { remaining: null as number | null, used: null };
  let left = remaining;
  const spend = (n: number) => {
    left -= n;
    credits.remaining = left;
  };
  const odds = {
    credits,
    gameLines: async () => {
      calls.lines++;
      spend(3);
      return [quote("betmgm_ca_on", -140, {}), quote("fanduel", -125, {})];
    },
    events: async () => {
      credits.remaining = left;
      return [{ id: "ev1", home: NYK.name, away: MIA.name, commence: game.startTime }];
    },
    props: async () => {
      calls.props++;
      spend(1);
      return [
        quote("betmgm_ca_on", -115, {
          kind: "prop",
          player: "Jalen Test",
          stat: "points",
          side: "Over",
          line: 20.5,
        }),
      ];
    },
  };
  const wins: TeamGameResult[] = Array.from({ length: 12 }, (_, i) => ({
    date: `2026-12-${String(i + 1).padStart(2, "0")}`,
    opponent: "XXX",
    home: true,
    scored: 115,
    allowed: 101,
  }));
  const none = (league: "NFL" | "NHL"): LeagueSource => ({
    league,
    games: async () => [],
    teamResults: async () => [],
    roster: async () => [],
    playerLog: async () => [],
  });
  const nba: LeagueSource = {
    league: "NBA",
    games: async () => [game],
    teamResults: async () => wins,
    roster: async (t) =>
      t.code === "NYK" ? [{ id: "1", name: "Jalen Test", team: "NYK", league: "NBA" }] : [],
    playerLog: async () =>
      wins.map((w, i) => ({
        date: w.date,
        opponent: "XXX",
        home: true,
        minutes: 34,
        stats: { points: 25 + (i % 6) },
      })),
  };
  const deps: ScanDeps = {
    sources: { NBA: nba, NFL: none("NFL"), NHL: none("NHL") },
    odds: odds as unknown as OddsApi,
    espnLines: async () => [],
    research: null,
    now: () => clock.now,
  };
  const db = openDb(":memory:");
  const scan = async () => {
    const id = await runScan(db, { ...cfg, ratingRule: false }, DATE, deps, { research: false });
    return db.select().from(scans).where(eq(scans.id, id)).get()!;
  };
  const board = () =>
    db
      .select()
      .from(playHistory)
      .all()
      .filter((h) => h.onBoard);
  return { db, calls, clock, credits, scan, board, left: () => left };
}

describe("Odds credits", () => {
  it("lets a rescan buy fresh prices while there are credits to spare", async () => {
    const h = setup(400);
    await h.scan();
    h.clock.now = new Date("2026-12-22T17:30:00Z");
    await h.scan();
    expect(h.calls).toEqual({ lines: 2, props: 2 });
  });

  it("reuses prices for 3 hours after a scan that bought them", async () => {
    const h = setup(400);
    await h.scan();
    h.clock.now = new Date("2026-12-22T16:00:00Z"); // 2 hours later
    const again = await h.scan();
    expect(h.calls).toEqual({ lines: 1, props: 1 });
    expect(again.steps.some((s) => /less than 3 hours ago/.test(s.text))).toBe(true);
    expect(h.board().find((p) => p.kind === "prop")).toMatchObject({ odds: -115, lineSource: "book" });
  });

  it("keeps today's credits for the 9 AM scan when a scan runs earlier", async () => {
    const h = setup(400);
    h.clock.now = new Date("2026-12-22T05:36:00Z"); // 12:36 AM in Toronto
    const early = await h.scan();
    expect(h.calls).toEqual({ lines: 0, props: 0 });
    expect(early.steps.some((s) => /Before 9 AM/.test(s.text))).toBe(true);
    h.clock.now = new Date("2026-12-22T14:00:00Z"); // 9 AM
    await h.scan();
    expect(h.calls).toEqual({ lines: 1, props: 1 });
  });

  it("still lets the 9 AM scan buy game lines after an early scan saved a credit count", async () => {
    // Dec 22: 101 held. The app has kept a count since an earlier day.
    const h = setup(110);
    h.credits.remaining = 110;
    h.clock.now = new Date("2026-12-22T05:30:00Z"); // 12:30 AM
    const early = await h.scan();
    expect(early.oddsCreditsRemaining).toBe(110);
    h.clock.now = new Date("2026-12-22T14:00:00Z"); // 9 AM
    await h.scan();
    expect(h.calls.lines).toBe(1);
  });

  it("says when credits are low", async () => {
    const h = setup(50);
    const s = await h.scan();
    expect(s.steps.some((x) => /Only \d+ Odds API credits left/.test(x.text))).toBe(true);
  });

  it("keeps credits for later mornings, and a rescan keeps the prices it can't buy", async () => {
    // Dec 22: 10 days left. 20 reserve + 9 mornings x 9 credits = 101 held.
    const h = setup(103);
    await h.scan();
    expect(h.calls.lines).toBe(1); // the first scan of the day always gets game lines
    const before = h.board().map((p) => [p.playId, p.odds, p.book]);
    expect(before.length).toBeGreaterThan(0);

    h.clock.now = new Date("2026-12-22T18:00:00Z");
    h.credits.remaining = 480; // the app was open since last month; its own count is wrong
    const again = await h.scan();
    expect(h.calls).toEqual({ lines: 1, props: 0 });
    expect(h.left()).toBe(100);
    expect(again.steps.some((s) => /reuses today's prices/.test(s.text))).toBe(true);
    expect(h.board().map((p) => [p.playId, p.odds, p.book])).toEqual(before);
  });

  it("keeps a prop's real price when a rescan can't afford a new one", async () => {
    const h = setup(120);
    await h.scan(); // 117 left after game lines: 16 to spare over 10 days, so 1 prop call
    expect(h.calls.props).toBe(1);
    const prop = () => h.board().find((p) => p.kind === "prop");
    expect(prop()).toMatchObject({ odds: -115, lineSource: "book" });
    for (let i = 0; i < 6; i++) {
      h.clock.now = new Date(Date.parse("2026-12-22T17:01:00Z") + i * 3 * 3_600_000); // past the 3-hour reuse
      await h.scan();
    }
    expect(h.left()).toBeGreaterThanOrEqual(101); // what the 9 later mornings and the reserve need
    expect(prop()).toMatchObject({ odds: -115, lineSource: "book" });
  });

  it("saves the best price across books on each play", async () => {
    const h = setup(400);
    await h.scan();
    expect(h.board().find((p) => p.kind === "moneyline")).toMatchObject({
      odds: -140,
      bestOdds: -125,
      bestBook: "fanduel",
      bookCount: 2,
    });
  });
});
