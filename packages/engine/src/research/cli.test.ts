import { describe, expect, it } from "vitest";
import { explainFailure } from "./cli.js";

const json = (result: string) => JSON.stringify({ is_error: true, result });

describe("explainFailure", () => {
  it("reads Claude Code's error from stdout and says how to sign back in", () => {
    const msg = explainFailure(
      "claude",
      1,
      json("Failed to authenticate: OAuth session expired and could not be refreshed"),
      "",
    );
    expect(msg).toBe("Claude Code is signed out. Open Terminal, run claude, then sign in (/login)");
  });
  it("names a plan usage limit", () => {
    expect(explainFailure("claude", 1, json("Claude AI usage limit reached"), "")).toMatch(/usage limit/);
  });
  it("falls back to the raw detail, then stderr", () => {
    expect(explainFailure("claude", 1, json("Something odd"), "")).toBe(
      "Claude Code failed (exit 1): Something odd",
    );
    expect(explainFailure("codex", 2, "", "boom")).toBe("Codex failed (exit 2): boom");
    expect(explainFailure("claude", 1, "", "")).toBe("Claude Code failed (exit 1)");
  });
  it("says when it timed out", () => {
    expect(explainFailure("claude", null, "", "")).toMatch(/too long/);
  });
});
