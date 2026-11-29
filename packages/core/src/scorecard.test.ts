import { describe, expect, it } from "vitest";
import type { Outcome } from "./record.js";
import {
  calibrationWithRanges,
  closeByWeek,
  MIN_FOR_VERDICT,
  modelChanges,
  roiRange,
  scoreSegment,
  trustStage,
  verdictFor,
  weekOf,
  wilson,
  type ScoreRow,
} from "./scorecard.js";

/** n plays at one price, `wins` of them winning, optional closing price. */
function rows(
  n: number,
  wins: number,
  odds: number | null = -110,
  closeOdds: number | null = null,
  date = "2026-11-28",
): ScoreRow[] {
  return Array.from({ length: n }, (_, i) => ({
    date,
    market: `Play ${i}`,
    outcome: (i < wins ? "win" : "loss") as Outcome,
    odds,
    chance: 0.55,
    closeOdds,
  }));
}

describe("trustStage", () => {
  it("steps up at 100, 400 and 1000 decided plays", () => {
    expect(trustStage(0)).toBe("too_early");
    expect(trustStage(99)).toBe("too_early");
    expect(trustStage(100)).toBe("early");
    expect(trustStage(400)).toBe("building");
    expect(trustStage(1000)).toBe("solid");
  });
});

describe("roiRange", () => {
  it("is centred on the ROI and narrows as plays add up", () => {
    const small = roiRange([...Array(6).fill(0.9091), ...Array(4).fill(-1)])!;
    const big = roiRange([...Array(600).fill(0.9091), ...Array(400).fill(-1)])!;
    expect(small.roi).toBeCloseTo(0.1455, 3);
    expect(big.roi).toBeCloseTo(small.roi, 3);
    expect(small.low).toBeLessThan(0);
    expect(big.low).toBeGreaterThan(0);
    expect(big.high - big.low).toBeLessThan((small.high - small.low) / 5);
  });

  it("needs two plays", () => {
    expect(roiRange([])).toBeNull();
    expect(roiRange([1])).toBeNull();
  });
});

describe("wilson", () => {
  it("stays inside 0 and 1 and contains the hit rate", () => {
    const r = wilson(9, 10)!;
    expect(r.low).toBeGreaterThan(0.6);
    expect(r.high).toBeLessThan(1);
    expect(wilson(0, 5)!.low).toBe(0);
    expect(wilson(0, 0)).toBeNull();
  });
});

describe("verdictFor", () => {
  const range = (roi: number, low: number, high: number) => ({ n: 200, roi, low, high });
  const base = { priced: 200, decided: 200, closeBeat: 0, closeN: 0 };

  it("needs 100 priced plays", () => {
    expect(
      verdictFor({ ...base, priced: MIN_FOR_VERDICT - 1, decided: 99, range: range(0.3, 0.1, 0.5) }),
    ).toBe("too_few");
  });

  it("says needs prices when most graded plays had estimated lines", () => {
    expect(verdictFor({ ...base, priced: 10, decided: 300, range: range(0.1, -0.3, 0.5) })).toBe(
      "needs_prices",
    );
  });

  it("calls a group working only when the whole range is above zero and the close agrees", () => {
    expect(verdictFor({ ...base, range: range(0.08, 0.01, 0.15) })).toBe("working");
    expect(verdictFor({ ...base, range: range(0.08, 0.01, 0.15), closeBeat: 40, closeN: 100 })).toBe("watch");
    expect(verdictFor({ ...base, range: range(0.08, -0.01, 0.17) })).toBe("watch");
  });

  it("calls a group not working when the range is below zero or the close keeps disagreeing", () => {
    expect(verdictFor({ ...base, range: range(-0.08, -0.15, -0.01) })).toBe("not_working");
    expect(verdictFor({ ...base, range: range(-0.04, -0.12, 0.04), closeBeat: 40, closeN: 100 })).toBe(
      "not_working",
    );
    // too few closes to lean on: just watch
    expect(verdictFor({ ...base, range: range(-0.04, -0.12, 0.04), closeBeat: 5, closeN: 12 })).toBe("watch");
  });
});

describe("scoreSegment", () => {
  it("adds up a group and its closing prices", () => {
    // 120 plays at -110, 70 wins, all closing at -120 (price beat the close)
    const s = scoreSegment(rows(120, 70, -110, -120));
    expect(s).toMatchObject({ plays: 120, decided: 120, won: 70, lost: 50, priced: 120 });
    expect(s.hitRate).toBeCloseTo(0.5833, 3);
    expect(s.said).toBe(0.55);
    expect(s.close).toMatchObject({ n: 120, beat: 120, beatRate: 1 });
    expect(s.range!.roi).toBeCloseTo((70 * (100 / 110) - 50) / 120, 3);
    expect(s.recent).toHaveLength(5);
  });

  it("leaves unpriced plays out of ROI but counts their hits", () => {
    const s = scoreSegment([...rows(150, 80, null), ...rows(4, 2)]);
    expect(s.decided).toBe(154);
    expect(s.priced).toBe(4);
    expect(s.verdict).toBe("needs_prices");
  });

  it("tracks ROI over time, oldest first", () => {
    const s = scoreSegment([...rows(2, 2, 100, null, "2026-11-28"), ...rows(2, 0, 100, null, "2026-11-27")]);
    expect(s.trend).toEqual([
      { date: "2026-11-27", roi: -1 },
      { date: "2026-11-28", roi: 0 },
    ]);
    expect(s.recent[0]!.date).toBe("2026-11-28");
  });

  it("ignores pushes and pending plays in the record", () => {
    const s = scoreSegment([
      { date: "2026-11-28", market: "a", outcome: "push", odds: -110, chance: 0.5, closeOdds: null },
      { date: "2026-11-28", market: "b", outcome: null, odds: -110, chance: 0.5, closeOdds: null },
    ]);
    expect(s).toMatchObject({ decided: 0, push: 1, pending: 1, priced: 0, range: null, verdict: "too_few" });
  });
});

describe("calibrationWithRanges", () => {
  it("adds a range to each bucket and the average miss", () => {
    const data = [
      ...Array.from({ length: 100 }, (_, i) => ({
        chance: 0.65,
        outcome: (i < 55 ? "win" : "loss") as Outcome,
      })),
      ...Array.from({ length: 100 }, (_, i) => ({
        chance: 0.45,
        outcome: (i < 45 ? "win" : "loss") as Outcome,
      })),
    ];
    const c = calibrationWithRanges(data);
    const hi = c.buckets.find((b) => b.from === 0.6)!;
    expect(hi.actual).toBe(0.55);
    expect(hi.low).toBeLessThan(0.55);
    expect(hi.high).toBeLessThan(0.65);
    // misses: 10 points on half the plays, 0 on the other half
    expect(c.accuracy).toBeCloseTo(5, 5);
  });
});

describe("closeByWeek", () => {
  it("groups by Monday-start weeks", () => {
    expect(weekOf("2026-11-29")).toBe("2026-11-23"); // Sunday
    expect(weekOf("2026-11-30")).toBe("2026-11-30"); // Monday
    const w = closeByWeek([
      { date: "2026-11-28", odds: -110, closeOdds: -120 },
      { date: "2026-11-29", odds: -110, closeOdds: -100 },
      { date: "2026-11-30", odds: -110, closeOdds: -130 },
      { date: "2026-11-30", odds: null, closeOdds: -130 },
    ]);
    expect(w).toEqual([
      { week: "2026-11-23", n: 2, beat: 1, beatRate: 0.5 },
      { week: "2026-11-30", n: 1, beat: 1, beatRate: 1 },
    ]);
  });
});

describe("modelChanges", () => {
  const tuning = { n: 0, current: 0.35, best: null, lossCurrent: null, lossBest: null };

  it("suggests lowering chances where Flow is clearly too sure", () => {
    const c = modelChanges({
      buckets: [
        { from: 0.6, to: 0.7, n: 300, predicted: 0.65, actual: 0.58, low: 0.53, high: 0.63 },
        { from: 0.5, to: 0.6, n: 300, predicted: 0.55, actual: 0.54, low: 0.5, high: 0.59 },
        { from: 0.7, to: 1, n: 20, predicted: 0.75, actual: 0.4, low: 0.2, high: 0.6 },
      ],
      tuning,
      segments: [],
    });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "calibration", target: "too_sure", facts: { from: 0.6, to: 0.7 } });
  });

  it("suggests a new form weight only when the fit has one", () => {
    expect(modelChanges({ buckets: [], tuning, segments: [] })).toEqual([]);
    const c = modelChanges({ buckets: [], tuning: { ...tuning, n: 400, best: 0.25 }, segments: [] });
    expect(c[0]).toMatchObject({ kind: "form_weight", facts: { current: 0.35, best: 0.25 } });
    expect(modelChanges({ buckets: [], tuning: { ...tuning, n: 400, best: 0.35 }, segments: [] })).toEqual(
      [],
    );
  });

  it("suggests hiding groups that are not working, as a trial under 150", () => {
    const losing = scoreSegment(rows(120, 40));
    expect(losing.verdict).toBe("not_working");
    const c = modelChanges({
      buckets: [],
      tuning,
      segments: [{ id: "stat:NBA:rebounds", label: "Rebounds", score: losing }],
    });
    expect(c[0]).toMatchObject({ kind: "hide_group", target: "stat:NBA:rebounds", ready: false, needed: 30 });
  });
});
