import { CLIMB_LEVELS, climbFrom, type ClimbEntry } from "@flow/core";
import { describe, expect, it } from "vitest";
import { fmtCents, parseCents } from "../../lib/format";
import { PEAK, routeFor, spotAt } from "./route";
import { nowText, parlayName } from "./words";

describe("the route", () => {
  const route = routeFor(CLIMB_LEVELS.length);
  it("only ever goes up, and ends on the peak", () => {
    expect(route).toHaveLength(CLIMB_LEVELS.length + 1);
    for (let k = 1; k < route.length; k++) expect(route[k]!.y).toBeLessThan(route[k - 1]!.y);
    expect(route.at(-1)).toEqual(PEAK);
  });
  it("puts the climber between two camps", () => {
    expect(spotAt(route, 1, 0)).toEqual(route[0]);
    expect(spotAt(route, 13, 1)).toEqual(PEAK);
  });
});

describe("the one line that says what to do", () => {
  const log = (amount: number): ClimbEntry[] => [{ id: 1, type: "adjust", date: "2026-12-28", amount }];
  it("names the bet size and the hits left", () => {
    expect(nowText(climbFrom(log(52_50)))).toEqual({
      title: "Keep betting $10",
      text: "About 4 hits from level 2. Misses add more.",
    });
  });
  it("asks for the cash-out when the level is done", () => {
    expect(nowText(climbFrom(log(190_00)))).toMatchObject({ title: "Take out $50", move: { to: "up" } });
  });
  it("says stop at zero, with nothing to press", () => {
    const now = nowText(climbFrom(log(-10_00)));
    expect(now.title).toBe("Stop here");
    expect(now.move).toBeUndefined();
  });
});

it("names a bet by how many legs it has", () => {
  expect([1, 2, 3, 5].map(parlayName)).toEqual([
    "Single bet",
    "2-leg parlay",
    "3-leg parlay",
    "5-leg parlay",
  ]);
});

describe("money", () => {
  it("shows cents only when there are some", () => {
    expect([62_50, 200_00, 872_025_00, -5_50].map(fmtCents)).toEqual([
      "$62.50",
      "$200",
      "$872,025",
      "–$5.50",
    ]);
  });
  it("reads what people type", () => {
    expect(["$62.50", "1,250", " 10. ", ".5"].map(parseCents)).toEqual([62_50, 1250_00, 10_00, 50]);
    expect(["", "abc", "-5", "1.234", "1e3"].map(parseCents)).toEqual([null, null, null, null, null]);
  });
});
