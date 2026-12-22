import { describe, expect, it } from "vitest";
import type { Player } from "../types.js";
import { findInjury, parseEspnInjuries, ruledOut } from "./injuries.js";

// Trimmed from ESPN's real feed on Dec 22 2026. The athlete has no id field, only links.
const entry = (id: string, name: string, pos: string, status: string, returnDate?: string) => ({
  status,
  athlete: {
    displayName: name,
    links: [{ href: `https://www.espn.com/nba/player/_/id/${id}/x` }],
    position: { abbreviation: pos },
  },
  ...(returnDate ? { details: { returnDate } } : {}),
});
const feed = (team: string, ...injuries: object[]) =>
  parseEspnInjuries({ injuries: [{ id: "1", displayName: team, injuries }] });
const nhl = (id: string, name: string, position: string): Player => ({
  id: `nhl:${id}`,
  name,
  team: "VAN",
  position,
  league: "NHL",
});

describe("ESPN injury list", () => {
  it("reads the player id from the profile link and skips healthy NFL players", () => {
    const list = feed("Dallas Mavericks", entry("6442", "Kyrie Irving", "G", "Out", "2026-12-26"), entry("7", "Healthy Guy", "WR", "Active"));
    expect(list).toEqual([
      { playerId: "espn:6442", name: "Kyrie Irving", team: "Dallas Mavericks", position: "G", status: "Out", returnDate: "2026-12-26" },
    ]);
  });

  it("only rules a player out when they're due back after the game", () => {
    const out = (status: string, returnDate?: string) => ruledOut({ name: "x", team: "y", status, returnDate }, "2026-12-22");
    expect(out("Out", "2026-12-23")).toBe(true);
    expect(out("Injured Reserve", "2027-01-20")).toBe(true);
    expect(out("Out", "2026-12-22")).toBe(false);
    expect(out("Out")).toBe(false);
    expect(out("Day-To-Day", "2026-12-30")).toBe(false);
  });

  it("matches NBA and NFL players by id, so a namesake isn't ruled out", () => {
    const list = feed("Cleveland Browns", entry("5150249", "Justin Jefferson", "LB", "Out", "2026-12-30"));
    const wr: Player = { id: "espn:4262921", name: "Justin Jefferson", team: "MIN", league: "NFL" };
    expect(findInjury(list, wr, "Minnesota Vikings", [wr])).toBeUndefined();
  });

  it("matches NHL players by team, name and position", () => {
    const center = nhl("1", "Elias Pettersson", "C");
    const dman = nhl("2", "Elias Pettersson", "D");
    const roster = [center, dman];
    const list = feed("Vancouver Canucks", entry("9", "Elias Pettersson", "D", "Injured Reserve", "2027-01-20"));
    expect(findInjury(list, dman, "Canucks", roster)).toBeDefined();
    expect(findInjury(list, center, "Canucks", roster)).toBeUndefined();
    expect(findInjury(list, dman, "Calgary Flames", roster)).toBeUndefined();
  });
});
