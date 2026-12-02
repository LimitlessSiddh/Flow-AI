import type { League } from "@flow/core";
import type { GameRating } from "@flow/data";
import { openDb } from "@flow/db";
import { describe, expect, it } from "vitest";
import { ratingFor, refreshRatings } from "./ratings.js";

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
});
