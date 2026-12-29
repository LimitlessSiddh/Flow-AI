import { describe, expect, it } from "vitest";
import {
  CLIMB_LEVELS,
  CLIMB_PROOF,
  climbFrom,
  levelStart,
  type ClimbEntry,
  type ClimbResult,
  payoutMultiple,
} from "./climb.js";

let id = 0;
const day = "2026-12-27";
const bet = (stake: number, pays: number, result: ClimbResult, date = day): ClimbEntry => ({
  id: ++id,
  type: "bet",
  date,
  stake: stake * 100,
  pays: Math.round(pays * 100),
  result,
  legs: ["Demo Skater under 0.5 points"],
  note: null,
});
const adjust = (dollars: number): ClimbEntry => ({
  id: ++id,
  type: "adjust",
  date: day,
  amount: dollars * 100,
});
const cash = (level: number): ClimbEntry => ({
  id: ++id,
  type: "cash",
  date: day,
  level,
  amount: CLIMB_LEVELS[level - 1]!.cashOut,
});
/** Straight to the start of a level, by cashing out each one below it. */
const upTo = (level: number) => {
  const steps = CLIMB_LEVELS.slice(0, level - 1).map((_, i) => cash(i + 1));
  const out = CLIMB_LEVELS.slice(0, level - 1).reduce((a, l) => a + l.cashOut, 0);
  return [adjust((levelStart(level) + out) / 100 - 10), ...steps];
};

describe("the climb's levels", () => {
  it("adds up to $1M: the last balance plus every cash-out", () => {
    const out = CLIMB_LEVELS.reduce((a, l) => a + l.cashOut, 0);
    expect(CLIMB_LEVELS.at(-1)!.reach + out).toBeGreaterThanOrEqual(1_000_000_00 - 1_00);
  });

  it("always starts a level with room for at least five bets above the drop line", () => {
    for (let n = 2; n <= CLIMB_LEVELS.length; n++)
      expect(levelStart(n) / 2 / CLIMB_LEVELS[n - 1]!.bet).toBeGreaterThanOrEqual(5);
  });
});

describe("climbFrom", () => {
  it("starts at the bottom with $10", () => {
    expect(climbFrom([])).toMatchObject({
      level: 1,
      state: "keep",
      balance: 10_00,
      progress: 0.05 / 13,
      dropAt: null,
      points: [],
    });
  });

  it("counts a win once, keeps the cents, and says how many hits are left", () => {
    const c = climbFrom([bet(10, 62.5, "won")]);
    expect(c).toMatchObject({ balance: 62_50, profit: 52_50, settled: 1, hits: 1, hitsAway: 4 });
    expect(c.points).toEqual([{ date: day, value: 62_50, result: "won" }]);
  });

  it("shows an open bet as riding without touching the balance", () => {
    const c = climbFrom([bet(10, 45, "open")]);
    expect(c).toMatchObject({ balance: 10_00, riding: 10_00, settled: 0, state: "keep" });
  });

  it("stops when the first $10 is gone", () => {
    expect(climbFrom([bet(10, 45, "lost")])).toMatchObject({ balance: 0, state: "stop" });
  });

  it("reads the log by day, whatever order it was typed in", () => {
    const late = bet(10, 45, "won", "2026-12-29");
    const early = bet(10, 45, "won", "2026-12-28");
    expect(climbFrom([late, early]).entries.map((e) => e.date)).toEqual(["2026-12-29", "2026-12-28"]);
  });

  it("moves up only after the cash-out, and keeps that money in the profit", () => {
    const won = bet(10, 200, "won");
    expect(climbFrom([won])).toMatchObject({ level: 1, state: "up", levelProgress: 1 });
    expect(climbFrom([won, cash(1)])).toMatchObject({
      level: 2,
      state: "keep",
      balance: 150_00,
      cashedOut: 50_00,
      profit: 190_00,
      levelProgress: 0,
      dropAt: 75_00,
    });
  });

  it("asks for a smaller bet after losing half a level, then goes back a level", () => {
    const log = [...upTo(3), bet(100, 0, "lost")];
    expect(climbFrom(log)).toMatchObject({ level: 3, balance: 100_00, dropAt: 100_00, state: "down" });
    const back = climbFrom([...log, { id: ++id, type: "drop", date: day, level: 3 }]);
    expect(back).toMatchObject({ level: 2, state: "keep", levelProgress: 0 });
  });

  it(`holds level ${CLIMB_PROOF.level} until enough parlays have hit`, () => {
    const top = [...upTo(4), adjust(950)];
    const run = (won: number, lost: number) => [
      ...top,
      ...Array.from({ length: won }, () => bet(30, 30, "won")),
      ...Array.from({ length: lost }, () => bet(0, 0, "lost")),
    ];
    expect(climbFrom(run(27, 72)).state).toBe("locked");
    expect(climbFrom(run(26, 74)).state).toBe("locked");
    expect(climbFrom(run(27, 73)).state).toBe("up");
  });

  it("still counts a bet that settles after the balance was corrected", () => {
    const log = [bet(10, 45, "open"), adjust(5)];
    expect(climbFrom(log).balance).toBe(15_00);
    const settled = climbFrom([{ ...log[0], result: "won" } as ClimbEntry, log[1]!]);
    expect(settled.balance).toBe(50_00);
  });

  it("ends at the summit", () => {
    const c = climbFrom([...upTo(13), adjust(872_025 - 256_000)]);
    expect(c).toMatchObject({ level: 13, state: "summit", progress: 1 });
  });
});

it("shows what a parlay pays per dollar bet", () => {
  expect(payoutMultiple(10_00, 62_50)).toBe(6.25);
  expect(payoutMultiple(15_00, 100_00)).toBe(6.67);
  expect(payoutMultiple(0, 50_00)).toBeNull();
});
