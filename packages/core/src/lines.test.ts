import { describe, expect, it } from "vitest";
import {
  daysUntilReset,
  estimateLine,
  GAME_LINE_CREDITS,
  heldCredits,
  LINE_RULES,
  propCreditBudget,
} from "./lines.js";

describe("estimateLine", () => {
  it("picks the half point where the season splits closest to 50/50", () => {
    const vals = [20, 22, 24, 26, 28, 30, 25, 27, 29, 31, 26, 28];
    // 26.5: 6 of 12 games over
    expect(estimateLine(vals, LINE_RULES.NBA.points!)).toBe(26.5);
  });

  it("gives a 2-point-a-game skater 1.5, not 0.5", () => {
    const vals = [2, 3, 1, 2, 4, 0, 2, 1, 1, 2, 3, 2, 1, 2, 3, 1, 1, 4, 2, 1];
    // over 1.5 in 11 of 20, over 0.5 in 19 of 20
    expect(estimateLine(vals, LINE_RULES.NHL.points!)).toBe(1.5);
  });

  it("keeps a stat too lumpy to split near 50/50 at the closest line", () => {
    // about 1 shot a game: over 0.5 in 75% of games, over 1.5 in 25%. Nearest the player's average wins.
    const vals = [1, 0, 2, 1, 1, 0, 2, 1, 1, 3, 0, 1, 2, 1, 0, 1];
    expect(estimateLine(vals, { min: 0.5 })).toBe(1.5);
  });

  it("skips small roles and thin samples", () => {
    expect(estimateLine([4, 5, 6, 5, 4, 6, 5, 5], LINE_RULES.NBA.points!)).toBeNull();
    expect(estimateLine([30, 31, 29], LINE_RULES.NBA.points!)).toBeNull();
  });

  it("uses 0.5 for yes/no props", () => {
    expect(estimateLine([0, 1, 0, 0, 1, 0, 0, 1], LINE_RULES.NHL.goals!)).toBe(0.5);
  });

  it("keeps the lowest line for a player who clears it too often to split 50/50", () => {
    // Derrick White's threes, Oct 20 to Dec 9 2026: 2+ in each of the last 9 games.
    const white = [3, 2, 1, 1, 1, 2, 1, 1, 4, 1, 1, 3, 4, 1, 0, 2, 2, 2, 2, 2, 4, 2, 2];
    expect(estimateLine(white, LINE_RULES.NBA.threes!)).toBe(1.5);
    // Rarely clearing the lowest line is still skipped.
    expect(estimateLine([0, 1, 0, 1, 0, 2, 1, 0, 1, 0], LINE_RULES.NBA.threes!)).toBeNull();
  });
});

describe("propCreditBudget", () => {
  it("holds back game lines for every morning left, then spreads the rest", () => {
    // 210 left on Dec 22 with 10 days to go: 20 reserve + 9 mornings x 9 credits are held
    expect(heldCredits({ daysLeft: 10, leagues: 3, reserve: 20 })).toBe(101);
    expect(propCreditBudget({ remaining: 201, daysLeft: 10, leagues: 3, reserve: 20 })).toBe(10);
    expect(propCreditBudget({ remaining: 100, daysLeft: 10, leagues: 3, reserve: 20 })).toBe(0);
    expect(propCreditBudget({ remaining: 60, daysLeft: 1, leagues: 3, reserve: 20 })).toBe(40);
  });

  it("lasts a full month of daily scans on the free plan", () => {
    let left = 500;
    for (let daysLeft = 31; daysLeft > 0; daysLeft--) {
      expect(left).toBeGreaterThanOrEqual(3 * GAME_LINE_CREDITS);
      left -= 3 * GAME_LINE_CREDITS;
      left -= propCreditBudget({ remaining: left, daysLeft, leagues: 3, reserve: 20 });
    }
    expect(left).toBeGreaterThanOrEqual(20);
  });

  it("counts days to the reset, including today", () => {
    expect(daysUntilReset("2026-11-27")).toBe(4);
    expect(daysUntilReset("2026-12-01")).toBe(31);
    expect(daysUntilReset("2026-11-10", 15)).toBe(5);
  });
});

describe("lineVerdict", () => {
  it("names the reason when there's no line", async () => {
    const { lineVerdict } = await import("./lines.js");
    expect(lineVerdict([1, 2], LINE_RULES.NBA.threes!).reason).toBe("few-games");
    expect(lineVerdict([0, 0, 1, 0, 0, 1, 0, 0, 0, 1], LINE_RULES.NBA.threes!).reason).toBe("below-min");
    expect(
      lineVerdict([8, 8, 8, 2, 8, 8, 8, 2, 8, 8, 8, 2, 8, 8, 8, 2], LINE_RULES.NBA.rebounds!).reason,
    ).toBe("closest");
    expect(
      lineVerdict(
        [3, 2, 1, 1, 1, 2, 1, 1, 4, 1, 1, 3, 4, 1, 0, 2, 2, 2, 2, 2, 4, 2, 2],
        LINE_RULES.NBA.threes!,
      ),
    ).toEqual({ line: 1.5, reason: "floor" });
  });
});
