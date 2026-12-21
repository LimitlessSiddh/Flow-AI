import type { PlayerGame } from "@flow/data";
import { describe, expect, it } from "vitest";
import { fitProps, fitPropWeights, propSamples, type PropSample } from "./propfit.js";

/** Repeatable 0..1 numbers, so the test never flakes. */
function random(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const day = (i: number) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);

describe("fitPropWeights", () => {
  it("recovers the weights that made the results", () => {
    const rnd = random(7);
    const samples = Array.from({ length: 20000 }, () => {
      const f = { rate: rnd() * 2 - 1, distance: rnd() * 2 - 1 };
      const p = 1 / (1 + Math.exp(-(-0.2 + 0.4 * f.rate + 1.1 * f.distance)));
      return { f, over: rnd() < p };
    });
    const w = fitPropWeights(samples);
    expect(w.base).toBeCloseTo(-0.2, 1);
    expect(Math.abs(w.rate - 0.4)).toBeLessThan(0.1);
    expect(Math.abs(w.distance - 1.1)).toBeLessThan(0.1);
  });
});

describe("propSamples", () => {
  const games: PlayerGame[] = Array.from({ length: 12 }, (_, i) => ({
    date: day(i),
    minutes: 32,
    stats: { points: 18 + (i % 5) },
  }));

  it("never lets a game's result into its own inputs", () => {
    const before = propSamples([{ league: "NBA", games }]).filter((s) => s.date === day(10));
    const changed = games.map((g, i) => (i >= 10 ? { ...g, stats: { points: 60 } } : g));
    const after = propSamples([{ league: "NBA", games: changed }]).filter((s) => s.date === day(10));
    expect(before.length).toBeGreaterThan(0);
    expect(after.map((s) => s.f)).toEqual(before.map((s) => s.f));
    expect(after.every((s) => s.over)).toBe(true);
  });
});

describe("fitProps", () => {
  it("checks each week with weights from earlier weeks only", () => {
    const rnd = random(3);
    const make = (date: string, over: () => boolean): PropSample => ({
      group: "NBA.points",
      date,
      f: { rate: 0, distance: rnd() * 2 - 1 },
      over: over(),
      atFlowLine: true,
      before: 0.5,
    });
    // Overs always lose before the check starts and always win during it. Weights that peeked would score well.
    const past = Array.from({ length: 300 }, () => make("2026-11-01", () => false));
    const later = Array.from({ length: 100 }, () => make("2026-12-01", () => true));
    const r = fitProps([...past, ...later], "2026-12-01");
    expect(r.overall.n).toBe(100);
    expect(r.overall.after).toBeGreaterThan(r.overall.before);
  });
});
