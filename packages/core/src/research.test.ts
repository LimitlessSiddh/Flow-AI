import { describe, expect, it } from "vitest";
import { betterThanCoinFlip, paperProgress } from "./research.js";

describe("paperProgress", () => {
  const target = { stop: 260, full: 525 };

  it("counts wins and losses, and leaves pushes, voids and unpriced bets out of the money", () => {
    const p = paperProgress(
      [
        { outcome: "win", odds: 150 },
        { outcome: "loss", odds: -110 },
        { outcome: "win", odds: null },
        { outcome: "push", odds: -110 },
        { outcome: "void", odds: -110 },
        { outcome: null, odds: -110 },
      ],
      target,
    );
    expect(p).toEqual({ won: 2, lost: 1, done: 3, waiting: 1, per100: 25, ...target });
  });

  it("has no money figure until a priced bet is graded", () => {
    expect(paperProgress([], target)).toMatchObject({ done: 0, waiting: 0, per100: null });
    expect(paperProgress([{ outcome: "win", odds: null }], target).per100).toBeNull();
  });
});

describe("betterThanCoinFlip", () => {
  it("is zero for a coin flip, and grows as the error shrinks", () => {
    expect(betterThanCoinFlip(Math.LN2)).toBe(0);
    expect(betterThanCoinFlip(0.6499)).toBeCloseTo(6.24, 2);
    expect(betterThanCoinFlip(0.7)).toBeLessThan(0);
  });
});
