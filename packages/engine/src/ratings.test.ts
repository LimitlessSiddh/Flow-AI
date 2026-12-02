import type { League } from "@flow/core";
import type { GameRating } from "@flow/data";
import { openDb } from "@flow/db";
import { describe, expect, it } from "vitest";
import { importRatings, ratingFor, refreshRatings, type RatingsFile } from "./ratings.js";

const r = (league: League, name: string, team: string, overall: number, game = "NBA 2K27"): GameRating => ({
  league,
  game,
  name,
  team,
  position: null,
  overall,
  source: "test",
});
// enough filler to pass the "page looks broken" guard
const filler = (league: League, n: number, game?: string) =>
  Array.from({ length: n }, (_, i) => r(league, `Filler Player${i}`, "Nowhere Fillers", 60, game));

const NBA = [
  r("NBA", "R.J. Barrett", "Toronto Raptors", 83),
  r("NBA", "Cameron Johnson", "Denver Nuggets", 80),
  r("NBA", "Jalen Williams", "Oklahoma City Thunder", 88),
  r("NBA", "Jalen Williams", "Phoenix Suns", 70),
  r("NBA", "Nikola Jokić", "Denver Nuggets", 98),
  r("NBA", "Los Clippers Guy", "Los Angeles Clippers", 75),
  ...filler("NBA", 200),
];
const fetchOk = async (lg: League) =>
  lg === "NBA" ? NBA : filler(lg, 600, lg === "NFL" ? "Madden NFL 27" : "NHL 27");
const t0 = new Date("2026-12-02T12:00:00Z");

describe("video game ratings", () => {
  it("saves every league and matches names written differently", async () => {
    const db = openDb(":memory:");
    const res = await refreshRatings(db, fetchOk, { now: () => t0 });
    expect(res.map((x) => [x.league, x.status])).toEqual([
      ["NBA", "updated"],
      ["NFL", "updated"],
      ["NHL", "updated"],
    ]);
    expect(ratingFor(db, "NBA", "RJ Barrett", "Toronto Raptors")?.overall).toBe(83);
    expect(ratingFor(db, "NBA", "Nikola Jokic", null)).toMatchObject({ overall: 98, game: "NBA 2K27" });
    // short first name, same team
    expect(ratingFor(db, "NBA", "Cam Johnson", "Denver Nuggets")?.overall).toBe(80);
    // two players share a name: the team decides, and with no team there's no guess
    expect(ratingFor(db, "NBA", "Jalen Williams", "Oklahoma City Thunder")?.overall).toBe(88);
    expect(ratingFor(db, "NBA", "Jalen Williams", "Phoenix Suns")?.overall).toBe(70);
    expect(ratingFor(db, "NBA", "Jalen Williams", null)).toBeNull();
    // "LA Clippers" on ESPN, "Los Angeles Clippers" on 2kratings
    expect(ratingFor(db, "NBA", "Los Clippers Guy", "LA Clippers")?.overall).toBe(75);
    expect(ratingFor(db, "NBA", "Somebody Unknown", "Toronto Raptors")).toBeNull();
    // leagues stay apart
    expect(ratingFor(db, "NFL", "RJ Barrett", null)).toBeNull();
  });

  it("skips a fresh league and keeps old ratings when a source breaks", async () => {
    const db = openDb(":memory:");
    await refreshRatings(db, fetchOk, { now: () => t0 });
    const later = new Date(t0.getTime() + 24 * 3600_000);
    const fresh = await refreshRatings(db, fetchOk, { now: () => later, leagues: ["NBA"] });
    expect(fresh[0]).toMatchObject({ status: "fresh", count: NBA.length });

    const broken = async () => [r("NBA", "Only One", "Toronto Raptors", 70)];
    const res = await refreshRatings(db, broken, { force: true, leagues: ["NBA"] });
    expect(res[0]?.status).toBe("failed");
    expect(ratingFor(db, "NBA", "RJ Barrett", "Toronto Raptors")?.overall).toBe(83);

    const down = async () => {
      throw new Error("HTTP 503");
    };
    expect((await refreshRatings(db, down, { force: true, leagues: ["NHL"] }))[0]).toMatchObject({
      status: "failed",
      error: "HTTP 503",
    });
  });

  it("imports full rosters next to the Top 100, and the scan's refresh keeps them", async () => {
    const db = openDb(":memory:");
    // the scan's source: 2K's Top 100 (source "test" here)
    await refreshRatings(db, fetchOk, { now: () => t0, leagues: ["NBA"] });
    const file: RatingsFile = {
      league: "NBA",
      game: "NBA 2K27",
      source: "2kratings.com",
      readAt: "2026-12-02T13:00:00Z",
      players: [
        ["Klay Thompson", "Miami Heat", "SG", 80],
        ["R.J. Barrett", "Toronto Raptors", "SG", 84],
        ...Array.from({ length: 320 }, (_, i): [string, string, null, number] => [
          `Bench ${i}`,
          "Utah Jazz",
          null,
          70,
        ]),
      ],
    };
    expect(importRatings(db, file)).toBe(322);
    expect(ratingFor(db, "NBA", "Klay Thompson", "Miami Heat")).toMatchObject({
      overall: 80,
      source: "2kratings.com",
    });
    // a player in both: the newer read wins (the import is newer here)
    expect(ratingFor(db, "NBA", "RJ Barrett", "Toronto Raptors")?.overall).toBe(84);

    // a later scan refresh replaces only its own source
    const later = new Date("2026-12-09T12:00:00Z");
    await refreshRatings(db, fetchOk, { now: () => later, leagues: ["NBA"], force: true });
    expect(ratingFor(db, "NBA", "Klay Thompson", "Miami Heat")?.overall).toBe(80);
    expect(ratingFor(db, "NBA", "RJ Barrett", "Toronto Raptors")?.overall).toBe(83);

    // a short or broken file never wipes what's there
    expect(() => importRatings(db, { ...file, players: file.players.slice(0, 5) })).toThrow(/Only 5 players/);
    expect(ratingFor(db, "NBA", "Klay Thompson", "Miami Heat")?.overall).toBe(80);
  });

  it("fills NHL depth players from last season, but EA's current game always wins", async () => {
    const db = openDb(":memory:");
    const ea = async (lg: League) =>
      lg === "NHL"
        ? [r("NHL", "Adam Fox", "New York Rangers", 89, "NHL 27"), ...filler("NHL", 120, "NHL 27")]
        : [];
    await refreshRatings(db, ea, { now: () => t0, leagues: ["NHL"] });
    const players: RatingsFile["players"] = [
      ["Adam Fox", "New York Rangers", "D", 91],
      ["Will Cuylle", "New York Rangers", "L", 85],
      ["Matt Rempe", "New York Rangers", "C", 77],
      ["Nicholas Robertson", "Pittsburgh Penguins", "L", 81],
      ["Zack Bolduc", "Montreal Canadiens", "R", 79],
      ...Array.from({ length: 300 }, (_, i): [string, string, null, number] => [
        `Depth ${i}`,
        "Utah Mammoth",
        null,
        70,
      ]),
    ];
    importRatings(db, {
      league: "NHL",
      game: "NHL 26",
      source: "nhlratings.net",
      readAt: "2026-12-02T14:00:00Z",
      players,
    });
    // in both: the NHL 27 number, even though the import is newer
    expect(ratingFor(db, "NHL", "Adam Fox", "New York Rangers")).toMatchObject({
      overall: 89,
      game: "NHL 27",
    });
    // only in last season's list: filled in, labelled with that game
    expect(ratingFor(db, "NHL", "Will Cuylle", "New York Rangers")).toMatchObject({
      overall: 85,
      game: "NHL 26",
    });
    expect(ratingFor(db, "NHL", "Matt Rempe", "New York Rangers")?.overall).toBe(77);
    // nicknames on one side, full names on the other
    expect(ratingFor(db, "NHL", "Nick Robertson", "Pittsburgh Penguins")?.overall).toBe(81);
    expect(ratingFor(db, "NHL", "Zachary Bolduc", "Montreal Canadiens")?.overall).toBe(79);
    // a nickname never jumps teams
    expect(ratingFor(db, "NHL", "Nick Robertson", "New York Rangers")).toBeNull();
    // an import doesn't count as the scan's refresh, so EA is still checked on schedule
    const later = new Date(t0.getTime() + 80 * 3600_000);
    expect((await refreshRatings(db, ea, { now: () => later, leagues: ["NHL"] }))[0]?.status).toBe("updated");
    // unknown sources are refused
    expect(() =>
      importRatings(db, { league: "NHL", game: "NHL 26", source: "somewhere", readAt: "", players }),
    ).toThrow(/sources/);
  });
});
