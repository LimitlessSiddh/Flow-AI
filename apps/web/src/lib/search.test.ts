import type { Board, BoardGame, PlaySummary } from "@flow/core";
import { describe, expect, it } from "vitest";
import { buildIndex, EMPTY_SEARCH, matchEntities, nearest, norm, parseQuery, runSearch } from "./search";
import { filterPlays, DEFAULT_FILTERS } from "./filters";

const t = (code: string, name: string) => ({ code, name });
const game = (id: string, league: string, away: [string, string], home: [string, string]): BoardGame =>
  ({
    id,
    league,
    startTime: "2026-12-03T03:30:00Z",
    status: "scheduled",
    away: t(...away),
    home: t(...home),
    homeScore: null,
    awayScore: null,
    playCount: 0,
  }) as BoardGame;
const play = (id: string, gameId: string, kind: string, subject: string, team: string | null, extra = {}) =>
  ({
    id,
    gameId,
    league: gameId.startsWith("nhl") ? "NHL" : "NBA",
    kind,
    subject,
    team,
    stat: null,
    side: "Over",
    lineSource: "book",
    signal: 70,
    watch: [],
    saved: false,
    dismissed: false,
    ...extra,
  }) as unknown as PlaySummary;

const board = {
  games: [
    game("nba1", "NBA", ["DEN", "Denver Nuggets"], ["LAL", "Los Angeles Lakers"]),
    game("nba2", "NBA", ["ORL", "Orlando Magic"], ["NY", "New York Knicks"]),
    game("nhl1", "NHL", ["DET", "Detroit Red Wings"], ["TOR", "Toronto Maple Leafs"]),
  ],
  plays: [
    play("luka-pts", "nba1", "prop", "Luka Dončić", "LAL", { stat: "points" }),
    play("luka-reb", "nba1", "prop", "Luka Dončić", "LAL", { stat: "rebounds" }),
    play("luka-3s-under", "nba1", "prop", "Luka Dončić", "LAL", { stat: "threes", side: "Under" }),
    play("jokic-reb", "nba1", "prop", "Nikola Jokić", "DEN", { stat: "rebounds" }),
    play("lal-ml", "nba1", "moneyline", "Los Angeles Lakers", "LAL", { side: "Los Angeles Lakers" }),
    play("den-spread", "nba1", "spread", "Denver Nuggets", "DEN", { side: "Denver Nuggets" }),
    play("nba1-total", "nba1", "total", "DEN @ LAL", null),
    play("kat-reb", "nba2", "prop", "Karl-Anthony Towns", "NY", { stat: "rebounds" }),
    play("matthews", "nhl1", "prop", "Auston Matthews", "TOR", { stat: "shots" }),
    play("tor-ml", "nhl1", "moneyline", "Toronto Maple Leafs", "TOR"),
  ],
} as unknown as Board;
const index = buildIndex(board);
const ids = (text: string, pick: string | null = null) =>
  [...runSearch(board, index, { text, pick }).ids].sort();
const first = (text: string) => matchEntities(index, text)[0]?.name;

describe("names", () => {
  it("ignores accents, case and punctuation", () => {
    expect(norm("Luka Dončić")).toBe("luka doncic");
    expect(norm("Karl-Anthony Towns")).toBe("karl anthony towns");
  });

  it("finds players by full name, first name, last name, nickname and with typos", () => {
    for (const q of ["luka doncic", "Luka", "doncic", "DONČIĆ", "lukka", "donic"])
      expect(first(q)).toBe("Luka Dončić");
    expect(first("joker")).toBe("Nikola Jokić");
    expect(first("jokcic")).toBe("Nikola Jokić");
    expect(first("kat")).toBe("Karl-Anthony Towns");
  });

  it("finds teams by nickname, city, code and common names", () => {
    for (const q of ["lakers", "Los Angeles", "LAL", "la lakers"])
      expect(first(q)).toBe("Los Angeles Lakers");
    for (const q of ["leafs", "maple leafs", "toronto", "tor"]) expect(first(q)).toBe("Toronto Maple Leafs");
    expect(first("wings")).toBe("Detroit Red Wings");
  });

  it("needs two letters and doesn't guess wildly", () => {
    expect(matchEntities(index, "l")).toEqual([]);
    expect(matchEntities(index, "zzzz")).toEqual([]);
  });

  it("suggests the closest name when nothing matches", () => {
    expect(nearest(index, "doncik")?.name).toBe("Luka Dončić");
    expect(nearest(index, "qwertyuiop")).toBeUndefined();
  });
});

describe("what a search shows", () => {
  it("a player: only their props", () => {
    expect(ids("luka")).toEqual(["luka-3s-under", "luka-pts", "luka-reb"]);
  });

  it("a team: its players' props and every game line in its games, both sides", () => {
    expect(ids("lakers")).toEqual([
      "den-spread",
      "lal-ml",
      "luka-3s-under",
      "luka-pts",
      "luka-reb",
      "nba1-total",
    ]);
  });

  it("bet words narrow it", () => {
    expect(ids("lakers spread")).toEqual(["den-spread"]);
    expect(ids("lakers ml")).toEqual(["lal-ml"]);
    expect(ids("lakers o/u")).toEqual(["nba1-total"]);
    expect(ids("luka points")).toEqual(["luka-pts"]);
    expect(ids("luka under")).toEqual(["luka-3s-under"]);
    expect(ids("rebounds")).toEqual(["jokic-reb", "kat-reb", "luka-reb"]);
  });

  it("a picked suggestion wins over the typed text", () => {
    expect(ids("re", "p:Luka Dončić")).toEqual(["luka-3s-under", "luka-pts", "luka-reb"]);
    expect(ids("rebounds", "p:Luka Dončić")).toEqual(["luka-reb"]);
  });

  it("splits a query into who and bet words", () => {
    const q = parseQuery("Lakers over under");
    expect(q.text).toBe("lakers");
    expect(q.markets.map((m) => m.key)).toEqual(["total"]);
  });

  it("is off when empty", () => {
    expect(runSearch(board, index, EMPTY_SEARCH).active).toBe(false);
  });

  it("looks across every sport and every market (the bet tabs narrow it), while the other filters still apply", () => {
    const only = runSearch(board, index, { text: "leafs", pick: null }).ids;
    const f = { ...DEFAULT_FILTERS, league: "NBA" };
    expect(
      filterPlays(board, f, false, only)
        .map((p) => p.id)
        .sort(),
    ).toEqual(["matthews", "tor-ml"]);
    expect(
      filterPlays(board, { ...f, market: "prop" }, false, only)
        .map((p) => p.id)
        .sort(),
    ).toEqual(["matthews", "tor-ml"]);
    expect(filterPlays(board, { ...f, savedOnly: true }, false, only)).toEqual([]);
  });

  it("never changes a play, only which ones show", () => {
    const before = JSON.stringify(board.plays);
    runSearch(board, index, { text: "lakers spread", pick: null });
    expect(JSON.stringify(board.plays)).toBe(before);
  });
});
