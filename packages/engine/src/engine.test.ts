import { describe, expect, it } from "vitest";
import { openDb } from "@flow/db";
import type { Game, LeagueSource, Player, PlayerGame, Quote, TeamGameResult, TeamRef } from "@flow/data";
import { loadConfig } from "./config.js";
import { clearManualPrice, getBoard, getPlay, setManualPrice, datesSummary } from "./board.js";
import { runScan, type ScanDeps } from "./scan.js";
import { settleDate } from "./settle.js";
import { addManualPlay, rescorePropAtLine, restoreScanLine } from "./manual.js";
import { pickFromPlay } from "./record/picks.js";
import type { ResearchProvider } from "./research/types.js";

const DATE = "2026-11-27";
const BOS: TeamRef = { code: "BOS", name: "Boston Celtics", sourceId: "2" };
const ORL: TeamRef = { code: "ORL", name: "Orlando Magic", sourceId: "19" };
const game: Game = {
  id: "nba-2026-11-27-bos-orl",
  league: "NBA",
  date: DATE,
  startTime: "2026-11-28T00:00:00Z",
  status: "scheduled",
  home: ORL,
  away: BOS,
  sourceId: "espn:1",
};
const hale: Player = { id: "espn:9", name: "Marcus Hale", team: "BOS", league: "NBA", position: "F" };
// No book prices Cole, so Flow estimates his lines.
const cole: Player = { id: "espn:12", name: "Dana Cole", team: "ORL", league: "NBA", position: "G" };
const colePts = [10, 11, 9, 12, 10, 14, 16, 18, 17, 19, 20, 21];
const coleLog: PlayerGame[] = colePts.map((v, i) => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  stats: { points: v, rebounds: 3, assists: 2, threes: 1 },
  minutes: 30,
}));
const pts = [22, 25, 19, 28, 24, 31, 29, 33, 27, 34, 30, 32];
const haleLog: PlayerGame[] = pts.map((v, i) => ({
  date: `2026-11-${String(i + 1).padStart(2, "0")}`,
  stats: { points: v },
  minutes: 34 + (i % 3),
}));
const results = (wins: boolean[]): TeamGameResult[] =>
  wins.map((w, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, "0")}`,
    opponent: "XXX",
    home: i % 2 === 0,
    scored: w ? 115 : 101,
    allowed: w ? 104 : 110,
  }));

function fakeNba(final = false): LeagueSource {
  return {
    league: "NBA",
    games: async () => [final ? { ...game, status: "final", homeScore: 99, awayScore: 112 } : game],
    teamResults: async (t) =>
      t.code === "BOS"
        ? results([true, true, false, true, true, true, false, true, true, true])
        : results([false, false, true, false, false, true, false, false, true, false]),
    roster: async (t) => (t.code === "BOS" ? [hale] : [cole]),
    playerLog: async (p, before) =>
      p.id === cole.id
        ? coleLog.filter((g) => g.date < before)
        : [...haleLog, ...(before > DATE ? [{ date: DATE, stats: { points: 29 } }] : [])].filter(
            (g) => g.date < before,
          ),
  };
}
const empty: LeagueSource = {
  league: "NHL",
  games: async () => [],
  teamResults: async () => [],
  roster: async () => [],
  playerLog: async () => [],
};

const quotes: Quote[] = [
  {
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: game.id,
    kind: "prop",
    stat: "points",
    player: "Marcus Hale",
    side: "Over",
    line: 26.5,
    odds: -115,
    retrievedAt: new Date().toISOString(),
  },
  {
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: game.id,
    kind: "prop",
    stat: "points",
    player: "Marcus Hale",
    side: "Under",
    line: 26.5,
    odds: -105,
    retrievedAt: new Date().toISOString(),
  },
  {
    book: "fanduel",
    bookTitle: "FanDuel",
    gameId: game.id,
    kind: "prop",
    stat: "points",
    player: "Marcus Hale",
    side: "Over",
    line: 26.5,
    odds: -120,
    retrievedAt: new Date().toISOString(),
  },
  {
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: game.id,
    kind: "moneyline",
    side: "BOS",
    line: null,
    odds: -180,
    retrievedAt: new Date().toISOString(),
  },
  {
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: game.id,
    kind: "moneyline",
    side: "ORL",
    line: null,
    odds: 150,
    retrievedAt: new Date().toISOString(),
  },
];

const research: ResearchProvider = {
  name: "Fake",
  research: async () => ({
    availability: { status: "ok", text: "Not on the injury report." },
    read: "Hale is taking more shots since the starting lineup changed.",
    counter: "Orlando's defense is top five.",
    context: [{ label: "Shot attempts", recent: 21, season: 18 }],
    sources: [
      {
        publisher: "ESPN",
        title: "Injury report",
        url: "https://www.espn.com/nba/injuries",
        corroborated: true,
      },
      {
        publisher: "NBA.com",
        title: "Official injury report",
        url: "https://official.nba.com/",
        corroborated: true,
      },
    ],
  }),
};

function deps(final = false): ScanDeps {
  return {
    sources: { NBA: fakeNba(final), NFL: { ...empty, league: "NFL" }, NHL: empty },
    odds: null,
    espnLines: async (lg) => (lg === "NBA" ? quotes : []),
    research,
    now: () => new Date(),
  };
}

/** Hale's and Cole's last games miss their lines, so their Overs have no 4-game streak to beat the rating rule. */
function coolDeps(): ScanDeps {
  const d = deps();
  const nba = d.sources.NBA!;
  return {
    ...d,
    sources: {
      ...d.sources,
      NBA: {
        ...nba,
        playerLog: async (p, before) => {
          const log = await nba.playerLog(p, before);
          const last = p.id === hale.id ? 22 : 8;
          return log.map((g, i) =>
            i === log.length - 1 ? { ...g, stats: { ...g.stats, points: last } } : g,
          );
        },
      },
    },
  };
}

const cfg = { ...loadConfig({}), researchTopN: 20 };
const o = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: "Betway" };

describe("scan → board → price → settle", () => {
  it("runs end to end", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const board = getBoard(db, DATE, o);
    expect(board.games).toHaveLength(1);
    expect(board.scan?.status).toBe("done");

    const prop = board.plays.find((p) => p.kind === "prop" && p.subject === "Marcus Hale")!;
    expect(prop).toBeDefined();
    expect(prop.side).toBe("Over"); // over beats under on signal
    expect(prop.signal).toBeGreaterThanOrEqual(65);
    expect(prop.price?.book).toBe("betmgm_ca_on"); // first book in your order, no Betway price yet
    expect(prop.isPreferredBook).toBe(false);

    const ml = board.plays.find((p) => p.kind === "moneyline");
    expect(ml?.side).toBe("BOS");

    const detail = getPlay(db, prop.id, o)!;
    expect(detail.read).toContain("more shots");
    expect(detail.sources).toHaveLength(2);
    expect(detail.prices.map((p) => p.book)).toEqual(["betmgm_ca_on", "fanduel"]);
    expect(detail.quality).toBe(3);

    // you type your Betway price
    setManualPrice(db, prop.id, 105, null);
    const after = getPlay(db, prop.id, o)!;
    expect(after.price?.bookTitle).toBe("Betway");
    expect(after.isPreferredBook).toBe(true);
    expect(after.value!).toBeGreaterThan(prop.value!);

    pickFromPlay(db, prop.id, o);

    // rescan keeps your Betway price
    await runScan(db, cfg, DATE, deps());
    expect(getPlay(db, prop.id, o)!.price?.book).toBe("betway");

    // games go final
    const n = await settleDate(db, deps(true).sources, DATE);
    expect(n.plays).toBeGreaterThanOrEqual(2);
    expect(n.picks).toBe(1);
    const settled = getBoard(db, DATE, o);
    expect(settled.plays.find((p) => p.id === prop.id)!.result).toMatchObject({ won: true, value: 29 });
    expect(settled.plays.find((p) => p.kind === "moneyline")!.result?.won).toBe(true);
    expect(settled.week.won).toBe(1);
    const day = datesSummary(db, "2026-11-01", DATE)[0]!;
    expect(day).toMatchObject({ date: DATE, won: 2 });
    expect(day.profit).toBeGreaterThan(0);
    expect(day.picks).toEqual({ won: 1, lost: 0, pending: 0 });
  });

  it("estimates lines for unpriced players, and re-scores at your Betway line", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const board = getBoard(db, DATE, o);
    // Hale's points have a real price, so no estimated duplicate
    expect(board.plays.filter((p) => p.subject === "Marcus Hale" && p.stat === "points")).toHaveLength(1);
    expect(board.plays.find((p) => p.subject === "Marcus Hale")!.lineSource).toBe("book");

    const est = board.plays.find((p) => p.subject === "Dana Cole" && p.stat === "points")!;
    expect(est).toBeDefined();
    expect(est.lineSource).toBe("estimated");
    expect(est.line).toBe(15.5); // midpoint of 14.75 season and 16.6 recent, to the half point
    expect(est.side).toBe("Over");
    expect(est.price).toBeNull();
    expect(est.value).toBeNull();

    // you type Betway's real line and price
    expect(await rescorePropAtLine(db, deps(), est.id, 19.5)).toBe(true);
    setManualPrice(db, est.id, -110, 19.5);
    const mine = getPlay(db, est.id, o)!;
    expect(mine.lineSource).toBe("book");
    expect(mine.line).toBe(19.5);
    expect(mine.signal!).toBeLessThan(est.signal!); // a higher line is harder to clear
    expect(mine.value).not.toBeNull();

    // a rescan keeps your line
    await runScan(db, cfg, DATE, deps());
    expect(getPlay(db, est.id, o)!.line).toBe(19.5);

    // clearing your price puts Flow's estimate back
    expect(await restoreScanLine(db, deps(), est.id)).toBe(true);
    clearManualPrice(db, est.id);
    const back = getPlay(db, est.id, o)!;
    expect(back).toMatchObject({ line: 15.5, lineSource: "estimated", signal: est.signal, price: null });
  });

  it("adds a play you found on Betway", async () => {
    const db = openDb(":memory:");
    const id = await addManualPlay(db, cfg, deps(), {
      date: DATE,
      league: "NBA",
      player: "marcus hale",
      stat: "points",
      side: "Over",
      line: 27.5,
      odds: -110,
    });
    const p = getPlay(db, id, o)!;
    expect(p.origin).toBe("manual");
    expect(p.price).toMatchObject({ bookTitle: "Betway", odds: -110 });
    expect(p.signal).not.toBeNull();
  });
});

describe("anytime touchdown props", () => {
  const BUF: TeamRef = { code: "BUF", name: "Buffalo Bills", sourceId: "2" };
  const MIA: TeamRef = { code: "MIA", name: "Miami Dolphins", sourceId: "15" };
  const nfl: Game = {
    id: "nfl-2026-11-29-buf-mia",
    league: "NFL",
    date: DATE,
    startTime: "2026-11-29T18:00:00Z",
    status: "scheduled",
    home: MIA,
    away: BUF,
    sourceId: "espn:2",
  };
  // Both scored in 4 of 11 games: a hit rate the Signal cutoff alone would hide.
  const tds = [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  const wr = (name: string, team: string, id: string): Player => ({
    id,
    name,
    team,
    league: "NFL",
    position: "WR",
  });
  const cheap = wr("Kai Rivers", "BUF", "espn:30");
  const pricey = wr("Theo Banks", "MIA", "espn:31");
  const log: PlayerGame[] = tds.map((v, i) => ({
    date: `2026-09-${String(i + 1).padStart(2, "0")}`,
    stats: { anytimeTd: v, recYds: 40, receptions: 4 },
  }));
  const td = (player: string, odds: number): Quote => ({
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: nfl.id,
    kind: "prop",
    stat: "anytimeTd",
    player,
    side: "Over",
    line: 0.5,
    odds,
    retrievedAt: new Date().toISOString(),
  });
  const src: LeagueSource = {
    league: "NFL",
    games: async () => [nfl],
    teamResults: async () => [],
    roster: async (t) => (t.code === "BUF" ? [cheap] : [pricey]),
    playerLog: async () => log,
  };

  it("shows a priced TD play when the price beats Flow's chance, even under the Signal cutoff", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, {
      sources: { NBA: { ...empty, league: "NBA" }, NFL: src, NHL: empty },
      odds: null,
      espnLines: async (lg) => (lg === "NFL" ? [td(cheap.name, 200), td(pricey.name, -150)] : []),
      research,
      now: () => new Date(),
    });
    const plays = getBoard(db, DATE, o).plays.filter((p) => p.stat === "anytimeTd");
    const kai = plays.find((p) => p.subject === cheap.name)!;
    expect(kai).toBeDefined();
    expect(kai.signal!).toBeLessThan(55);
    expect(kai.lineSource).toBe("book");
    expect(kai.value!).toBeGreaterThan(0);
    // -150 needs 60%, more than Flow's chance, so it stays off the board
    expect(plays.find((p) => p.subject === pricey.name)).toBeUndefined();
  });

  it("keeps long-shot TD prices off the board even when Flow's chance beats them", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, {
      sources: { NBA: { ...empty, league: "NBA" }, NFL: src, NHL: empty },
      odds: null,
      // +260 needs 27.8%: Flow's ~38% beats it, but long shots went 2-27 in the Dec 14 review
      espnLines: async (lg) => (lg === "NFL" ? [td(cheap.name, 260)] : []),
      research,
      now: () => new Date(),
    });
    const plays = getBoard(db, DATE, o).plays.filter((p) => p.stat === "anytimeTd");
    expect(plays.find((p) => p.subject === cheap.name)).toBeUndefined();
  });
});

describe("video game ratings on the play detail", () => {
  it("refreshes during a scan and shows the player's overall, matched with his team", async () => {
    const db = openDb(":memory:");
    const filler = Array.from({ length: 250 }, (_, i) => ({
      league: "NBA" as const,
      game: "NBA 2K27",
      name: `Filler ${i}`,
      team: "Nowhere",
      position: null,
      overall: 60,
      source: "NBA 2K",
    }));
    const ratings = async (lg: string) =>
      lg === "NBA"
        ? [
            { ...filler[0]!, name: "Marcus Hale", team: "Boston Celtics", overall: 87 },
            { ...filler[0]!, name: "Marcus Hale", team: "Orlando Magic", overall: 66 },
            ...filler,
          ]
        : [];
    await runScan(db, cfg, DATE, { ...deps(), ratings });
    const board = getBoard(db, DATE, o);
    expect(board.scan?.steps.some((s) => s.text.includes("NBA 2K27 ratings updated"))).toBe(true);
    // NFL and NHL came back empty: a warning, not a failed scan
    expect(board.scan?.status).toBe("done");
    const prop = board.plays.find((p) => p.kind === "prop" && p.subject === "Marcus Hale")!;
    expect(prop.overall).toBe(87); // the board carries it too, for the Rating filter
    expect(getPlay(db, prop.id, o)!.rating).toMatchObject({
      game: "NBA 2K27",
      overall: 87,
      source: "NBA 2K",
    });
    const ml = board.plays.find((p) => p.kind === "moneyline")!;
    expect(ml.overall).toBeNull();
    expect(getPlay(db, ml.id, o)!.rating).toBeNull();
  });
});

describe("rating rule", () => {
  const nba = (hale: number) => async (lg: string) =>
    lg === "NBA"
      ? [
          {
            league: "NBA" as const,
            game: "NBA 2K27",
            name: "Marcus Hale",
            team: "Boston Celtics",
            position: null,
            overall: hale,
            source: "NBA 2K",
          },
          ...Array.from({ length: 100 }, (_, i) => ({
            league: "NBA" as const,
            game: "NBA 2K27",
            name: `Filler ${i}`,
            team: "Nowhere",
            position: null,
            overall: 85,
            source: "NBA 2K",
          })),
        ]
      : [];
  const props = (db: ReturnType<typeof openDb>) =>
    getBoard(db, DATE, o).plays.filter((p) => p.kind === "prop");

  it("keeps an Over on a player under 80 off the board and says why", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, { ...coolDeps(), ratings: nba(76) });
    const board = getBoard(db, DATE, o);
    expect(props(db).find((p) => p.subject === "Marcus Hale" && p.side === "Over")).toBeUndefined();
    // Dana Cole isn't in the Top 100, so Overs on him count as under 80 too
    expect(props(db).find((p) => p.subject === "Dana Cole" && p.side === "Over")).toBeUndefined();
    expect(board.leftOff[0]!.reason).toContain("Rating rule. Over on a player rated 76 in NBA 2K27");
    expect(board.scan?.steps.some((s) => s.text.startsWith("Rating rule kept"))).toBe(true);
    // team markets are untouched
    expect(board.plays.some((p) => p.kind === "moneyline")).toBe(true);
  });

  it("lets the same Over through for a player rated 80 or more", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, { ...deps(), ratings: nba(88) });
    expect(props(db).find((p) => p.subject === "Marcus Hale" && p.side === "Over")).toBeDefined();
  });

  it("does nothing when a league has no ratings saved, or when it's turned off", async () => {
    const none = openDb(":memory:");
    await runScan(none, cfg, DATE, deps());
    expect(props(none).find((p) => p.subject === "Marcus Hale")).toBeDefined();
    const off = openDb(":memory:");
    await runScan(off, { ...cfg, ratingRule: false }, DATE, { ...deps(), ratings: nba(76) });
    expect(props(off).find((p) => p.subject === "Marcus Hale" && p.side === "Over")).toBeDefined();
  });

  it("puts a Watch note on a play you add by hand that breaks it", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, { ...coolDeps(), ratings: nba(76) });
    const id = await addManualPlay(db, cfg, coolDeps(), {
      date: DATE,
      league: "NBA",
      player: "Marcus Hale",
      stat: "points",
      side: "Over",
      line: 24.5,
      odds: -110,
    });
    expect(getPlay(db, id, o)!.watch).toContain(
      "Breaks your rating rule. Over on a player rated 76 in NBA 2K27, under 80.",
    );
  });
});

describe("hit 4 straight beats the rating rule", () => {
  const nba76 = async (lg: string) =>
    lg === "NBA"
      ? [
          {
            league: "NBA" as const,
            game: "NBA 2K27",
            name: "Marcus Hale",
            team: "Boston Celtics",
            position: null,
            overall: 76,
            source: "NBA 2K",
          },
          ...Array.from({ length: 100 }, (_, i) => ({
            league: "NBA" as const,
            game: "NBA 2K27",
            name: `Filler ${i}`,
            team: "Nowhere",
            position: null,
            overall: 85,
            source: "NBA 2K",
          })),
        ]
      : [];

  it("shows an Over on a player under 80 that cleared in each of his last 4+ games, and says why", async () => {
    const db = openDb(":memory:");
    // Hale cleared 26.5 in each of his last 7 games
    await runScan(db, cfg, DATE, { ...deps(), ratings: nba76 });
    const board = getBoard(db, DATE, { ...o, ratingRule: true });
    const over = board.plays.find((p) => p.subject === "Marcus Hale" && p.side === "Over")!;
    expect(over).toBeDefined();
    expect(over.streak).toBeGreaterThanOrEqual(4);
    expect(over.streakPass).toBe(
      `Hit ${over.streak} straight, so it's on the board even though it breaks your rating rule. Over on a player rated 76 in NBA 2K27, under 80.`,
    );
    // no Watch note for breaking the rule, and it isn't listed as left off
    expect(over.watch.some((w) => w.includes("rating rule"))).toBe(false);
    expect(
      board.leftOff.some((l) => l.market.includes("Marcus Hale") && l.reason.startsWith("Rating rule")),
    ).toBe(false);
    expect(board.scan?.steps.some((s) => s.text.includes("hit 4 straight"))).toBe(true);
    expect(getPlay(db, over.id, o)!.streakPass).toBe(over.streakPass);
  });

  it("goes back to the rule when your Betway line breaks the streak", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, { ...deps(), ratings: nba76 });
    const over = getBoard(db, DATE, o).plays.find((p) => p.subject === "Marcus Hale" && p.side === "Over")!;
    // at 30.5 his last game (32) clears but the one before (30) doesn't: 1 straight
    await rescorePropAtLine(db, deps(), over.id, 30.5);
    const { refreshFlags } = await import("./scan.js");
    refreshFlags(db, DATE);
    const after = getPlay(db, over.id, o)!;
    expect(after.streak).toBeLessThan(4);
    expect(after.streakPass).toBeNull();
    expect(after.watch).toContain(
      "Breaks your rating rule. Over on a player rated 76 in NBA 2K27, under 80.",
    );
  });

  it("adds no badge for plays that don't break the rule, or when the rule is off", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, { ...deps(), ratings: nba76 });
    const over = getBoard(db, DATE, { ...o, ratingRule: false }).plays.find(
      (p) => p.subject === "Marcus Hale" && p.side === "Over",
    )!;
    expect(over.streakPass).toBeNull();
    expect(
      getBoard(db, DATE, o)
        .plays.filter((p) => p.kind !== "prop")
        .every((p) => p.streakPass == null),
    ).toBe(true);
  });
});

describe("a scan after tip-off", () => {
  it("keeps the plays and left-off list from the earlier scan", async () => {
    const db = openDb(":memory:");
    await runScan(db, cfg, DATE, deps());
    const before = getBoard(db, DATE, o);
    expect(before.plays.length).toBeGreaterThan(0);
    // every game has started, so the late scan has nothing to score
    await runScan(db, cfg, DATE, deps(true));
    const after = getBoard(db, DATE, o);
    expect(after.plays.map((p) => p.id).sort()).toEqual(before.plays.map((p) => p.id).sort());
    expect(after.leftOff).toEqual(before.leftOff);
  });
});

describe("research parsing", () => {
  it("trims long text instead of rejecting the whole result", async () => {
    const { ResearchResult } = await import("./research/types.js");
    const r = ResearchResult.parse({
      availability: { status: "ok", text: "word ".repeat(200) },
      read: "Short read.",
      counter: "Short counter.",
    });
    expect(r.availability.text.length).toBeLessThanOrEqual(400);
    expect(r.availability.text.endsWith("…")).toBe(true);
    expect(r.sources).toEqual([]);
  });
});
