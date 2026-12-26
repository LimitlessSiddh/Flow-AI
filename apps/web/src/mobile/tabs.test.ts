import { describe, expect, it } from "vitest";
import { TABS, tabOf } from "./tabs";

describe("phone tabs", () => {
  it("opens the page saved on the desktop", () => {
    expect(tabOf("record")).toBe("record");
    expect(tabOf("starred")).toBe("starred");
    expect(tabOf("scorecard")).toBe("scorecard");
  });
  it("falls back to the Board for anything else", () => {
    expect(tabOf("board")).toBe("board");
    expect(tabOf(undefined)).toBe("board");
    expect(tabOf("settings")).toBe("board");
  });
  it("keeps five tabs, Board first", () => {
    expect(TABS.map((t) => t.id)).toEqual(["board", "starred", "record", "research", "scorecard"]);
  });
});
