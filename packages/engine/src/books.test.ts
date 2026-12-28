import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { eq, games, openDb, plays, prices, type Db } from "@flow/db";
import { getBoard, setManualPrice } from "./board.js";
import { describeChecked, importBookCheck, importWaitingChecks, reapplyBookChecks } from "./books.js";
import { pickFromPlay } from "./record/picks.js";

const DATE = "2026-12-26";
const o = {
  bookOrder: ["betway", "draftkings"],
  preferredBook: "Betway",
  now: new Date("2026-12-26T22:30:00Z"),
};
const team = (code: string) => ({ code, name: code, sourceId: code });

function setup(): Db {
  const db = openDb(":memory:");
  const game = (id: string, startTime: string) =>
    db
      .insert(games)
      .values({
        id,
        league: "NHL",
        date: DATE,
        startTime,
        status: "scheduled",
        home: team("SJS"),
        away: team("VGK"),
        sourceId: id,
      })
      .run();
  game("late", "2026-12-27T03:00:00Z");
  game("early", "2026-12-26T18:00:00Z");
  const play = (id: string, subject: string, t: string, stat: string, line: number, gameId = "late") =>
    db
      .insert(plays)
      .values({
        id,
        date: DATE,
        gameId,
        league: "NHL",
        kind: "prop",
        subject,
        team: t,
        stat,
        side: "Under",
        line,
        lineSource: "estimated",
        signal: 82,
        model: 0.7,
        log: [],
        windows: [],
      })
      .run();
  play("wennberg", "Alexander Wennberg", "SJS", "points", 0.5);
  play("smith", "Will Smith", "SJS", "shots", 2.5);
  play("nobody", "Fourth Liner", "SJS", "points", 0.5);
  play("hanifin", "Noah Hanifin", "VGK", "points", 0.5); // team's page didn't load
  play("started", "Will Smith", "SJS", "points", 0.5, "early");
  return db;
}
const file = (x: object = {}) => ({
  book: "betway",
  title: "Betway",
  date: DATE,
  league: "NHL",
  checkedAt: "2026-12-26T22:13:00Z",
  teams: ["SJS"],
  stats: ["points", "shots"],
  offers: [
    { player: "Alex Wennberg", team: "SJS", stat: "points", line: 0.5, over: 100, under: -130 },
    { player: "Will Smith", team: "SJS", stat: "shots", line: 1.5, over: -170, under: 130 },
    { player: "Will Smith", team: "SJS", stat: "points", line: 0.5, over: -150, under: 110 },
  ],
  ...x,
});
const at = (db: Db) =>
  Object.fromEntries(getBoard(db, DATE, o).plays.map((p) => [p.id, p.books?.betway?.state ?? "unchecked"]));

describe("sportsbook checks", () => {
  it("tells on, another line, not listed and not checked apart", () => {
    const db = setup();
    expect(importBookCheck(db, file())).toMatchObject({ on: 1, line: 1, off: 1 });
    expect(at(db)).toEqual({
      wennberg: "on",
      smith: "line",
      nobody: "off",
      hanifin: "unchecked",
      started: "unchecked",
    });
  });

  it("follows the play when its line moves to the book's line", () => {
    const db = setup();
    importBookCheck(db, file());
    db.update(plays).set({ line: 1.5 }).run();
    expect(at(db).smith).toBe("on");
  });

  it("keeps the newer look when an older file arrives late", () => {
    const db = setup();
    importBookCheck(db, file());
    importBookCheck(db, file({ checkedAt: "2026-12-26T16:43:00Z", offers: [] }));
    expect(at(db).wennberg).toBe("on");
  });

  it("lists your book first even before it is checked, then books Flow has prices for", () => {
    const db = setup();
    db.insert(prices)
      .values({
        playId: "smith",
        book: "draftkings",
        bookTitle: "DraftKings",
        odds: -120,
        line: 2.5,
        retrievedAt: "2026-12-26T21:00:00Z",
        origin: "api",
      })
      .run();
    expect(getBoard(db, DATE, o).books).toEqual([
      { key: "betway", title: "Betway", checkedAt: null },
      { key: "draftkings", title: "DraftKings", checkedAt: "2026-12-26T21:00:00Z" },
    ]);
  });

  it("logs a bet at the price your book showed, and never changes the board's own price", () => {
    const db = setup();
    importBookCheck(db, file());
    expect(getBoard(db, DATE, o).plays.find((p) => p.id === "wennberg")!.price).toBeNull();
    expect(pickFromPlay(db, "wennberg", o)).toMatchObject({ odds: -130, book: "betway" });
    setManualPrice(db, "wennberg", -125, 0.5);
    expect(pickFromPlay(db, "wennberg", o).odds).toBe(-125);
  });

  it("loads each waiting file once and sets a bad one aside", () => {
    const db = setup();
    const dir = mkdtempSync(join(tmpdir(), "flow-books-"));
    writeFileSync(join(dir, "a.json"), JSON.stringify(file()));
    writeFileSync(join(dir, "b.json"), JSON.stringify(file({ offers: [{ player: "X" }] })));
    expect(importWaitingChecks(db, dir).map((x) => !!x.failed)).toEqual([false, true]);
    expect(importWaitingChecks(db, dir)).toEqual([]);
    expect(readdirSync(dir).sort()).toEqual(["a.json.done", "b.json.bad"]);
  });

  it("puts the day's check on plays a rescan adds, without calling unmentioned players not listed", () => {
    const db = setup();
    const dir = mkdtempSync(join(tmpdir(), "flow-books-"));
    writeFileSync(join(dir, "a.json"), JSON.stringify(file()));
    writeFileSync(join(dir, "old.json.done"), JSON.stringify(file({ date: "2026-12-25" })));
    writeFileSync(join(dir, "c.json.done"), "not json");
    importWaitingChecks(db, dir);
    const [w] = db.select().from(plays).where(eq(plays.id, "wennberg")).all();
    db.insert(plays)
      .values([
        { ...w!, id: "new-smith", subject: "Will Smith", stat: "shots", line: 1.5 },
        { ...w!, id: "new-nobody", subject: "Late Callup" },
      ])
      .run();
    expect(at(db)).toMatchObject({ "new-smith": "unchecked", "new-nobody": "unchecked" });
    const checks = reapplyBookChecks(db, dir, DATE);
    expect(at(db)).toMatchObject({
      wennberg: "on",
      nobody: "off",
      "new-smith": "on",
      "new-nobody": "unchecked",
    });
    expect(readdirSync(dir).sort()).toEqual(["a.json.done", "c.json.done", "old.json.done"]);
    const book = { key: "betway", title: "Betway" };
    expect(describeChecked(checks, book, "America/Toronto")).toBe("Betway last checked at 5:13 PM (NHL)");
    expect(describeChecked([], book, "America/Toronto")).toBeNull();
  });
});
