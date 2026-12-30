import { describe, expect, it } from "vitest";
import { positionGroup, UNKNOWN_POSITION } from "./positions.js";

describe("positionGroup", () => {
  it("groups the codes each source sends", () => {
    expect(["L", "R", "C", "D"].map((c) => positionGroup("NHL", c))).toEqual(["W", "W", "C", "D"]);
    expect(["G", "PG", "F", "PF", "C"].map((c) => positionGroup("NBA", c))).toEqual([
      "G",
      "G",
      "F",
      "F",
      "C",
    ]);
    expect(["QB", "RB", "WR", "TE"].map((c) => positionGroup("NFL", c))).toEqual(["QB", "RB", "WR", "TE"]);
  });
  it("says unknown instead of guessing", () => {
    for (const c of [null, undefined, "", "K", "G"]) expect(positionGroup("NHL", c)).toBe(UNKNOWN_POSITION);
    expect(positionGroup("MLB", "C")).toBe(UNKNOWN_POSITION);
  });
});
