import { describe, expect, it } from "vitest";
import { bookChecks, games, openDb, picks, plays } from "@flow/db";
import { getBoard } from "./board.js";
import { parseEspnProps } from "./espnProps.js";
import { loadConfig } from "./config.js";
import { closeSoonGames } from "./record/nightly.js";
import { pickFromPlay } from "./record/picks.js";
import type { ScanDeps } from "./scan.js";

const item = (athlete: number, type: string, price: string, line: number) => ({
  athlete: { $ref: `http://sports.core.api.espn.com/v2/x/seasons/2027/athletes/${athlete}?lang=en` },
  type: { name: type },
  odds: { american: { value: price }, total: { value: String(line) } },
});
const players = new Map([["5202", { name: "Jesper Bratt", team: "NJD" }]]);

describe("ESPN's free prop prices", () => {
  it("reads the first of a pair as the Over", () => {
    const list = [item(5202, "Total Points", "+235", 0.5), item(5202, "Total Points", "-330", 0.5)];
    expect(parseEspnProps(list, "NHL", players)).toEqual([
      { player: "Jesper Bratt", team: "NJD", stat: "points", line: 0.5, over: 235, under: -330 },
    ]);
  });

  it("skips anything it can't read for certain", () => {
    const lists = [
      [item(5202, "Total Points", "+235", 0.5)],
      [item(5202, "Total Points", "+235", 0.5), item(5202, "Total Points", "-330", 1.5)],
      [item(5202, "Total Points", "+235", 0.5), item(5202, "Total Points", "", 0.5)],
      [item(9, "Total Points", "+235", 0.5), item(9, "Total Points", "-330", 0.5)],
      [item(5202, "First Goalscorer", "+900", 0.5), item(5202, "First Goalscorer", "+900", 0.5)],
    ];
    for (const list of lists) expect(parseEspnProps(list, "NHL", players)).toEqual([]);
  });

  it("prices a saved bet between scans, without moving the board, and only while the game is ahead", async () => {
    const db = openDb(":memory:");
    const team = (code: string) => ({ code, name: code, sourceId: code });
    const DATE = "2026-12-26";
    db.insert(games)
      .values({
        id: "g",
        league: "NHL",
        date: DATE,
        startTime: "2026-12-27T00:00:00Z",
        status: "scheduled",
        home: team("BUF"),
        away: team("NJD"),
        sourceId: "g",
      })
      .run();
    for (const subject of ["Jesper Bratt", "Not Listed"])
      db.insert(plays)
        .values({
          id: subject,
          date: DATE,
          gameId: "g",
          league: "NHL",
          kind: "prop",
          subject,
          team: "NJD",
          stat: "points",
          side: "Under",
          line: 0.5,
          lineSource: "estimated",
          signal: 80,
          model: 0.6,
          log: [],
          windows: [],
        })
        .run();
    const cfg = loadConfig({});
    const o = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: "Betway" };
    let asked = 0;
    const at = (now: string): Pick<ScanDeps, "espnLines" | "espnProps" | "odds" | "now"> => ({
      odds: null,
      espnLines: async () => [],
      now: () => new Date(now),
      espnProps: async () => {
        asked++;
        return [{ player: "Jesper Bratt", team: "NJD", stat: "points", line: 0.5, over: 235, under: -330 }];
      },
    });

    await closeSoonGames(db, cfg, at("2026-12-26T18:00:00Z"), "manual");
    expect(asked).toBe(0); // no bet is waiting for a price

    pickFromPlay(db, "Jesper Bratt", o);
    await closeSoonGames(db, cfg, at("2026-12-27T00:30:00Z"), "manual");
    expect(asked).toBe(0); // live prices aren't yours
    const before = getBoard(db, DATE, o).plays.map((p) => [p.id, p.line, p.signal, p.rank, p.price]);

    await closeSoonGames(db, cfg, at("2026-12-26T18:10:00Z"), "manual");
    expect(db.select().from(picks).get()).toMatchObject({ odds: -330, book: "draftkings" });
    expect(getBoard(db, DATE, o).plays.map((p) => [p.id, p.line, p.signal, p.rank, p.price])).toEqual(before);
    // a player missing from the feed isn't called "Not listed"
    expect(
      db
        .select()
        .from(bookChecks)
        .all()
        .map((c) => c.playId),
    ).toEqual(["Jesper Bratt"]);
  });
});
