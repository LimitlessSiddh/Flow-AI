import { MODEL_VERSION } from "@flow/core";
import { jobRuns, openDb, playHistory, type Db, type NewHistory } from "@flow/db";
import { describe, expect, it } from "vitest";
import { describeReportCard, reportCard, reportCardBanner, runReportCard } from "./reportCard.js";

const TZ = "America/Toronto";
const YESTERDAY = "2026-12-22";
const MORNING = new Date("2026-12-23T13:00:00Z");

function add(db: Db, n: number, make: (i: number) => Partial<NewHistory>) {
  const start = db.select().from(playHistory).all().length;
  for (let i = 0; i < n; i++)
    db.insert(playHistory)
      .values({
        playId: `p${start + i}`,
        date: YESTERDAY,
        gameId: `g${i % 29}`,
        league: "NBA",
        kind: "prop",
        subject: `Player ${i}`,
        stat: "points",
        side: "Over",
        line: 20.5,
        lineSource: "estimated",
        startTime: "2026-12-23T00:00:00Z",
        signal: 60,
        model: 0.6,
        chance: 0.6,
        quality: 1,
        origin: "scan",
        modelVersion: MODEL_VERSION,
        firstSeenAt: "",
        snapshotAt: "",
        outcome: i % 10 < 6 ? "win" : "loss",
        ...make(i),
      })
      .run();
}

describe("Report card", () => {
  it("scores the day and stays quiet when the chances are honest", () => {
    const db = openDb(":memory:");
    add(db, 300, () => ({}));
    const r = reportCard(db, YESTERDAY);
    expect(r.day).toMatchObject({ won: 180, lost: 120 });
    expect(r.alarms).toEqual([]);
    expect(reportCardBanner(r)).toBe("Yesterday 180-120 (60.0%). No alarms.");
  });

  it("alarms when the new chance is worse than the old one and too confident", () => {
    const db = openDb(":memory:");
    add(db, 300, () => ({ chance: 0.9 }));
    const r = reportCard(db, YESTERDAY);
    expect(r.propChance!.high).toBeLessThan(0);
    expect(r.alarms).toHaveLength(2);
    expect(describeReportCard(r)).toContain("30.0 points less often than Flow said");
  });

  it("alarms on too many voids, but only for the live version", () => {
    const db = openDb(":memory:");
    const voids = (i: number) => (i % 5 === 0 ? { outcome: "void" } : {});
    add(db, 300, (i) => ({ ...voids(i), modelVersion: "old" }));
    expect(reportCard(db, YESTERDAY).alarms).toEqual([]);
    add(db, 300, voids);
    expect(reportCard(db, YESTERDAY).alarms.join()).toMatch(/20\.0% of this week's props never counted/);
  });

  it("says nothing on a small sample", () => {
    const db = openDb(":memory:");
    add(db, 50, () => ({ chance: 0.9 }));
    expect(reportCard(db, YESTERDAY).alarms).toEqual([]);
  });

  it("compares Flow's price with the best one", () => {
    const db = openDb(":memory:");
    add(db, 100, (i) => ({
      odds: -110,
      bestOdds: 100,
      othersImplied: 0.55,
      outcome: i % 2 ? "win" : "loss",
    }));
    const s = reportCard(db, YESTERDAY).shopping!;
    expect(s.best).toBeCloseTo(0);
    expect(s.used).toBeLessThan(0);
    expect(s.cheap!.n).toBe(100);
  });

  it("waits until last night is graded, then runs once a day", () => {
    const db = openDb(":memory:");
    add(db, 20, (i) => (i < 10 ? { outcome: null } : {}));
    expect(runReportCard(db, TZ, MORNING)).toBeNull();
    db.update(playHistory).set({ outcome: "win" }).run();
    expect(runReportCard(db, TZ, MORNING)?.day.won).toBe(20);
    expect(runReportCard(db, TZ, new Date(MORNING.getTime() + 3_600_000))).toBeNull();
    expect(db.select().from(jobRuns).all()).toHaveLength(1);
    expect(runReportCard(db, TZ, new Date(MORNING.getTime() + 86_400_000))).not.toBeNull();
  });
});
