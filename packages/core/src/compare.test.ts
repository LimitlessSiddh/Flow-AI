import { describe, expect, it } from "vitest";
import { errorDrop, gameRange, logLoss } from "./compare.js";
import { shopPrice } from "./odds.js";

describe("Comparing two versions of a chance", () => {
  const plays = Array.from({ length: 200 }, (_, i) => ({ game: `g${i % 37}`, won: i % 10 < 7 }));

  it("says the honest version is better, with the whole range above zero", () => {
    const r = errorDrop(plays.map((p) => ({ ...p, current: 0.4, challenger: 0.7 })))!;
    expect(r.n).toBe(200);
    expect(r.low).toBeGreaterThan(0);
    expect(r.mean).toBeCloseTo(
      logLoss(plays.map((p) => ({ won: p.won, chance: 0.4 }))) -
        logLoss(plays.map((p) => ({ won: p.won, chance: 0.7 }))),
    );
  });

  it("gives the same range every run, and none without plays", () => {
    const rows = plays.map((p) => ({ game: p.game, value: p.won ? 1 : -1 }));
    expect(gameRange(rows)).toEqual(gameRange(rows));
    expect(gameRange([])).toBeNull();
  });

  it("treats plays in one game as one result, so the range is wider", () => {
    const value = (i: number) => (i < 100 ? 1 : -1);
    const spread = gameRange(plays.map((_, i) => ({ game: `g${i}`, value: value(i) })))!;
    const clumped = gameRange(plays.map((_, i) => ({ game: `g${Math.floor(i / 50)}`, value: value(i) })))!;
    expect(clumped.high - clumped.low).toBeGreaterThan(spread.high - spread.low);
  });
});

describe("shopPrice", () => {
  const q = (book: string, odds: number) => ({ book, bookTitle: book, odds });

  it("finds the best price and what the other books think", () => {
    const r = shopPrice(q("a", -120), [q("a", -120), q("b", 100), q("c", -150)]);
    expect(r.best.book).toBe("b");
    expect(r.books).toBe(3);
    expect(r.othersImplied).toBeCloseTo((0.5 + 0.6) / 2);
  });

  it("has nothing to compare with one book", () => {
    expect(shopPrice(q("a", -120), [q("a", -120)])).toMatchObject({ books: 1, othersImplied: null });
  });
});
