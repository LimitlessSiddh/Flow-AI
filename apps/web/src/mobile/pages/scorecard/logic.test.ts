import type { CalibrationRange, ScorecardSegment } from "@flow/core";
import { describe, expect, it } from "vitest";
import { biggestIndex, calDots, closeTotal, groupSegments, nearestIndex, versionLabel } from "./logic";

const bucket = (n: number, predicted: number | null = 0.6): CalibrationRange => ({
  from: 0.5,
  to: 0.6,
  n,
  predicted,
  actual: predicted == null ? null : 0.55,
  low: 0.5,
  high: 0.6,
});

describe("phone scorecard logic", () => {
  it("plots only calibration groups with enough plays and both numbers", () => {
    expect(calDots([bucket(19), bucket(20), bucket(80, null)]).map((b) => b.n)).toEqual([20]);
  });
  it("opens the readout on the biggest group", () => {
    expect(biggestIndex([{ n: 20 }, { n: 140 }, { n: 60 }])).toBe(1);
    expect(biggestIndex([])).toBe(-1);
  });
  it("maps a finger to the nearest point and stays in range", () => {
    expect(nearestIndex(0, 300, 7)).toBe(0);
    expect(nearestIndex(150, 300, 7)).toBe(3);
    expect(nearestIndex(999, 300, 7)).toBe(6);
    expect(nearestIndex(-20, 300, 7)).toBe(0);
    expect(nearestIndex(100, 300, 1)).toBe(0);
  });
  it("groups segments in the given order and drops empty groups", () => {
    const seg = (id: string, group: ScorecardSegment["group"]) => ({ id, group }) as ScorecardSegment;
    const out = groupSegments(
      [seg("a", "kind"), seg("b", "league"), seg("c", "kind")],
      [
        { key: "league", label: "Sport" },
        { key: "kind", label: "Bet type" },
        { key: "stat", label: "Prop stat" },
      ],
    );
    expect(out.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
      ["Sport", ["b"]],
      ["Bet type", ["a", "c"]],
    ]);
  });
  it("names model versions the way the desktop does", () => {
    expect(versionLabel("signal-v2+form0.1")).toBe("signal-v2 · form 0.1");
  });
  it("adds up closing prices across weeks", () => {
    expect(
      closeTotal({
        closeWeeks: [
          { week: "a", n: 10, beat: 5, beatRate: 0.5 },
          { week: "b", n: 32, beat: 20, beatRate: 0.62 },
        ],
      }),
    ).toBe(42);
  });
});
