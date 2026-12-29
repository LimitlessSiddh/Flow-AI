import { describe, expect, it } from "vitest";
import { dayName, shiftDay } from "./format";

describe("days around today", () => {
  it("moves across months and years", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("names a day by where it sits next to today", () => {
    expect(dayName("2026-12-28", "2026-12-28")).toBe("Today");
    expect(dayName("2026-12-29", "2026-12-28")).toBe("Tomorrow");
    expect(dayName("2026-12-31", "2026-12-28")).toBe("Coming up");
    expect(dayName("2026-12-27", "2026-12-28")).toBe("Past day");
  });
});
