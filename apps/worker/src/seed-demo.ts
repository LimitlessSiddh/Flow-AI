/**
 * Dev only: fills a separate database with made-up games so you can look at the UI without network access.
 * Usage: DATABASE_PATH=data/demo.db pnpm --filter @flow/worker exec tsx src/seed-demo.ts
 */
import { addDays, impliedFromAmerican, localDate, MODEL_VERSION, type League } from "@flow/core";
import type { Game, LeagueSource, Player, PlayerGame, Quote, TeamGameResult, TeamRef } from "@flow/data";
import { openDb, picks as picksT, playHistory } from "@flow/db";
import {
  addClimbBet,
  getClimb,
  importBookCheck,
  IMPORT_MIN_PLAYERS,
  importRatings,
  importResearch,
  loadConfig,
  moveClimb,
  runScan,
  setPlayState,
  type ScanDeps,
} from "@flow/engine";

/** One pick a day at each kind of price: your book, another book, and another book's closing price. */
const PICK_PRICE = [
  { book: "betway", priceFrom: "you" },
  { book: "betmgm_ca_on", priceFrom: "flow" },
  { book: "draftkings", priceFrom: "close" },
] as const;

const cfg = loadConfig();
if (!/demo/.test(cfg.databasePath)) {
  console.error("Refusing to seed: set DATABASE_PATH to a file with 'demo' in its name.");
  process.exit(1);
}
const db = openDb(cfg.databasePath);
const date = localDate(new Date(), cfg.timezone);
const t = (code: string, name: string, color: string): TeamRef => ({ code, name, sourceId: code, color });
const T = {
  BOS: t("BOS", "Boston Celtics", "#007A33"),
  ORL: t("ORL", "Orlando Magic", "#0077C0"),
  DEN: t("DEN", "Denver Nuggets", "#0E2240"),
  PHX: t("PHX", "Phoenix Suns", "#E56020"),
  TOR: t("TOR", "Toronto Maple Leafs", "#00205B"),
  DET: t("DET", "Detroit Red Wings", "#CE1126"),
};
const mk = (league: League, away: TeamRef, home: TeamRef, hour: number): Game => ({
  id: `${league}-${date}-${away.code}-${home.code}`.toLowerCase(),
  league,
  date,
  startTime: new Date(`${date}T${String(hour).padStart(2, "0")}:00:00-05:00`).toISOString(),
  status: "scheduled",
  away,
  home,
  sourceId: "demo",
});
const games = [mk("NBA", T.BOS, T.ORL, 19), mk("NBA", T.DEN, T.PHX, 21), mk("NHL", T.TOR, T.DET, 19)];
// Tomorrow has one game, so the day picker has a day ahead to open.
const tomorrow = addDays(date, 1);
const ahead: Game = {
  ...games[0]!,
  id: games[0]!.id.replace(date, tomorrow),
  date: tomorrow,
  startTime: new Date(Date.parse(games[0]!.startTime) + 86_400_000).toISOString(),
};
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const series = (n: number, base: number, trend: number, spread: number) =>
  Array.from({ length: n }, (_, i) =>
    Math.max(0, Math.round(base + trend * (i - n / 2) + (rnd() - 0.5) * spread)),
  );
const day = (i: number, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (n - i) * 2);
  return d.toISOString().slice(0, 10);
};
const players: (Player & {
  stat: "points" | "rebounds" | "shots";
  vals: number[];
  line: number;
  o: number;
  u: number;
})[] = [
  {
    id: "d:1",
    name: "Jordan Hale",
    team: "BOS",
    league: "NBA",
    position: "F",
    stat: "points",
    vals: series(18, 25, 0.6, 9),
    line: 26.5,
    o: -115,
    u: -105,
  },
  {
    id: "d:2",
    name: "Theo Banks",
    team: "ORL",
    league: "NBA",
    position: "C",
    stat: "rebounds",
    vals: series(18, 10, 0.25, 5),
    line: 10.5,
    o: -110,
    u: -110,
  },
  {
    id: "d:3",
    name: "Mika Laine",
    team: "TOR",
    league: "NHL",
    position: "C",
    stat: "shots",
    vals: series(18, 3.4, 0.12, 3),
    line: 3.5,
    o: 105,
    u: -135,
  },
  {
    id: "d:4",
    name: "Cole Ridley",
    team: "PHX",
    league: "NBA",
    position: "G",
    stat: "points",
    vals: series(16, 21, 0.5, 8),
    line: 22.5,
    o: -125,
    u: 105,
  },
];
const results = (code: string): TeamGameResult[] =>
  Array.from({ length: 16 }, (_, i) => {
    const s = 100 + Math.round(rnd() * 25) + (code === "BOS" || code === "DEN" ? 6 : 0);
    return {
      date: day(i, 16),
      opponent: "OPP",
      home: i % 2 === 0,
      scored: code === "TOR" || code === "DET" ? Math.round(s / 34) : s,
      allowed:
        code === "TOR" || code === "DET" ? Math.round((100 + rnd() * 25) / 34) : 100 + Math.round(rnd() * 25),
    };
  });
const src = (league: League): LeagueSource => ({
  league,
  games: async (d) => [...games, ahead].filter((g) => g.league === league && g.date === d),
  teamResults: async (tm) => results(tm.code),
  roster: async (tm) => players.filter((p) => p.team === tm.code),
  playerLog: async (p) =>
    players
      .find((x) => x.id === p.id)!
      .vals.map<PlayerGame>((v, i, a) => ({
        date: day(i, a.length),
        opponent: "OPP",
        minutes: 30 + Math.round(rnd() * 8),
        stats: { [players.find((x) => x.id === p.id)!.stat]: v },
      })),
});
const now = new Date().toISOString();
const quotes: Quote[] = [];
for (const p of players) {
  const g = games.find((x) => x.home.code === p.team || x.away.code === p.team)!;
  for (const [book, title, adj] of [
    ["betmgm_ca_on", "BetMGM", 0],
    ["fanduel", "FanDuel", -5],
  ] as const) {
    quotes.push({
      book,
      bookTitle: title,
      gameId: g.id,
      kind: "prop",
      stat: p.stat,
      player: p.name,
      side: "Over",
      line: p.line,
      odds: p.o + adj,
      retrievedAt: now,
    });
    quotes.push({
      book,
      bookTitle: title,
      gameId: g.id,
      kind: "prop",
      stat: p.stat,
      player: p.name,
      side: "Under",
      line: p.line,
      odds: p.u + adj,
      retrievedAt: now,
    });
  }
}
for (const g of games) {
  quotes.push({
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: g.id,
    kind: "moneyline",
    side: g.away.code,
    line: null,
    odds: -150,
    retrievedAt: now,
  });
  quotes.push({
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: g.id,
    kind: "moneyline",
    side: g.home.code,
    line: null,
    odds: 130,
    retrievedAt: now,
  });
  const tot = g.league === "NHL" ? 6.5 : 226.5;
  quotes.push({
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: g.id,
    kind: "total",
    side: "Over",
    line: tot,
    odds: -110,
    retrievedAt: now,
  });
  quotes.push({
    book: "betmgm_ca_on",
    bookTitle: "BetMGM",
    gameId: g.id,
    kind: "total",
    side: "Under",
    line: tot,
    odds: -110,
    retrievedAt: now,
  });
}
quotes.push(...quotes.filter((q) => q.gameId === games[0]!.id).map((q) => ({ ...q, gameId: ahead.id })));
const deps: ScanDeps = {
  sources: { NBA: src("NBA"), NFL: src("NFL"), NHL: src("NHL") },
  odds: null,
  espnLines: async (lg) =>
    quotes.filter((q) => [...games, ahead].find((g) => g.id === q.gameId)?.league === lg),
  research: {
    name: "Demo",
    research: async (f) => ({
      availability: { status: "ok", text: `${f.subject} is not on the injury report (demo text).` },
      read: `Demo read for ${f.market}. In the real app this comes from Claude Code with sources.`,
      counter: "Demo counter-argument.",
      context: [],
      sources: [
        { publisher: "Demo", title: "Example source", url: "https://example.com/", corroborated: false },
      ],
    }),
  },
  now: () => new Date(),
};
await runScan(db, { ...cfg, researchTopN: 2 }, date, deps);
const first = db.query.plays.findFirst();
if (first) setPlayState(db, (await first)!.id, { saved: true });
await runScan(db, { ...cfg, researchTopN: 0 }, tomorrow, deps);

// Made-up graded history for the last two weeks, so the My record page has something to show.
const kinds = ["prop", "prop", "prop", "moneyline", "spread", "total"] as const;
for (let d = 1; d <= 14; d++) {
  const day = addDays(date, -d);
  for (let i = 0; i < 30; i++) {
    const kind = kinds[i % kinds.length]!;
    const league = i % 3 === 0 ? "NHL" : "NBA";
    const model = 0.38 + rnd() * 0.4;
    const odds = rnd() < 0.5 ? -110 - Math.round(rnd() * 60) : 100 + Math.round(rnd() * 80);
    const estimate = impliedFromAmerican(odds) + 0.35 * (model - impliedFromAmerican(odds));
    const outcome = rnd() < estimate ? "win" : "loss";
    const base = {
      date: day,
      league,
      kind,
      subject: `Demo ${kind} ${i}`,
      side: kind === "prop" || kind === "total" ? "Over" : "BOS",
      line: kind === "moneyline" ? null : 10.5,
      startTime: `${day}T23:00:00Z`,
      signal: Math.round(55 + rnd() * 40),
      model,
      estimate,
      value: (estimate - impliedFromAmerican(odds)) * 100,
      odds,
      closeOdds:
        odds < 0
          ? Math.min(-100, odds + (rnd() < 0.55 ? -8 : 8))
          : Math.max(100, odds + (rnd() < 0.55 ? -8 : 8)),
      closeLine: kind === "moneyline" ? null : 10.5,
      outcome,
      resultValue: null,
      gradedAt: `${addDays(day, 1)}T12:00:00Z`,
    };
    db.insert(playHistory)
      .values({
        ...base,
        playId: `demo:${day}:${i}`,
        gameId: `demo-${day}`,
        lineSource: "book",
        quality: 2,
        origin: "scan",
        modelVersion: MODEL_VERSION,
        firstSeenAt: `${day}T12:00:00Z`,
        snapshotAt: `${day}T12:00:00Z`,
      })
      .onConflictDoNothing()
      .run();
    if (i < 3)
      db.insert(picksT)
        .values({
          ...base,
          ...PICK_PRICE[i],
          ...(PICK_PRICE[i]?.priceFrom === "close" && { closeOdds: odds }),
          id: `demo-pick:${day}:${i}`,
          source: "manual",
          gradedBy: "flow",
        })
        .onConflictDoNothing()
        .run();
  }
}
// Two rated players, and hockey players nobody rates, for the Rating filter. After the scans, so the plays stay put.
importRatings(db, {
  league: "NBA",
  game: "NBA 2K27",
  source: "2kratings.com",
  readAt: `${date}T12:00:00Z`,
  players: [
    ["Jordan Hale", "Boston Celtics", "F", 88],
    ["Cole Ridley", "Phoenix Suns", "G", 82],
    // a shorter list is turned away as a bad read
    ...Array.from({ length: IMPORT_MIN_PLAYERS }, (_, i): [string, string, null, number] => [
      `Demo player ${i}`,
      "Nowhere",
      null,
      70,
    ]),
  ],
});
// Betway this morning: one play at Flow's line, one at another line, the hockey play not listed.
const look = { book: "betway", title: "Betway", date, checkedAt: `${date}T12:00:00Z` };
importBookCheck(db, {
  ...look,
  league: "NBA",
  teams: ["BOS", "ORL", "DEN", "PHX"],
  stats: ["points", "rebounds"],
  offers: [
    { player: "Jordan Hale", team: "BOS", stat: "points", line: 26.5, over: -120, under: -110 },
    { player: "Cole Ridley", team: "PHX", stat: "points", line: 20.5, over: -145, under: 115 },
  ],
});
importBookCheck(db, { ...look, league: "NHL", teams: ["TOR", "DET"], stats: ["shots"], offers: [] });

// Made-up claims for the Research page. The running test counts last week's demo props, plus two still waiting.
const claim = (id: string, text: string, verdict: string, finding: string, more: object) => ({
  id: `demo-${id}`,
  claim: `Demo: ${text}`,
  sport: "All sports",
  verdict,
  started: addDays(date, -7),
  finding,
  answer: `${finding} Every number on this page is made up.`,
  support: ["A made-up point for the claim."],
  against: ["A made-up point against it."],
  changed: "Nothing.",
  test: [{ label: "Checked on", value: "Demo plays" }],
  updates: [{ date: addDays(date, -7), who: "flow", text: "Demo study started." }],
  ...more,
});
importResearch(db, {
  studies: [
    claim("overs", "Overs make money", "testing", "Too early to say.", { target: { stop: 60, full: 120 } }),
    claim("rested", "Rested teams win more", "promising", "Rested teams won more.", {
      headline: { value: "+6.0", label: "more wins per 100", tone: "pos" },
      mini: { kind: "edge", value: 6 },
      read: { sample: "400 demo games", effect: "6 more wins per 100", luck: "maybe" },
      proof: {
        title: "Rested teams win more",
        how: "Take 100 games. A lit block is a win.",
        visual: {
          kind: "hundred",
          base: { label: "Tired", value: 47 },
          now: { label: "Rested", value: 53 },
        },
      },
    }),
    claim("parlays", "Parlays make money", "no_edge", "They lost the most.", {
      headline: { value: "–$18.00", label: "per $100", tone: "neg" },
      mini: { kind: "edge", value: -18 },
      read: { sample: "90 demo bets", effect: "Lost $18.00 per $100", luck: "real" },
      proof: {
        title: "Parlays lost more than single bets",
        how: "What you'd win or lose for every $100 bet.",
        visual: {
          kind: "money",
          rows: [
            { label: "Parlays", value: -18, low: -30, high: -6, n: 90, main: true },
            { label: "Single bets", value: -4, n: 300 },
          ],
        },
      },
    }),
    claim("overs-hot", "hot shooters carry it", "no_edge", "Same as everyone else.", {
      project: "demo-overs",
      headline: { value: "–$4", label: "per $100 bet", tone: "neg" },
    }),
    claim("overs-early", "the early price is better", "idea", "Not tested yet.", {
      project: "demo-overs",
      headline: { value: "–", label: "no data yet" },
    }),
    claim("home-dogs", "Home underdogs are underpriced", "idea", "Not tested yet.", {
      headline: { value: "–", label: "no data yet" },
    }),
  ],
  bets: [
    ...[1, 2, 3, 4, 5, 6, 7].flatMap((d) => [0, 1, 2, 6, 7, 8].map((i) => `demo:${addDays(date, -d)}:${i}`)),
    "demo:waiting:1",
    "demo:waiting:2",
  ].map((playId) => ({ research: "demo-overs", playId, odds: -110, at: `${date}T12:00:00Z` })),
});

// A made-up climb: level 1 done, a few days into level 2, one parlay still open.
const parlay = (daysAgo: number, stake: number, pays: number, result: "open" | "won" | "lost") =>
  addClimbBet(
    db,
    {
      date: addDays(date, -daysAgo),
      stake: stake * 100,
      pays: pays * 100,
      result,
      legs: ["Demo Skater under 0.5 points", "Demo Wing under 1.5 shots"],
      note: null,
    },
    date,
  );
if (!getClimb(db).entries.length) {
  parlay(9, 10, 46, "won");
  parlay(8, 10, 44, "lost");
  parlay(7, 10, 45, "won");
  parlay(6, 10, 48, "won");
  parlay(5, 10, 45, "won");
  parlay(4, 10, 47, "won");
  parlay(3, 10, 45, "won");
  moveClimb(db, { to: "up" }, addDays(date, -3));
  parlay(2, 15, 66, "lost");
  parlay(1, 15, 70, "won");
  parlay(0, 15, 68, "open");
}

console.log(`Seeded demo board for ${date} into ${cfg.databasePath}`);
