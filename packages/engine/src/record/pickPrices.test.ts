import { beforeEach, describe, expect, it } from "vitest";
import { eq, games, openDb, picks, playHistory, plays, prices, type Db } from "@flow/db";
import { datesSummary, picksRecord, setManualPrice } from "../board.js";
import { importBookCheck } from "../books.js";
import { fillPickPrices } from "./pickPrices.js";
import { logPick, pickFromPlay, updatePick } from "./picks.js";
import { getRecord, loadPicks } from "./report.js";

const DATE = "2026-12-26";
const START = "2026-12-27T00:00:00Z";
const BEFORE = "2026-12-26T21:00:00Z";
const ID = `${DATE}:nhl:prop:jesper-bratt:shots:under`;
const o = { bookOrder: ["betway", "betmgm_ca_on", "draftkings"], preferredBook: "Betway" };
const team = (code: string) => ({ code, name: code, sourceId: code });

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  db.insert(games)
    .values({
      id: "g",
      league: "NHL",
      date: DATE,
      startTime: START,
      status: "scheduled",
      home: team("BUF"),
      away: team("NJD"),
      sourceId: "g",
    })
    .run();
  db.insert(plays)
    .values({
      id: ID,
      date: DATE,
      gameId: "g",
      league: "NHL",
      kind: "prop",
      subject: "Jesper Bratt",
      team: "NJD",
      stat: "shots",
      side: "Under",
      line: 1.5,
      lineSource: "estimated",
      signal: 80,
      model: 0.6,
      log: [],
      windows: [],
    })
    .run();
});

const pick = () => db.select().from(picks).where(eq(picks.playId, ID)).get()!;
const bookPrice = (book: string, odds: number, line = 1.5, retrievedAt = BEFORE) =>
  db
    .insert(prices)
    .values({ playId: ID, book, bookTitle: book, odds, line, retrievedAt, origin: "api" })
    .run();
const betwayLists = (line: number, under: number) =>
  importBookCheck(db, {
    book: "betway",
    title: "Betway",
    date: DATE,
    league: "NHL",
    checkedAt: "2026-12-26T22:13:00Z",
    teams: ["NJD"],
    stats: ["shots"],
    offers: [{ player: "Jesper Bratt", team: "NJD", stat: "shots", line, over: null, under }],
  });
const closed = (closeOdds: number, closeLine: number) =>
  db
    .insert(playHistory)
    .values({
      playId: ID,
      date: DATE,
      gameId: "g",
      league: "NHL",
      kind: "prop",
      subject: "Jesper Bratt",
      stat: "shots",
      side: "Under",
      line: 1.5,
      lineSource: "estimated",
      startTime: START,
      quality: 1,
      origin: "scan",
      modelVersion: "test",
      firstSeenAt: BEFORE,
      snapshotAt: BEFORE,
      closeOdds,
      closeLine,
      closeBook: "Draft Kings",
      closeAt: "2026-12-26T23:45:00Z",
    })
    .run();

describe("a saved bet's price", () => {
  it("is on the bet from the start when any book has the play's line", () => {
    bookPrice("draftkings", -140);
    expect(pickFromPlay(db, ID, o)).toMatchObject({ odds: -140, book: "draftkings" });
  });

  it("arrives with the Betway look that loads after you saved the bet", () => {
    expect(pickFromPlay(db, ID, o).odds).toBeNull();
    expect(betwayLists(1.5, 115).picksPriced).toBe(1);
    expect(pick()).toMatchObject({ odds: 115, book: "betway", line: 1.5 });
    expect(pick().estimate).not.toBeNull();
  });

  it("uses Betway first, then your book order, then the closing price", () => {
    pickFromPlay(db, ID, o);
    closed(-150, 1.5);
    const priceNow = () => {
      db.update(picks).set({ odds: null, book: null, priceFrom: null }).run();
      fillPickPrices(db, o.bookOrder);
      return [pick().book, pick().odds, pick().priceFrom];
    };
    expect(priceNow()).toEqual(["draftkings", -150, "close"]);
    bookPrice("fanduel", -145);
    expect(priceNow()).toEqual(["fanduel", -145, "flow"]);
    bookPrice("betmgm_ca_on", -135);
    expect(priceNow()).toEqual(["betmgm_ca_on", -135, "flow"]);
    betwayLists(1.5, 115);
    expect(priceNow()).toEqual(["betway", 115, "flow"]);
  });

  it("stays blank when books only had another line, or the price came after the start", () => {
    pickFromPlay(db, ID, o);
    betwayLists(2.5, -200);
    closed(-150, 2.5);
    bookPrice("draftkings", -400, 1.5, "2026-12-27T01:00:00Z");
    expect(fillPickPrices(db, o.bookOrder)).toEqual([]);
    expect(pick().odds).toBeNull();
  });

  it("never replaces a price you typed, brings back one you cleared, or touches a result", () => {
    const { id } = pickFromPlay(db, ID, o);
    updatePick(db, id, { odds: "+130", outcome: "loss" });
    betwayLists(1.5, 115);
    expect(pick()).toMatchObject({ odds: 130, outcome: "loss" });
    updatePick(db, id, { odds: null });
    expect(fillPickPrices(db, o.bookOrder)).toEqual([]);
    expect(pick()).toMatchObject({ odds: null, outcome: "loss" });
  });

  it("names its book in My Record, and says when it is the closing price", () => {
    const label = () => loadPicks(db, { from: DATE, to: DATE })[0]!.priceLabel;
    pickFromPlay(db, ID, o);
    expect(label()).toBeNull();
    closed(-150, 1.5);
    fillPickPrices(db, o.bookOrder);
    expect(label()).toBe("DraftKings close");
    updatePick(db, pick().id, { odds: "+130" });
    expect(label()).toBe("Betway");
  });

  it("keeps your typed price when you save the same play again", () => {
    const { id } = pickFromPlay(db, ID, o);
    updatePick(db, id, { odds: "+130" });
    bookPrice("draftkings", -140);
    expect(pickFromPlay(db, ID, o)).toMatchObject({ id, odds: 130, book: "betway" });
  });

  it("keeps its book when you only change the result", () => {
    bookPrice("draftkings", -140);
    const { id } = pickFromPlay(db, ID, o);
    expect(updatePick(db, id, { odds: "-140", outcome: "win" })).toMatchObject({
      odds: -140,
      book: "draftkings",
    });
  });

  it("is found for a typed-in bet at another line Betway listed", async () => {
    betwayLists(2.5, -200);
    const player = { id: "1", name: "Jesper Bratt", team: "NJD", league: "NHL" as const, position: "L" };
    const nhl = {
      league: "NHL" as const,
      games: async () => [],
      teamResults: async () => [],
      roster: async () => [player],
      playerLog: async () => [],
    };
    const bet = await logPick(
      db,
      { NHL: nhl, NBA: nhl, NFL: nhl },
      {
        date: DATE,
        league: "NHL",
        kind: "prop",
        subject: "Jesper Bratt",
        stat: "shots",
        side: "Under",
        line: 2.5,
      },
      o,
    );
    expect(bet).toMatchObject({ line: 2.5, odds: -200, book: "betway" });
  });

  it("uses a close seen before the start, never one recovered after the game", () => {
    pickFromPlay(db, ID, o);
    const close = { closeOdds: -150, closeLine: 1.5, closeBook: "DraftKings", closeAt: BEFORE };
    db.update(picks)
      .set({ ...close, closeSource: "recovered" })
      .run();
    expect(fillPickPrices(db, o.bookOrder)).toHaveLength(0);
    expect(pick().odds).toBeNull();
    db.update(picks).set({ closeSource: "live" }).run();
    fillPickPrices(db, o.bookOrder);
    expect(pick()).toMatchObject({ odds: -150, book: "draftkings", priceFrom: "close" });
  });

  it("follows a Betway price you type on the play after saving the bet", () => {
    pickFromPlay(db, ID, o);
    setManualPrice(db, ID, -110, null);
    fillPickPrices(db, o.bookOrder, { date: DATE });
    expect(pick()).toMatchObject({ odds: -110, book: "betway" });
  });
});

describe("the calendar", () => {
  it("counts a parlay once, like My Record", () => {
    const leg = (subject: string, outcome: string, odds: number, parlay: string | null) =>
      db
        .insert(picks)
        .values({
          id: subject,
          date: DATE,
          league: "NHL",
          kind: "moneyline",
          subject,
          side: subject,
          odds,
          outcome,
          parlay,
          source: "import",
        })
        .run();
    leg("A", "win", 100, "p1");
    leg("B", "win", 100, "p1");
    leg("C", "loss", 100, "p1");
    leg("D", "win", 100, null);
    const day = datesSummary(db, DATE, DATE).find((d) => d.date === DATE)!;
    expect(day.picks).toEqual({ won: 1, lost: 1, pending: 0 });
    expect(day.profit).toBe(0);
    expect(getRecord(db, { view: "picks", from: null, to: DATE }).profit).toBe(day.profit);
    expect(picksRecord(db, DATE, DATE)).toEqual({ won: 1, lost: 1 });
  });
});
