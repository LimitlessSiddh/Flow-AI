import { describe, expect, it } from "vitest";
import { MODEL_VERSION } from "@flow/core";
import { openDb, picks as picksT, playHistory } from "@flow/db";
import { getScorecard } from "./scorecard.js";

type H = typeof playHistory.$inferInsert;

/** n stored plays for one market type; the first `wins` win. */
function plays(prefix: string, n: number, wins: number, over: Partial<H>): H[] {
  return Array.from({ length: n }, (_, i) => ({
    playId: `${prefix}-${i}`,
    date: `2026-11-${String(10 + (i % 15)).padStart(2, "0")}`,
    gameId: `g-${prefix}-${i}`,
    league: "NHL",
    kind: "prop",
    subject: `Player ${i}`,
    stat: "shots",
    side: "Over",
    line: 2.5,
    lineSource: "book",
    startTime: "2026-11-28T00:00:00Z",
    signal: 82,
    model: 0.6,
    estimate: 0.56,
    value: 4,
    odds: -110,
    quality: 3,
    origin: "scan",
    modelVersion: MODEL_VERSION,
    firstSeenAt: "2026-11-27T12:00:00Z",
    snapshotAt: "2026-11-27T12:00:00Z",
    closeOdds: -125,
    closeLine: 2.5,
    outcome: i < wins ? "win" : "loss",
    ...over,
  }));
}

function seed() {
  const db = openDb(":memory:");
  db.insert(playHistory)
    .values([
      // NHL shots: 300 at -110, 186 wins (62%), price beat the close
      ...plays("sog", 300, 186, {}),
      // NBA rebounds: 120 at -110, 45 wins, price lost to the close
      ...plays("reb", 120, 45, { league: "NBA", stat: "rebounds", signal: 60, value: -1, closeOdds: -100 }),
      // estimated lines: graded but no price
      ...plays("est", 50, 25, {
        stat: "assists",
        lineSource: "estimated",
        odds: null,
        estimate: null,
        value: null,
      }),
      // an older model's plays never mix in
      ...plays("old", 80, 0, { modelVersion: "signal-v1+form0.5" }),
      // dropped from the board before the game: left out
      ...plays("off", 40, 0, { onBoard: false }),
    ])
    .run();
  return db;
}

describe("Scorecard", () => {
  it("scores every group of the current model's plays", () => {
    const db = seed();
    const s = getScorecard(db, { view: "all", from: null, to: "2026-11-30" });
    expect(s.version).toBe(MODEL_VERSION);
    expect(s.versions).toEqual([
      { version: MODEL_VERSION, plays: 470 },
      { version: "signal-v1+form0.5", plays: 80 },
    ]);
    expect(s.overall).toMatchObject({ plays: 470, decided: 470, priced: 420 });
    expect(s.stage).toBe("building");

    const seg = (id: string) => s.segments.find((x) => x.id === id)!;
    expect(seg("stat:NHL:shots")).toMatchObject({
      label: "Shots on goal",
      sub: "NHL",
      name: "NHL shots on goal",
    });
    expect(seg("stat:NHL:shots").score.verdict).toBe("working");
    expect(seg("stat:NBA:rebounds").score.verdict).toBe("not_working");
    expect(seg("stat:NHL:assists").score.verdict).toBe("too_few");
    expect(seg("tier:Hot")).toMatchObject({ label: "Hot", sub: "80 and up" });
    expect(s.segments.filter((x) => x.group === "league").map((x) => x.label)).toEqual(["NHL", "NBA"]);

    // the losing group is offered for hiding, as a trial (under 150 priced plays)
    const hide = s.changes.find((c) => c.kind === "hide_group" && c.target === "stat:NBA:rebounds");
    expect(hide).toMatchObject({ ready: false, needed: 30 });
    // sport and bet type totals are never offered for hiding
    expect(s.changes.some((c) => c.target?.startsWith("league:") || c.target?.startsWith("kind:"))).toBe(
      false,
    );
    expect(s.closeWeeks.reduce((a, w) => a + w.n, 0)).toBe(420);
  });

  it("filters by sport, dates and model version", () => {
    const db = seed();
    expect(getScorecard(db, { view: "all", from: null, to: "2026-11-30", league: "NBA" }).overall.plays).toBe(
      120,
    );
    expect(
      getScorecard(db, { view: "all", from: "2026-11-20", to: "2026-11-30" }).overall.plays,
    ).toBeLessThan(470);
    const old = getScorecard(db, { view: "all", from: null, to: "2026-11-30", version: "signal-v1+form0.5" });
    expect(old.overall).toMatchObject({ plays: 80, won: 0 });
  });

  it("scores your bets, including bets logged without a Flow play", () => {
    const db = seed();
    db.insert(picksT)
      .values([
        {
          id: "p1",
          date: "2026-11-27",
          league: "NHL",
          kind: "prop",
          subject: "McDavid",
          stat: "shots",
          side: "Under",
          line: 3.5,
          odds: 110,
          source: "manual",
          modelVersion: null,
          outcome: "win",
        },
        {
          id: "p2",
          date: "2026-11-27",
          league: "NBA",
          kind: "moneyline",
          subject: "NYK",
          side: "NYK",
          odds: -150,
          source: "board",
          modelVersion: MODEL_VERSION,
          estimate: 0.62,
          outcome: "loss",
        },
        {
          id: "p3",
          date: "2026-11-27",
          league: "NBA",
          kind: "moneyline",
          subject: "BOS",
          side: "BOS",
          odds: -150,
          source: "board",
          modelVersion: "signal-v1+form0.5",
          outcome: "win",
        },
      ])
      .run();
    const s = getScorecard(db, { view: "picks", from: null, to: "2026-11-30" });
    expect(s.overall).toMatchObject({ plays: 2, won: 1, lost: 1 });
    expect(s.stage).toBe("too_early");
    expect(s.overall.recent.map((r) => r.market)).toContain("McDavid · Shots on goal Under 3.5");
  });

  it("is empty with no data", () => {
    const s = getScorecard(openDb(":memory:"), { view: "all", from: null, to: "2026-11-30" });
    expect(s).toMatchObject({ version: MODEL_VERSION, versions: [], segments: [], changes: [], range: null });
  });
});
