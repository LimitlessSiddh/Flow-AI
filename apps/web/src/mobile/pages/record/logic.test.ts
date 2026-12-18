import type { PickView, RecordReport } from "@flow/core";
import { describe, expect, it } from "vitest";
import { moneyTone, pickDays, rangeText } from "./logic";

const pick = (id: string, date: string) => ({ id, date }) as PickView;
const day = (date: string, profit: number) => ({ date, profit }) as RecordReport["byDay"][number];

describe("My record on the phone", () => {
  it("groups bets by day, newest first, with the day's totals", () => {
    const g = pickDays(
      [pick("a", "2026-12-15"), pick("b", "2026-12-17"), pick("c", "2026-12-15")],
      [day("2026-12-15", 4.2)],
    );
    expect(g.map((d) => d.date)).toEqual(["2026-12-17", "2026-12-15"]);
    expect(g[1]!.picks.map((p) => p.id)).toEqual(["a", "c"]);
    expect(g[1]!.day?.profit).toBe(4.2);
    expect(g[0]!.day).toBeUndefined();
  });
  it("says the range in words", () => {
    expect(rangeText("all")).toBe("all time");
    expect(rangeText("7")).toBe("last 7 days");
  });
  it("tints money like the calendar", () => {
    expect(moneyTone(3)).toBe("pos");
    expect(moneyTone(-0.5)).toBe("neg");
    expect(moneyTone(0)).toBe("");
    expect(moneyTone(null)).toBe("");
  });
});
