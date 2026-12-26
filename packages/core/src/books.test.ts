import { describe, expect, it } from "vitest";
import type { BoardBook, PlaySummary } from "./api.js";
import { boardRank } from "./rank.js";
import { bookState, matchOffer, playAtBook } from "./books.js";

const betway: BoardBook = { key: "betway", title: "Betway", checkedAt: "2026-12-26T22:13:00Z" };
const play = (x: Partial<PlaySummary>) =>
  ({
    model: 0.7,
    line: 0.5,
    price: null,
    value: null,
    lineSource: "estimated",
    rank: 9,
    signal: 88,
    kind: "prop",
    side: "Under",
    watch: [],
    ...x,
  }) as PlaySummary;

describe("matchOffer", () => {
  it("finds the same line", () => {
    expect(
      matchOffer(1.5, [
        { line: 0.5, odds: 120 },
        { line: 1.5, odds: -145 },
      ]),
    ).toEqual({ state: "on", line: 1.5, odds: -145 });
  });
  it("reports the closest other line instead of calling the play available", () => {
    expect(
      matchOffer(3.5, [
        { line: 1.5, odds: 120 },
        { line: 2.5, odds: -160 },
      ]),
    ).toEqual({ state: "line", line: 2.5, odds: -160 });
  });
  it("says not listed when the book has nothing", () => {
    expect(matchOffer(0.5, [])).toEqual({ state: "off" });
  });
});

describe("playAtBook", () => {
  it("uses the book's price for value, order and warnings, and leaves the signal alone", () => {
    const p = playAtBook(play({ books: { betway: { state: "on", line: 0.5, odds: -190 } } }), betway);
    expect(p.price).toMatchObject({ odds: -190, bookTitle: "Betway" });
    expect(p.lineSource).toBe("book");
    expect(p.value).not.toBeNull();
    expect(p.signal).toBe(88);
    expect(p.rank).toBe(
      boardRank({ signal: 88, odds: -190, lineSource: "book", kind: "prop", side: "Under" }),
    );
    expect(p.watch[0]).toMatch(/^Hot and priced in/);
  });
  it("keeps the backup price when the book has another line", () => {
    const p = playAtBook(play({ books: { betway: { state: "line", line: 1.5, odds: -145 } } }), betway);
    expect(p.price).toBeNull();
    expect(bookState(p.at)).toBe("line");
  });
  it("keeps a price you typed", () => {
    const mine = { book: "betway", origin: "manual", odds: -170 } as PlaySummary["price"];
    const p = playAtBook(
      play({ price: mine, books: { betway: { state: "on", line: 0.5, odds: -190 } } }),
      betway,
    );
    expect(p.price).toBe(mine);
  });
  it("never reads a missing check as not listed", () => {
    expect(bookState(playAtBook(play({ books: {} }), betway).at)).toBe("unchecked");
  });
});
