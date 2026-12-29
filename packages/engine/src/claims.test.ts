import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb, playHistory, type Db } from "@flow/db";
import {
  addClaim,
  addResearchNote,
  importResearch,
  importWaitingResearch,
  listResearch,
  removeClaim,
  removeResearchNote,
} from "./claims.js";

const study = (over: object = {}) => ({
  id: "streaks",
  claim: "Streaks make money",
  sport: "NHL",
  verdict: "testing",
  started: "2026-12-26",
  finding: "Too early.",
  answer: "Too early to say.",
  target: { stop: 2, full: 4 },
  support: [],
  against: [],
  changed: "Nothing.",
  test: [],
  updates: [{ date: "2026-12-26", who: "flow", text: "Rule locked." }],
  ...over,
});
const bet = (playId: string, odds: number | null = 150) => ({
  research: "streaks",
  playId,
  odds,
  at: "2026-12-26T22:13:09+00:00",
});
const played = (db: Db, playId: string, outcome: string | null) =>
  db
    .insert(playHistory)
    .values({
      playId,
      outcome,
      date: "2026-12-26",
      gameId: "g",
      league: "NHL",
      kind: "prop",
      subject: playId,
      side: "Over",
      line: 0.5,
      lineSource: "book",
      startTime: "2026-12-27T00:00:00Z",
      quality: 2,
      origin: "scan",
      modelVersion: "test",
      firstSeenAt: "x",
      snapshotAt: "x",
    })
    .run();

describe("research claims", () => {
  it("counts a running test from graded plays, at the price saved with the bet", () => {
    const db = openDb(":memory:");
    played(db, "a", "win");
    played(db, "b", "loss");
    played(db, "c", null);
    importResearch(db, { studies: [study()], bets: [bet("a"), bet("b"), bet("c"), bet("not-in-history")] });
    const [r] = listResearch(db);
    expect(r!.progress).toMatchObject({ won: 1, lost: 1, done: 2, waiting: 2, per100: 25, full: 4 });
    expect(r!.headline).toEqual({ value: "2 / 4", label: "paper bets graded" });
  });

  it("keeps which project a test belongs to", () => {
    const db = openDb(":memory:");
    importResearch(db, { studies: [study(), study({ id: "early", project: "streaks" })] });
    const project = Object.fromEntries(listResearch(db).map((r) => [r.id, r.project]));
    expect(project).toEqual({ streaks: undefined, early: "streaks" });
  });

  it("reloading a file updates the study, keeps your notes and never doubles bets or updates", () => {
    const db = openDb(":memory:");
    importResearch(db, { studies: [study()], bets: [bet("a")] });
    addResearchNote(db, "streaks", "What about goalies?", "2026-12-27");
    const again = importResearch(db, {
      studies: [study({ verdict: "no_edge", finding: "No." })],
      bets: [bet("a", -200), bet("b")],
    });
    expect(again).toEqual({ studies: 1, newBets: 1 });
    const all = listResearch(db);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ verdict: "no_edge", finding: "No.", progress: { waiting: 2 } });
    expect(all[0]!.updates.map((u) => u.text)).toEqual(["Rule locked.", "What about goalies?"]);
  });

  it("saves a claim as an Idea, and lets you take back only what you typed", () => {
    const db = openDb(":memory:");
    importResearch(db, { studies: [study()] });
    const c = { claim: "NBA unders on back-to-backs!", sport: "NBA" as const };
    const id = addClaim(db, c, "2026-12-26");
    expect(id).toBe("nba-unders-on-back-to-backs");
    expect(addClaim(db, c, "2026-12-26")).toBe(`${id}-2`);
    expect(listResearch(db).find((r) => r.id === id)).toMatchObject({ verdict: "idea", sport: "NBA" });
    expect(removeClaim(db, id)).toBe(true);
    expect(removeClaim(db, "streaks")).toBe(false);

    const note = addResearchNote(db, "streaks", "typo", "2026-12-26")!;
    expect(removeResearchNote(db, note)).toBe(true);
    expect(removeResearchNote(db, 1)).toBe(false);
    expect(addResearchNote(db, "nope", "x", "2026-12-26")).toBeNull();
    expect(listResearch(db).find((r) => r.id === "streaks")!.updates).toHaveLength(1);
  });

  it("refuses a file with a typo or a bet for an unknown claim, and saves none of it", () => {
    const db = openDb(":memory:");
    const dir = mkdtempSync(join(tmpdir(), "flow-research-"));
    writeFileSync(join(dir, "a.json"), JSON.stringify({ studies: [study({ headlin: "x" })] }));
    writeFileSync(
      join(dir, "b.json"),
      JSON.stringify({ studies: [study()], bets: [{ ...bet("a"), research: "nope" }] }),
    );
    expect(importWaitingResearch(db, dir).map((x) => !!x.failed)).toEqual([true, true]);
    expect(listResearch(db)).toEqual([]);
    writeFileSync(join(dir, "c.json"), JSON.stringify({ studies: [study()] }));
    expect(importWaitingResearch(db, dir)).toEqual([
      { name: "c.json", text: "1 research claims saved, 0 new paper bets" },
    ]);
    expect(readdirSync(dir).sort()).toEqual(["a.json.bad", "b.json.bad", "c.json.done"]);
  });
});
