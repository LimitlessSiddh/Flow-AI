import { describe, expect, it } from "vitest";
import { propChance } from "./propmodel.js";

const steady = (v: number, n = 20) => Array.from({ length: n }, (_, i) => v + (i % 3) - 1);

describe("propChance", () => {
  it("gives the two sides of a line chances that add up to 1", () => {
    const over = propChance("NBA", "points", steady(20), 18.5, "Over")!;
    const under = propChance("NBA", "points", steady(20), 18.5, "Under")!;
    expect(over + under).toBeCloseTo(1, 9);
    expect(over).toBeGreaterThan(0.5);
  });

  it("falls as the line rises", () => {
    const at = (line: number) => propChance("NHL", "shots", steady(3), line, "Over")!;
    expect(at(1.5)).toBeGreaterThan(at(2.5));
    expect(at(2.5)).toBeGreaterThan(at(3.5));
  });

  it("calls a rare anytime goal rare instead of near a coin flip", () => {
    const oneInFive = Array.from({ length: 25 }, (_, i) => (i % 5 === 0 ? 1 : 0));
    const p = propChance("NHL", "goals", oneInFive, 0.5, "Over")!;
    expect(p).toBeGreaterThan(0.12);
    expect(p).toBeLessThan(0.28);
  });

  it("gives no chance on a short season or a stat it never learned", () => {
    expect(propChance("NBA", "points", steady(20, 7), 18.5, "Over")).toBeNull();
    expect(propChance("NBA", "blocks", steady(2), 1.5, "Over")).toBeNull();
  });
});
