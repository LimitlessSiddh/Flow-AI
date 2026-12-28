import { climbLog, openDb } from "@flow/db";
import { describe, expect, it } from "vitest";
import {
  addClimbBet,
  ClimbBetSchema,
  correctClimbBalance,
  getClimb,
  moveClimb,
  removeClimbEntry,
  settleClimbBet,
  updateClimbBet,
} from "./climb.js";

const today = "2026-12-28";
const bet = (over: object = {}) =>
  ClimbBetSchema.parse({
    date: today,
    stake: 10_00,
    pays: 45_00,
    result: "open",
    legs: ["Demo Skater under 0.5 points", "Demo Wing under 1.5 shots"],
    ...over,
  });

describe("climb log", () => {
  it("saves a parlay with its legs, then settles, edits and removes it", () => {
    const db = openDb(":memory:");
    const id = addClimbBet(db, bet(), today);
    expect(getClimb(db)).toMatchObject({ balance: 10_00, riding: 10_00 });
    expect(settleClimbBet(db, id, { result: "won" })).toBe(true);
    expect(getClimb(db)).toMatchObject({ balance: 45_00, riding: 0 });
    expect(updateClimbBet(db, id, bet({ pays: 62_50, result: "won", note: " boosted " }), today)).toBe(true);
    expect(getClimb(db).entries[0]).toEqual({
      id,
      type: "bet",
      date: today,
      stake: 10_00,
      pays: 62_50,
      result: "won",
      legs: ["Demo Skater under 0.5 points", "Demo Wing under 1.5 shots"],
      note: "boosted",
    });
    expect(removeClimbEntry(db, id)).toBe(true);
    expect(removeClimbEntry(db, id)).toBe(false);
    expect(settleClimbBet(db, id, { result: "won" })).toBe(false);
    expect(getClimb(db).entries).toEqual([]);
  });

  it("saves a parlay as one bet, however many legs it has", () => {
    const db = openDb(":memory:");
    for (const n of [2, 3, 5])
      addClimbBet(
        db,
        bet({ result: "lost", legs: Array.from({ length: n }, (_, i) => `Leg ${i + 1}`) }),
        today,
      );
    const c = getClimb(db);
    expect(c.settled).toBe(3);
    expect(c.entries.map((e) => e.type === "bet" && e.legs.length)).toEqual([5, 3, 2]);
  });

  it("refuses a bet from the future, without legs, or that pays less than it cost", () => {
    const db = openDb(":memory:");
    expect(() => addClimbBet(db, bet({ date: "2026-12-29" }), today)).toThrow("today or an earlier day");
    expect(() => bet({ legs: [] })).toThrow("at least one leg");
    expect(() => bet({ pays: 10_00 })).toThrow("more than the bet");
    expect(() => bet({ stake: 10.5 })).toThrow();
    const lost = addClimbBet(db, bet({ pays: 0, result: "lost" }), today);
    expect(() => settleClimbBet(db, lost, { result: "won" })).toThrow("type what it pays");
  });

  it("changes level only when the balance calls for it, and undoes the newest change first", () => {
    const db = openDb(":memory:");
    expect(() => moveClimb(db, { to: "up" }, today)).toThrow("isn't finished");
    addClimbBet(db, bet({ pays: 200_00, result: "won" }), today);
    expect(() => moveClimb(db, { to: "down" }, today)).toThrow("no need");
    const up = moveClimb(db, { to: "up" }, today);
    expect(() => moveClimb(db, { to: "up" }, today)).toThrow();
    addClimbBet(db, bet({ stake: 75_00, pays: 0, result: "lost" }), today);
    const down = moveClimb(db, { to: "down" }, today);
    expect(getClimb(db)).toMatchObject({ level: 1, balance: 75_00, cashedOut: 50_00 });
    expect(() => removeClimbEntry(db, up)).toThrow("newest level change");
    expect(removeClimbEntry(db, down)).toBe(true);
    expect(removeClimbEntry(db, up)).toBe(true);
    expect(getClimb(db)).toMatchObject({ level: 1, balance: 125_00, cashedOut: 0 });
  });

  it("matches the sportsbook's balance, with an open bet still counting later", () => {
    const db = openDb(":memory:");
    correctClimbBalance(db, { balance: 50_00 }, today);
    const id = addClimbBet(db, bet(), today);
    // the sportsbook shows $38: $10 is on the open bet and $2 went somewhere else
    correctClimbBalance(db, { balance: 38_00 }, today);
    expect(getClimb(db)).toMatchObject({ balance: 48_00, riding: 10_00 });
    expect(correctClimbBalance(db, { balance: 38_00 }, today)).toBeNull();
    settleClimbBet(db, id, { result: "won" });
    expect(getClimb(db).balance).toBe(38_00 + 45_00);
  });

  it("the database itself refuses half a bet", () => {
    const db = openDb(":memory:");
    expect(() => db.insert(climbLog).values({ type: "bet", date: today }).run()).toThrow();
    expect(() => db.insert(climbLog).values({ type: "cash", date: today, level: 1 }).run()).toThrow();
  });
});
