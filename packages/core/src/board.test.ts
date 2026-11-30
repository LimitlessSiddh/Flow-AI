import { describe, expect, it } from "vitest";
import type { PlaySummary } from "./api.js";
import { boardCounts, recentRecord, scorecardCounts } from "./board.js";

const play = (p: Partial<PlaySummary>): PlaySummary =>
  ({ signal: 50, valueLabel: null, saved: false, result: null, ...p }) as PlaySummary;

describe("boardCounts", () => {
  it("counts hot, good price, starred and results", () => {
    const c = boardCounts([
      play({
        signal: 80,
        valueLabel: "Good price",
        saved: true,
        result: { won: true, push: false, value: 10 },
      }),
      play({ signal: 79, valueLabel: "Small edge", result: { won: false, push: false, value: 2 } }),
      play({ signal: null, result: { won: null, push: true, value: 3 } }),
      play({ signal: 92 }),
    ]);
    expect(c).toEqual({
      plays: 4,
      hot: 2,
      goodPrice: 1,
      starred: 1,
      hit: 1,
      missed: 1,
      pending: 1,
      hitRate: 0.5,
    });
  });

  it("has no hit rate before anything is graded", () => {
    expect(boardCounts([play({})]).hitRate).toBeNull();
    expect(boardCounts([]).plays).toBe(0);
  });
});

describe("recentRecord", () => {
  it("adds up the last 7 days, today included", () => {
    const day = (date: string, won: number, lost: number) => ({ date, stats: { won, lost } });
    const r = recentRecord(
      [day("2026-11-23", 5, 5), day("2026-11-24", 2, 1), day("2026-11-30", 1, 0)],
      "2026-11-30",
    );
    expect(r).toEqual({ won: 3, lost: 1 });
  });
});

describe("scorecardCounts", () => {
  it("counts graded, waiting, working groups and ready changes", () => {
    expect(
      scorecardCounts({
        overall: { decided: 53, pending: 12 },
        segments: [
          { score: { verdict: "working" } },
          { score: { verdict: "watch" } },
          { score: { verdict: "not_working" } },
        ],
        changes: [{ ready: true }, { ready: false }],
      }),
    ).toEqual({ graded: 53, waiting: 12, working: 1, notWorking: 1, changesReady: 1 });
  });
});
