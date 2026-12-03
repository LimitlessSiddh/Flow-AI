import { describe, expect, it } from "vitest";
import { chanceAtLine, normInv, type BoardPlayForm } from "./altline.js";
import { normCdf } from "./matchup.js";
import { summarizeForm } from "./form.js";
import { modelProbability } from "./score.js";

const log = (vals: number[]) =>
  vals.map((value, i) => ({ date: `2026-11-${String(i + 1).padStart(2, "0")}`, value }));

// Anthony Davis on Dec 3: Over 22.5 points, 18 games, 61% of them over
const ad: BoardPlayForm = {
  league: "NBA",
  kind: "prop",
  side: "Over",
  line: 22.5,
  model: 0.591,
  log: log([44, 21, 30, 14, 23, 25, 36, 22, 33, 20]),
  seasonGames: 18,
  seasonAvg: 26.5,
  seasonRate: 0.61,
};

describe("normInv", () => {
  it("undoes normCdf", () => {
    for (const z of [-2.5, -1, 0, 0.3, 1.7]) expect(normInv(normCdf(z))).toBeCloseTo(z, 5);
  });
});

describe("chanceAtLine", () => {
  it("keeps the board's numbers on the board's line", () => {
    expect(chanceAtLine(ad, 22.5, 62)).toEqual({ model: 0.591, signal: 62 });
  });

  it("rebuilds the board chance from the same form", () => {
    // the season rate at the board line goes through unchanged, so the model matches the scan's
    const form = summarizeForm(ad.log, 22.5);
    const scan = modelProbability({ ...form, season: { ...form.season, games: 18, rate: 0.61 } });
    expect(scan).toBeCloseTo(0.591, 2);
  });

  it("gives a safer Over line a higher chance, and counts the last 10 at the new line", () => {
    const r = chanceAtLine(ad, 19.5, 62)!;
    expect(r.model!).toBeGreaterThan(0.7);
    expect(r.model!).toBeLessThan(0.97);
    expect(r.signal!).toBeGreaterThan(62);
  });

  it("gives a harder line a lower chance", () => {
    expect(chanceAtLine(ad, 27.5, 62)!.model!).toBeLessThan(0.591);
    const under = { ...ad, side: "Under", model: 0.6, seasonRate: 0.4 };
    expect(chanceAtLine(under, 20.5, null)!.model!).toBeLessThan(0.6);
  });

  it("moves a spread along Flow's margin curve", () => {
    // CHI +4.5 at 75.6%: about a 3.8 point predicted margin, so +8.5 covers about 85% of the time
    const chi: BoardPlayForm = {
      league: "NBA",
      kind: "spread",
      side: "CHI",
      line: 4.5,
      model: 0.756,
      log: log([8, 11, -11, 30, -4, -6, 14, 2, 1, 6]),
      seasonGames: 20,
      seasonAvg: 2,
      seasonRate: 0.5,
    };
    const r = chanceAtLine(chi, 8.5, 80)!;
    expect(r.model!).toBeCloseTo(0.848, 2);
    expect(chanceAtLine(chi, 1.5, 80)!.model!).toBeLessThan(0.756);
  });

  it("moves a total both ways", () => {
    const total: BoardPlayForm = {
      league: "NHL",
      kind: "total",
      side: "Under",
      line: 6.5,
      model: 0.6,
      log: log([5, 7, 4, 6, 8, 5, 6, 3, 7, 5]),
      seasonGames: 20,
      seasonAvg: 5.6,
      seasonRate: 0.6,
    };
    expect(chanceAtLine(total, 7.5, null)!.model!).toBeGreaterThan(0.6);
    expect(chanceAtLine(total, 5.5, null)!.model!).toBeLessThan(0.6);
  });

  it("has nothing for a moneyline or a play with no line", () => {
    expect(chanceAtLine({ ...ad, kind: "moneyline", line: null }, 1, 50)).toBeNull();
  });
});
