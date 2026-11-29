import type { PlaySummary } from "@flow/core";
import { describe, expect, it } from "vitest";
import { applyStatePatch } from "./queries";

const base = { id: "p", saved: false, star: null } as unknown as PlaySummary;
const at = "2026-11-29T20:00:00Z";

describe("applyStatePatch (what the board shows before the server answers)", () => {
  it("scratching takes the star off but keeps the play on the Starred page", () => {
    const starred = applyStatePatch(base, { saved: true }, at);
    expect(starred).toMatchObject({ saved: true, star: { stage: "review" } });
    const cut = applyStatePatch(starred, { stage: "cut" }, at);
    expect(cut).toMatchObject({ saved: false, star: { stage: "cut" } });
  });

  it("starring a scratched play puts it back in review", () => {
    const cut = applyStatePatch(base, { stage: "cut", cutReason: "Gut call" }, at);
    expect(applyStatePatch(cut, { saved: true }, at)).toMatchObject({
      saved: true,
      star: { stage: "review", reason: null },
    });
  });

  it("keeping a play stars it", () => {
    expect(applyStatePatch(base, { stage: "list" }, at)).toMatchObject({
      saved: true,
      star: { stage: "list" },
    });
  });
});
