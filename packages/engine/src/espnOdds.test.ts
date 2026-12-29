import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "@flow/data";
import { espnClosingLines, parseEspnClose, parseEspnOdds } from "./espnOdds.js";
import { playId } from "./ids.js";

describe("parseEspnOdds", () => {
  it("reads the newer close / open layout", () => {
    const l = parseEspnOdds({
      spread: -1.5,
      overUnder: 6.5,
      homeTeamOdds: { favorite: true },
      awayTeamOdds: { favorite: false },
      moneyline: { home: { close: { odds: "-165" } }, away: { close: { odds: "+140" } } },
      pointSpread: {
        home: { close: { line: "-1.5", odds: "+170" } },
        away: { close: { line: "+1.5", odds: "-205" } },
      },
      total: {
        over: { close: { line: "o6.5", odds: "EVEN" } },
        under: { open: { line: "u6.5", odds: "-120" } },
      },
    });
    expect(l).toEqual({
      homeMoneyline: -165,
      awayMoneyline: 140,
      spread: -1.5,
      homeSpreadOdds: 170,
      awaySpreadOdds: -205,
      total: 6.5,
      overOdds: 100,
      underOdds: -120,
    });
  });

  it("reads the older flat layout", () => {
    const l = parseEspnOdds({
      spread: -6.5,
      overUnder: 224.5,
      homeTeamOdds: { moneyLine: -250, spreadOdds: -110 },
      awayTeamOdds: { moneyLine: 205, spreadOdds: -110 },
      overOdds: -112,
      underOdds: -108,
    });
    expect(l.homeMoneyline).toBe(-250);
    expect(l.spread).toBe(-6.5);
    expect(l.awaySpreadOdds).toBe(-110);
    expect(l.overOdds).toBe(-112);
  });

  it("never guesses a missing price", () => {
    const l = parseEspnOdds({ spread: -1.5, overUnder: 6.5, homeTeamOdds: {}, awayTeamOdds: {} });
    expect(l.spread).toBe(-1.5);
    expect(l.homeSpreadOdds).toBeNull();
    expect(l.awaySpreadOdds).toBeNull();
    expect(l.overOdds).toBeNull();
  });
});

const pickcenter = [
  { provider: { id: "200", name: "Live Odds" }, moneyline: { home: { close: { odds: "-900" } } } },
  {
    provider: { id: "100", name: "DraftKings" },
    spread: -9.5,
    moneyline: {
      home: { open: { odds: "-150" }, close: { odds: "-165" } },
      away: { open: { odds: "+130" } },
    },
    pointSpread: {
      home: { close: { line: "-3.5", odds: "-110" } },
      away: { close: { line: "+3.5", odds: "-110" } },
    },
    total: {
      over: { close: { line: "o223.5", odds: "-108" } },
      under: { close: { line: "u223.5", odds: "-112" } },
    },
  },
];

describe("parseEspnClose", () => {
  it("reads DraftKings' close, never the in-game line or an opening price", () => {
    expect(parseEspnClose(pickcenter)).toEqual({
      homeMoneyline: -165,
      awayMoneyline: null,
      spread: -3.5,
      homeSpreadOdds: -110,
      awaySpreadOdds: -110,
      total: 223.5,
      overOdds: -108,
      underOdds: -112,
    });
  });

  it("gives nothing when there's no close", () => {
    expect(parseEspnClose(pickcenter.slice(0, 1))).toBeNull();
    expect(
      parseEspnClose([
        { provider: { id: "100" }, spread: -3, moneyline: { home: { open: { odds: "-150" } } } },
      ]),
    ).toBeNull();
    expect(parseEspnClose(undefined)).toBeNull();
  });
});

describe("espnClosingLines", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("matches games by team name and keeps the rest when one game fails", async () => {
    const event = (id: string, home: string, away: string) => ({
      id,
      competitions: [
        {
          competitors: [
            { homeAway: "home", team: { displayName: home } },
            { homeAway: "away", team: { displayName: away } },
          ],
        },
      ],
    });
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = String(url);
      const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200 });
      if (u.includes("/scoreboard"))
        return json({
          events: [
            event("1", "Boston Bruins", "New York Rangers"),
            event("2", "Dallas Stars", "Utah Mammoth"),
            event("3", "Not Ours", "At All"),
          ],
        });
      if (u.includes("event=1")) return json({ pickcenter });
      return new Response("no", { status: 404 });
    });
    const g = (id: string, home: string, away: string) =>
      ({
        id,
        league: "NHL",
        home: { code: `${id}H`, name: home },
        away: { code: `${id}A`, name: away },
      }) as Game;
    const q = await espnClosingLines("NHL", "2026-12-20", [
      g("a", "Boston Bruins", "New York Rangers"),
      g("b", "Dallas Stars", "Utah Mammoth"),
    ]);
    expect(q).toHaveLength(5);
    expect(q.every((x) => x.gameId === "a" && x.bookTitle === "DraftKings")).toBe(true);
    expect(q.find((x) => x.kind === "spread" && x.side === "aA")).toMatchObject({ line: 3.5, odds: -110 });
  });
});

describe("playId", () => {
  it("keeps the same team code apart across leagues", () => {
    const base = { date: "2026-11-27", kind: "spread", subject: "DAL", side: "DAL" };
    expect(playId({ ...base, league: "NBA" })).not.toBe(playId({ ...base, league: "NHL" }));
  });
});
