import type { Board, BoardGame, PlaySummary } from "@flow/core";
import { describe, expect, it } from "vitest";
import {
  activeFilters,
  DEFAULT_FILTERS,
  filterPlays,
  gamePlays,
  pickGame,
  railGames,
  upgradeSavedFilters,
  savedFiltersFor,
  filtersToSave,
  localDay,
  shownByGame,
  type FilterState,
} from "./filters";

const team = (code: string) => ({ code, name: code, logo: null }) as unknown as BoardGame["home"];
const game = (id: string, league: string, startTime: string): BoardGame => ({
  id,
  league,
  startTime,
  status: "scheduled",
  home: team(`${id}H`),
  away: team(`${id}A`),
  homeScore: null,
  awayScore: null,
  playCount: 0,
});
const play = (id: string, gameId: string, league: string, extra: Partial<PlaySummary> = {}) =>
  ({
    id,
    gameId,
    league,
    kind: "prop",
    lineSource: "book",
    signal: 70,
    value: 0.02,
    watch: [],
    saved: false,
    dismissed: false,
    ...extra,
  }) as unknown as PlaySummary;

const board = {
  games: [
    game("nhl1", "NHL", "2026-11-28T19:00:00Z"),
    game("nba2", "NBA", "2026-11-29T00:30:00Z"),
    game("nba1", "NBA", "2026-11-29T00:30:00Z"),
    game("nfl1", "NFL", "2026-11-28T18:00:00Z"),
  ],
  plays: [
    play("a", "nba1", "NBA", { signal: 82 }),
    play("b", "nba1", "NBA", { signal: 60, dismissed: true }),
    play("c", "nba2", "NBA", { kind: "spread", lineSource: "estimated", valueLabel: "Good price" }),
    play("d", "nhl1", "NHL", { watch: ["thin sample"], signal: 90 }),
    play("e", "nfl1", "NFL", { saved: true }),
  ],
} as unknown as Board;

const f = (p: Partial<FilterState> = {}): FilterState => ({ ...DEFAULT_FILTERS, ...p });
const ids = (r: PlaySummary[]) => r.map((p) => p.id);

describe("picking a game", () => {
  it("keeps the sport the person chose", () => {
    const nba = f({ league: "NBA" });
    const next = { ...nba, ...pickGame("nba1") };
    expect(next.league).toBe("NBA");
    expect(next.game).toBe("nba1");
    expect(ids(filterPlays(board, next, false))).toEqual(["a"]);
  });

  it("keeps the strip on the same games, so cards don't move", () => {
    const before = railGames(board, "NBA").map((g) => g.id);
    const after = railGames(board, { ...f({ league: "NBA" }), ...pickGame("nba1") }.league).map((g) => g.id);
    expect(after).toEqual(before);
  });
});

describe("game strip", () => {
  it("orders games by start time, then id, whatever order the server sends", () => {
    expect(railGames(board, "All").map((g) => g.id)).toEqual(["nfl1", "nhl1", "nba1", "nba2"]);
    const shuffled = { ...board, games: [...board.games].reverse() } as Board;
    expect(railGames(shuffled, "All").map((g) => g.id)).toEqual(["nfl1", "nhl1", "nba1", "nba2"]);
  });

  it("does not reorder the board's own games list", () => {
    railGames(board, "All");
    expect(board.games[0]!.id).toBe("nhl1");
  });

  it("counts plays the same way the list does", () => {
    const g = board.games.find((x) => x.id === "nba1")!;
    for (const past of [false, true]) {
      const listed = filterPlays(board, f({ game: "nba1" }), past).length;
      expect(gamePlays(board, g, past).length).toBe(listed);
    }
    expect(gamePlays(board, g, false).length).toBe(1);
    expect(gamePlays(board, g, true).length).toBe(2);
  });
});

describe("filterPlays", () => {
  it("applies market, lines, signal, watch and saved filters", () => {
    expect(ids(filterPlays(board, f({ market: "spread" }), false))).toEqual(["c"]);
    expect(ids(filterPlays(board, f({ lines: "estimated" }), false))).toEqual(["c"]);
    expect(ids(filterPlays(board, f({ minSig: 80 }), false)).sort()).toEqual(["a", "d"]);
    expect(ids(filterPlays(board, f({ watch: false }), false))).not.toContain("d");
    expect(ids(filterPlays(board, f({ savedOnly: true }), false))).toEqual(["e"]);
    expect(ids(filterPlays(board, f({ goodPrice: true }), false))).toEqual(["c"]);
  });

  it("breaks ties the same way every time", () => {
    const r = ids(filterPlays(board, f(), false));
    const shuffled = { ...board, plays: [...board.plays].reverse() } as Board;
    expect(ids(filterPlays(shuffled, f(), false))).toEqual(r);
  });
});

describe("every sort follows what you pick", () => {
  // Dec 18 2026: Arber Xhekaj Points Under (Signal 90, Watch) showed under every clean play down to 55
  const watch = ["No news source confirmed the context yet."];
  const day = {
    games: board.games,
    plays: [
      play("xhekaj", "nhl1", "NHL", { signal: 90, rank: 90, value: 4, watch }),
      play("mild", "nba1", "NBA", { signal: 56, rank: 56, value: -2 }),
      play("warm", "nba2", "NBA", { signal: 70, rank: 270, value: 0.5 }),
      play("unpriced", "nfl1", "NFL", { signal: 75, rank: 75, value: null }),
      play("tie", "nfl1", "NFL", { signal: 70, rank: 70, value: null }),
    ],
  } as unknown as Board;
  const start = new Map(day.games.map((g) => [g.id, g.startTime]));
  const order = (sort: FilterState["sort"]) => filterPlays(day, f({ sort }), false);
  const never = (sort: FilterState["sort"], worse: (a: PlaySummary, b: PlaySummary) => boolean) => {
    const r = order(sort);
    for (let i = 1; i < r.length; i++)
      expect(worse(r[i - 1]!, r[i]!), `${r[i - 1]!.id} before ${r[i]!.id}`).toBe(false);
  };

  it("Flow Signal: a higher signal never shows below a lower one, Watch or not", () => {
    never("signal", (a, b) => (a.signal ?? -1) < (b.signal ?? -1));
    expect(ids(order("signal"))[0]).toBe("xhekaj");
  });
  it("Bet value: highest value first, unpriced plays last", () => {
    never("value", (a, b) => (a.value ?? -Infinity) < (b.value ?? -Infinity));
    expect(ids(order("value")).slice(-2).sort()).toEqual(["tie", "unpriced"]);
  });
  it("Start time: earliest game first", () => {
    never("time", (a, b) => start.get(a.gameId)! > start.get(b.gameId)!);
  });
  it("Best first: highest rank first", () => {
    never("rank", (a, b) => a.rank < b.rank);
  });
  it("breaks a tie by Best first", () => {
    expect(ids(order("signal")).indexOf("warm")).toBeLessThan(ids(order("signal")).indexOf("tie"));
  });
});

describe("game card counts", () => {
  it("count what the filters leave, per game, only when a filter narrows", () => {
    expect(shownByGame(board, f(), false)).toBeUndefined();
    const m = shownByGame(board, f({ minSig: 80 }), false)!;
    expect([m.get("nba1"), m.get("nhl1"), m.get("nba2")]).toEqual([1, 1, undefined]);
  });
});

describe("searching", () => {
  it("skips the sport tab and Market, since search has its own bet tabs", () => {
    const only = new Set(["a", "c", "d"]);
    expect(ids(filterPlays(board, f({ league: "NFL", market: "spread" }), false, only)).sort()).toEqual([
      "a",
      "c",
      "d",
    ]);
  });
});

describe("activeFilters", () => {
  it("is empty with the defaults", () => {
    expect(activeFilters(DEFAULT_FILTERS)).toEqual([]);
  });

  it("names every filter that hides plays", () => {
    expect(
      activeFilters(f({ market: "prop", lines: "book", minSig: 65, watch: false, savedOnly: true })),
    ).toEqual(["Player props", "Real prices", "Warm and Hot", "Watch hidden", "Starred only"]);
    expect(activeFilters(f({ minSig: 80 }))).toEqual(["Hot only"]);
    expect(activeFilters(f({ goodPrice: true }))).toEqual(["Good price only"]);
  });
});

describe("best first", () => {
  const ranked = {
    games: board.games,
    plays: [
      play("hot", "nba1", "NBA", { signal: 90, rank: 290 }),
      play("warm", "nba1", "NBA", { signal: 72, rank: 472 }),
      play("mild", "nba2", "NBA", { signal: 58, rank: 158 }),
    ],
  } as unknown as Board;
  it("is the default order, and only reorders", () => {
    expect(DEFAULT_FILTERS.sort).toBe("rank");
    expect(ids(filterPlays(ranked, f(), false))).toEqual(["warm", "hot", "mild"]);
    expect(ids(filterPlays(ranked, f({ sort: "signal" }), false))).toEqual(["hot", "warm", "mild"]);
  });
  it("moves an old saved Flow Signal sort over once, then keeps what you pick", () => {
    const day = "2026-12-18";
    expect(upgradeSavedFilters({ sort: "signal" }, day).sort).toBe("rank");
    expect(upgradeSavedFilters({ sort: "time" }, day).sort).toBe("time");
    expect(upgradeSavedFilters({ sort: "signal", sortV: 2 }, day).sort).toBe("signal");
  });
});

describe("saved filters on a new day", () => {
  const saved = filtersToSave(
    f({ savedOnly: true, goodPrice: true, sort: "time", league: "NHL", game: "x" }),
    "2026-12-17",
  );
  it("keep everything the same day, except the picked game", () => {
    const back = savedFiltersFor(saved, "2026-12-17");
    expect(back).toMatchObject({
      savedOnly: true,
      goodPrice: true,
      sort: "time",
      league: "NHL",
      game: "all",
    });
  });
  it("start Starred only and Good price off the next day, and keep how you read the board", () => {
    const back = savedFiltersFor(saved, "2026-12-18");
    expect(back).toMatchObject({ savedOnly: false, goodPrice: false, sort: "time", league: "NHL" });
  });
  it("reads the person's own calendar day", () => {
    expect(localDay(new Date(2026, 11, 18, 23, 30))).toBe("2026-12-18");
  });
});
