import type { PlaySummary } from "@flow/core";
import { describe, expect, it } from "vitest";
import { leaders, sortReview } from "./review";

const play = (id: string, subject: string, signal: number | null, estimate: number | null, odds?: number) =>
  ({
    id,
    subject,
    signal,
    estimate,
    value: null,
    log: [],
    kind: "prop",
    line: 0.5,
    side: "Over",
    price: odds == null ? null : { odds, implied: 0.5 },
  }) as unknown as PlaySummary;

const a = play("a", "Zach", 70, 0.6, -110);
const b = play("b", "Amen", 85, 0.55, 150);
const c = play("c", "Mike", 85, null);

describe("starred review on the phone", () => {
  it("sorts numbers best first, Signal breaking ties", () => {
    expect(sortReview([a, b, c], "signal").map((p) => p.id)).toEqual(["b", "c", "a"]);
    expect(sortReview([a, b, c], "chance").map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(sortReview([a, b, c], "odds").map((p) => p.id)).toEqual(["b", "a", "c"]);
  });
  it("sorts names A to Z", () => {
    expect(sortReview([a, b, c], "who").map((p) => p.subject)).toEqual(["Amen", "Mike", "Zach"]);
  });
  it("marks the leader of each number, only when there's something to compare", () => {
    const lead = leaders([a, b, c]);
    expect(lead("signal", b)).toBe(true);
    expect(lead("signal", c)).toBe(true);
    expect(lead("signal", a)).toBe(false);
    expect(lead("chance", a)).toBe(true);
    expect(leaders([a])("signal", a)).toBe(false);
  });
});
