import { describe, expect, it } from "vitest";
import { boardRank, estimatedLineChance, historyChance, pickLeaks, rankReasons } from "./rank.js";
import { parlayResult } from "./record.js";
import { priceWatchReasons } from "./score.js";

const play = { signal: 70, odds: -200, lineSource: "book" as const, kind: "prop", side: "Over" };

describe("boardRank", () => {
  it("puts Warm plays in the price sweet spot above the hottest Signal", () => {
    const warmSweet = boardRank(play);
    const hot = boardRank({ ...play, signal: 88 });
    expect(warmSweet).toBeGreaterThan(hot);
  });
  it("drops heavy favorites and estimated-line Overs below the same play otherwise", () => {
    expect(boardRank({ ...play, odds: -350 })).toBeLessThan(boardRank(play));
    const est = { ...play, odds: null, lineSource: "estimated" as const };
    expect(boardRank({ ...est, side: "Under" })).toBeGreaterThan(boardRank(est));
  });
  it("gives a hot Signal points only when no book has priced it", () => {
    const est = { ...play, odds: null, lineSource: "estimated" as const, side: "Under" };
    expect(boardRank({ ...est, signal: 86 })).toBeGreaterThan(boardRank({ ...est, signal: 72 }));
    expect(boardRank({ ...play, signal: 82 })).toBeLessThan(boardRank(play));
  });
  it("breaks ties with the Signal", () => {
    expect(boardRank({ ...play, signal: 72 })).toBeGreaterThan(boardRank(play));
  });
});

describe("estimated-line chance", () => {
  it("pulls the form rate toward 50% and nudges Unders up, Overs down", () => {
    expect(estimatedLineChance(0.6, "Over")).toBeCloseTo(0.5 + 0.55 * 0.1 - 0.06, 6);
    expect(estimatedLineChance(0.6, "Under")).toBeCloseTo(0.5 + 0.55 * 0.1 + 0.06, 6);
    expect(estimatedLineChance(null, "Over")).toBeNull();
  });
  it("is used only for unpriced estimated-line props", () => {
    const base = { estimate: null, model: 0.6, lineSource: "estimated", kind: "prop", side: "Over" };
    expect(historyChance(base)).toBeCloseTo(estimatedLineChance(0.6, "Over")!, 6);
    expect(historyChance({ ...base, chance: 0.71 })).toBe(0.71);
    expect(historyChance({ ...base, chance: 0.71, estimate: 0.55 })).toBe(0.55);
    expect(historyChance({ ...base, chance: 0.71, lineSource: "book" })).toBe(0.6);
    expect(historyChance({ ...base, estimate: 0.55 })).toBe(0.55);
    expect(historyChance({ ...base, lineSource: "book" })).toBe(0.6);
  });
});

describe("pickLeaks", () => {
  const pick = { kind: "prop", side: "Under", odds: -120, signal: 72, parlay: null };
  const past = (n: number, outcome: string, more: object = {}) =>
    Array.from({ length: n }, () => ({ ...pick, outcome, ...more }));
  it("warns only where your own priced picks lost money, from 10 or more", () => {
    const losing = [...past(4, "win"), ...past(7, "loss")];
    expect(pickLeaks(pick, losing)).toEqual([
      "Prop Unders: your priced picks here are 4-7, -$36.67 at $10 a pick.",
      "Prices -101 to -149: your priced picks here are 4-7, -$36.67 at $10 a pick.",
    ]);
    expect(pickLeaks(pick, losing.slice(0, 9))).toEqual([]); // too few to say
  });
  it("stops warning once a group turns around", () => {
    expect(pickLeaks(pick, [...past(8, "win"), ...past(4, "loss")])).toEqual([]);
  });
  it("leaves out unpriced and ungraded picks", () => {
    expect(pickLeaks(pick, [...past(11, "loss", { odds: null }), ...past(11, "push")])).toEqual([]);
  });
});

describe("heavy favorite Watch note", () => {
  it("flags -300 or shorter, and only that", () => {
    const at = (odds: number) => priceWatchReasons({ odds, priceAgeMinutes: 0, started: false });
    expect(at(-300)[0]).toContain("75%");
    expect(at(-299)).toEqual([]);
  });
  it("flags a hot Signal with a book price, not without one", () => {
    const hot = (odds: number | null, signal: number) =>
      priceWatchReasons({ odds, priceAgeMinutes: 0, started: false, signal });
    expect(hot(-150, 86)[0]).toContain("Hot and priced in");
    expect(hot(-150, 84)).toEqual([]);
    expect(hot(null, 90)).toEqual([]);
  });
});

describe("parlayResult", () => {
  it("loses on any losing leg and wins at the product of the winning legs' prices", () => {
    expect(
      parlayResult([
        { outcome: "win", odds: -110 },
        { outcome: "loss", odds: 150 },
      ]).outcome,
    ).toBe("loss");
    const w = parlayResult([
      { outcome: "win", odds: 100 },
      { outcome: "win", odds: 100 },
      { outcome: "void", odds: -500 },
    ]);
    expect(w).toEqual({ outcome: "win", odds: 300 });
  });
  it("waits while a leg is open and voids when every leg is void", () => {
    expect(
      parlayResult([
        { outcome: "win", odds: -110 },
        { outcome: null, odds: -110 },
      ]).outcome,
    ).toBeNull();
    expect(parlayResult([{ outcome: "void", odds: -110 }]).outcome).toBe("void");
  });
});

describe("rankReasons", () => {
  const input = { signal: 72, odds: -180, lineSource: "book" as const, kind: "prop", side: "Over" };
  it("adds up to the points Best first used", () => {
    for (const p of [
      input,
      { ...input, signal: 90, odds: -400 },
      { ...input, signal: 82, odds: null, lineSource: "estimated" as const },
      { ...input, signal: 60, odds: -120, lineSource: "estimated" as const, side: "Under" },
    ]) {
      const points = rankReasons(p).reduce((a, r) => a + r.points, 0);
      expect(points * 100 + (p.signal ?? 0)).toBe(boardRank(p));
    }
  });
  it("says why a hot big favorite sits low", () => {
    expect(rankReasons({ ...input, signal: 89, odds: -600 }).map((r) => r.text)).toEqual([
      "Hot signal (80+) gets no boost when priced: the price already has it",
      "Priced -600: needs 75%+ to break even",
    ]);
  });
});
