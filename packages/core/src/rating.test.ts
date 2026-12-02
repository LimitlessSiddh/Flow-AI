import { describe, expect, it } from "vitest";
import { ratingRuleBreak, ratingRuleSplit } from "./rating.js";

describe("rating rule", () => {
  it("flags Overs on players under 80, counting unrated players as under 80", () => {
    expect(ratingRuleBreak({ side: "Over", overall: 79, game: "NBA 2K27" })).toMatchObject({
      kind: "over-low",
      reason: "Over on a player rated 79 in NBA 2K27, under 80.",
    });
    expect(ratingRuleBreak({ side: "Over", overall: null, game: "NBA 2K27" })?.kind).toBe("over-low");
    expect(ratingRuleBreak({ side: "Yes", overall: 72, game: "Madden NFL 27" })?.kind).toBe("over-low");
    expect(ratingRuleBreak({ side: "Over", overall: 80 })).toBeNull();
  });

  it("flags Unders on players rated 80 or more", () => {
    expect(ratingRuleBreak({ side: "Under", overall: 80, game: "NHL 27" })).toMatchObject({
      kind: "under-high",
      reason: "Under on a player rated 80 in NHL 27, 80 or higher.",
    });
    expect(ratingRuleBreak({ side: "Under", overall: 79 })).toBeNull();
    expect(ratingRuleBreak({ side: "Under", overall: null })).toBeNull();
  });

  it("leaves team markets alone", () => {
    expect(ratingRuleBreak({ side: "BOS", overall: null })).toBeNull();
  });
});

describe("rating rule split", () => {
  it("groups graded props four ways and marks the two the rule rules out", () => {
    const b = ratingRuleSplit([
      { side: "Over", overall: 75, outcome: "loss" },
      { side: "Over", overall: null, outcome: "loss" },
      { side: "Over", overall: 75, outcome: "win" },
      { side: "Over", overall: 90, outcome: "win" },
      { side: "Under", overall: 90, outcome: "loss" },
      { side: "Under", overall: 70, outcome: "push" },
    ]);
    expect(b.map((x) => [x.label, x.ruledOut, x.wins, x.losses])).toEqual([
      ["Over, under 80", true, 1, 2],
      ["Over, 80+", false, 1, 0],
      ["Under, under 80", false, 0, 0],
      ["Under, 80+", true, 0, 1],
    ]);
    expect(b[0]!.hitRate).toBeCloseTo(1 / 3);
    expect(b[2]!.hitRate).toBeNull();
  });
});
