import { describe, expect, it } from "vitest";
import { DEFAULT_FILTERS } from "../../../lib/filters";
import { filterCount } from "./FilterSheet";

describe("filter count on the phone's Filters button", () => {
  it("is zero on a fresh board, whatever the sport or game", () => {
    expect(filterCount({ ...DEFAULT_FILTERS, league: "NBA", game: "g1" })).toBe(0);
  });
  it("counts each choice that differs, sort included", () => {
    expect(filterCount({ ...DEFAULT_FILTERS, minSig: 80, goodPrice: true, sort: "value" })).toBe(3);
    expect(filterCount({ ...DEFAULT_FILTERS, watch: false })).toBe(1);
  });
  it("counts prop type, position and side once each, however many are picked", () => {
    const f = { ...DEFAULT_FILTERS, props: ["NHL:points", "NHL:shots"], positions: ["NHL:D"] };
    expect(filterCount({ ...f, side: "Under" })).toBe(3);
    expect(filterCount({ ...f, side: "Over", rating: { min: 85, max: 99, unrated: false } })).toBe(4);
  });
});
