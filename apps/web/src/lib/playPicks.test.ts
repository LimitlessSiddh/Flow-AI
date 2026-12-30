import type { Board, BoardGame, League, PlaySummary } from "@flow/core";
import { describe, expect, it } from "vitest";
import { LEAGUE_STATS } from "../../../../packages/data/src/types";
import {
  activeFilters,
  changeFilters,
  DEFAULT_FILTERS,
  filterPlays,
  filtersToSave,
  NO_NARROWING,
  pickOptions,
  savedFiltersFor,
  type FilterState,
} from "./filters";
import { LEAGUES, PROP_TYPES } from "./playPicks";
import { ANY_RATING, moveEnd, ratingWords } from "./ratingRange";

const f = (p: Partial<FilterState> = {}): FilterState => ({ ...DEFAULT_FILTERS, ...p });
const game = (id: string, league: string) =>
  ({ id, league, startTime: "2026-12-27T19:00:00Z" }) as unknown as BoardGame;

/** every stat x position x side for each sport, plus a moneyline and a total per game */
const CODES: Record<League, (string | null)[]> = {
  NBA: ["G", "F", "C"],
  NFL: ["QB", "RB", "WR", "TE"],
  NHL: ["C", "L", "R", "D", null],
};
const plays: PlaySummary[] = [];
const add = (league: League, x: Partial<PlaySummary>) =>
  plays.push({
    id: `${league}|${x.kind}|${x.stat}|${x.position}|${x.side}`,
    gameId: league.toLowerCase(),
    league,
    signal: 70,
    rank: 70,
    watch: [],
    dismissed: false,
    saved: false,
    lineSource: "book",
    ...x,
  } as unknown as PlaySummary);
for (const lg of LEAGUES) {
  for (const stat of LEAGUE_STATS[lg])
    for (const position of CODES[lg])
      for (const side of ["Over", "Under"]) add(lg, { kind: "prop", stat, position, side });
  add(lg, { kind: "moneyline", side: "HOME" });
  add(lg, { kind: "total", side: "Under" });
}
const board = { games: LEAGUES.map((l) => game(l.toLowerCase(), l)), plays } as unknown as Board;
const ids = (x: Partial<FilterState>, only?: Set<string>) =>
  filterPlays(board, f(x), false, only)
    .map((p) => p.id)
    .sort();

describe("prop types offered", () => {
  it("are exactly the ones Flow scans, for every sport", () => {
    for (const lg of LEAGUES)
      expect(PROP_TYPES[lg].map((o) => o.key).sort()).toEqual([...LEAGUE_STATS[lg]].sort());
  });
});

describe("filtering by prop type and position", () => {
  it("Defense + Points + Under shows only under-points plays on defensemen", () => {
    const x = { league: "NHL", props: ["NHL:points"], positions: ["NHL:D"], side: "Under" as const };
    expect(ids(x)).toEqual(["NHL|prop|points|D|Under"]);
  });
  for (const lg of LEAGUES)
    it(`${lg}: every prop type and position shows its own plays and nothing else`, () => {
      const opts = pickOptions(board, f({ league: lg }), false);
      expect(opts.props.map((g) => g.league)).toEqual([lg]);
      for (const o of opts.props[0]!.options) {
        const r = ids({ league: lg, props: [o.id] });
        expect(r.length).toBe(CODES[lg].length * 2);
        expect(r.every((id) => id.startsWith(`${lg}|prop|${o.id.split(":")[1]}|`))).toBe(true);
      }
      const all = opts.positions[0]!.options.flatMap((o) => ids({ league: lg, positions: [o.id] }));
      // each player prop belongs to exactly one position, so together they make up every prop
      expect(all.sort()).toEqual(ids({ league: lg, market: "prop" }));
    });
  it("more than one pick adds plays", () => {
    const one = ids({ league: "NHL", props: ["NHL:points"] });
    const two = ids({ league: "NHL", props: ["NHL:points", "NHL:shots"] });
    expect(two.length).toBe(one.length * 2);
  });
  it("on All, each sport follows its own picks and the others drop out", () => {
    const r = ids({ props: ["NHL:points"], positions: ["NHL:D", "NBA:G"] });
    expect(r.filter((id) => id.startsWith("NHL"))).toEqual([
      "NHL|prop|points|D|Over",
      "NHL|prop|points|D|Under",
    ]);
    expect(r.filter((id) => id.startsWith("NBA")).every((id) => id.includes("|G|"))).toBe(true);
    expect(r.some((id) => id.startsWith("NBA"))).toBe(true);
    expect(r.some((id) => id.startsWith("NFL"))).toBe(false);
  });
  it("in a search, picks narrow only their own sport", () => {
    const only = new Set(["NBA|prop|points|G|Over", "NHL|prop|points|D|Over", "NHL|prop|points|C|Over"]);
    expect(ids({ league: "NHL", positions: ["NHL:D"] }, only)).toEqual([
      "NBA|prop|points|G|Over",
      "NHL|prop|points|D|Over",
    ]);
  });
});

describe("counts beside each option", () => {
  const cases: Partial<FilterState>[] = [
    {},
    { league: "NHL" },
    { league: "NHL", positions: ["NHL:D"], side: "Under" },
    { league: "NFL", props: ["NFL:recYds", "NFL:receptions"] },
    { props: ["NHL:points"], positions: ["NBA:G"] },
    { league: "NBA", market: "moneyline" },
  ];
  it("match the list you get by picking only that option", () => {
    for (const c of cases) {
      const cur = f(c);
      const o = pickOptions(board, cur, false);
      for (const dim of ["props", "positions"] as const)
        for (const g of o[dim])
          for (const x of g.options) {
            const next = changeFilters(cur, { [dim]: [x.id] });
            const got = filterPlays(board, next, false).filter((p) => p.league === g.league);
            expect(got.length, `${JSON.stringify(c)} ${x.id}`).toBe(x.n);
          }
    }
  });
  it("offer unknown only when a play has no known position", () => {
    const has = (league: string) =>
      pickOptions(board, f({ league }), false).positions[0]!.options.some(
        (o) => o.id === `${league}:unknown`,
      );
    expect([has("NHL"), has("NBA"), has("NFL")]).toEqual([true, false, false]);
  });
});

describe("changing filters", () => {
  const nhl = f({ league: "NHL", props: ["NHL:points"], positions: ["NHL:D"] });
  it("drops picks from the sport you left", () => {
    for (const league of ["NBA", "All"])
      expect(changeFilters(nhl, { league })).toMatchObject({ league, props: [], positions: [] });
    expect(changeFilters(nhl, { league: "NHL", game: "all" }).props).toEqual(["NHL:points"]);
  });
  it("keeps a sport's picks when you narrow from All to it", () => {
    const all = f({ props: ["NHL:points", "NBA:points"] });
    expect(changeFilters(all, { league: "NHL" }).props).toEqual(["NHL:points"]);
  });
  it("lets the newest choice win when two can't both be true", () => {
    expect(changeFilters(nhl, { market: "spread" })).toMatchObject({ props: [], positions: [] });
    expect(changeFilters(f({ market: "spread" }), { props: ["NHL:points"] }).market).toBe("all");
    expect(changeFilters(f({ side: "Under" }), { market: "moneyline" }).side).toBe("all");
    expect(changeFilters(f({ side: "Under" }), { market: "total" }).side).toBe("Under");
    expect(changeFilters(f({ market: "moneyline" }), { side: "Over" }).market).toBe("all");
  });
  it("clearing turns every filter off", () => {
    const messy = f({ ...nhl, side: "Under", minSig: 80, watch: false, onBook: true });
    expect(activeFilters(changeFilters(messy, NO_NARROWING))).toEqual([]);
  });
  it("names the picks", () => {
    expect(activeFilters({ ...nhl, side: "Under" })).toEqual(["Points", "Defense", "Unders only"]);
    expect(activeFilters(f({ props: ["NHL:points", "NBA:threes"] }))).toEqual(["NHL Points or NBA Threes"]);
  });
});

describe("saved picks", () => {
  it("come back the next day, minus anything unknown or from another sport", () => {
    const saved = filtersToSave(
      f({ league: "NHL", props: ["NHL:points", "NBA:points", "NHL:hits"], positions: ["NHL:D"] }),
      "2026-12-29",
    );
    expect(savedFiltersFor(saved, "2026-12-30")).toMatchObject({
      props: ["NHL:points"],
      positions: ["NHL:D"],
    });
  });
  it("filters saved before picks existed still load", () => {
    expect(savedFiltersFor({ sort: "time", sortV: 2 }, "2026-12-30")).toMatchObject({
      props: [],
      positions: [],
      side: "all",
    });
  });
});

describe("player rating", () => {
  // the same prop on players at each of these overalls (null = not rated), in every sport
  const rated = LEAGUES.flatMap((lg) =>
    [55, 79, 80, 84, 85, null].map(
      (overall) =>
        ({
          ...plays.find((p) => p.league === lg && p.kind === "prop")!,
          id: `${lg}|${overall}`,
          overall,
        }) as PlaySummary,
    ),
  );
  const teamBets = plays.filter((p) => p.kind !== "prop").map((p) => ({ ...p, overall: null }));
  const day = { ...board, plays: [...rated, ...teamBets] } as Board;
  const range = (min: number, max: number, unrated = false) => ({ min, max, unrated });
  const shown = (x: Partial<FilterState>) =>
    filterPlays(day, f(x), false)
      .map((p) => p.id.split("|")[1])
      .sort();

  it("shows exactly the range, both ends included, in every sport", () => {
    for (const league of LEAGUES) {
      expect(shown({ league, rating: range(80, 84) })).toEqual(["80", "84"]);
      expect(shown({ league, rating: range(84, 84) })).toEqual(["84"]);
      expect(shown({ league, rating: range(85, 99) })).toEqual(["85"]);
      expect(shown({ league, rating: range(60, 79) })).toEqual(["55", "79"]); // 60 includes anyone lower
      expect(shown({ league, rating: range(60, 79, true) })).toEqual(["55", "79", "null"]);
      expect(shown({ league, rating: range(60, 99) })).toEqual(["55", "79", "80", "84", "85"]);
    }
  });
  it("counts the plays at each overall whatever range is on, given the other filters", () => {
    const { ratings, props } = pickOptions(day, f({ league: "NHL", rating: range(80, 84) }), false);
    expect(ratings.unrated).toBe(1);
    expect([60, 79, 80, 84, 85].map((n) => ratings.at[n - 60])).toEqual([1, 1, 1, 1, 1]);
    expect(ratings.at.reduce((a, b) => a + b, 0)).toBe(5);
    expect(props[0]!.options.reduce((n, o) => n + o.n, 0)).toBe(2);
  });
  it("moves one end at a time, and the other gives way", () => {
    expect(moveEnd(range(80, 84), "min", 90)).toEqual(range(90, 90));
    expect(moveEnd(range(80, 84), "max", 75)).toEqual(range(75, 75));
    expect(moveEnd(range(80, 84), "max", 120)).toEqual(range(80, 99));
  });
  it("leaves unrated players out once there's a lower limit, and brings them back without one", () => {
    const up = moveEnd(ANY_RATING, "min", 80);
    expect(up).toEqual(range(80, 99));
    expect(moveEnd(up, "min", 60)).toEqual(ANY_RATING);
    expect(moveEnd({ ...up, unrated: true }, "min", 82).unrated).toBe(true); // your own choice sticks
  });
  it("says the range in short and in full", () => {
    expect(
      [ANY_RATING, range(80, 99), range(60, 79, true), range(80, 84), range(87, 87)].map(ratingWords),
    ).toEqual(["Any", "80+", "<80", "80–84", "87"]);
    expect(activeFilters(f({ rating: range(80, 84) }))).toEqual(["Rated 80 to 84"]);
    expect(activeFilters(f({ rating: range(60, 79, true) }))).toEqual(["Rated 79 or lower, or not rated"]);
    expect(activeFilters(f())).toEqual([]);
  });
  it("stays on when the sport changes, and never fights Market", () => {
    const rating = range(85, 99);
    expect(changeFilters(f({ league: "NHL", rating }), { league: "NBA" }).rating).toEqual(rating);
    expect(changeFilters(f({ market: "spread" }), { rating }).market).toBe("all");
    expect(changeFilters(f({ rating }), { market: "total" }).rating).toEqual(ANY_RATING);
    expect(changeFilters(f({ rating }), { market: "prop" }).rating).toEqual(rating);
  });
  it("keeps a saved range, drops a broken one, and clears with the rest", () => {
    const back = (rating: unknown) => savedFiltersFor({ rating: rating as never }, "2026-12-30").rating;
    expect(back(range(80, 84))).toEqual(range(80, 84));
    for (const bad of [
      undefined,
      null,
      "85",
      {},
      range(84, 80),
      range(10, 80),
      { min: "80", max: 84, unrated: true },
    ])
      expect(back(bad)).toEqual(ANY_RATING);
    expect({ ...f({ rating: range(80, 84) }), ...NO_NARROWING }.rating).toEqual(ANY_RATING);
  });
});
