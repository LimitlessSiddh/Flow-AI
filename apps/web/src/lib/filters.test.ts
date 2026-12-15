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
    expect(ids(filterPlays(board, f({ minSig: 80 }), false))).toEqual(["a", "d"]);
    expect(ids(filterPlays(board, f({ watch: false }), false))).not.toContain("d");
    expect(ids(filterPlays(board, f({ savedOnly: true }), false))).toEqual(["e"]);
    expect(ids(filterPlays(board, f({ goodPrice: true }), false))).toEqual(["c"]);
  });

  it("puts Watch plays last and breaks ties the same way every time", () => {
    const r = ids(filterPlays(board, f(), false));
    expect(r.at(-1)).toBe("d");
    expect(r).toEqual(["a", "c", "e", "d"]);
    const shuffled = { ...board, plays: [...board.plays].reverse() } as Board;
    expect(ids(filterPlays(shuffled, f(), false))).toEqual(r);
  });
});

describe("activeFilters", () => {
  it("is empty with the defaults", () => {
    expect(activeFilters(DEFAULT_FILTERS)).toEqual([]);
  });

  it("names every filter that hides plays", () => {
    expect(
      activeFilters(f({ market: "prop", lines: "book", minSig: 65, watch: false, savedOnly: true })),
    ).toEqual(["Player props", "Real prices", "Warm and Hot", "Watch off", "Starred only"]);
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
    expect(upgradeSavedFilters({ sort: "signal" }).sort).toBe("rank");
    expect(upgradeSavedFilters({ sort: "time" }).sort).toBe("time");
    expect(upgradeSavedFilters({ sort: "signal", sortV: 2 } as never).sort).toBe("signal");
  });
});
