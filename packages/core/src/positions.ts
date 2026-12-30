import type { League } from "./types.js";

/**
 * Player positions the way a bettor says them. The sources send codes (NHL "L" and "R", ESPN "PG" or "G"), so
 * each group lists the codes that belong to it. Only positions Flow rates props for: NHL goalies aren't scanned.
 */
export interface PositionGroup {
  key: string;
  label: string;
  codes: readonly string[];
}

export const POSITION_GROUPS: Record<League, readonly PositionGroup[]> = {
  NHL: [
    { key: "C", label: "Center", codes: ["C"] },
    { key: "W", label: "Winger", codes: ["L", "R", "LW", "RW", "W"] },
    { key: "D", label: "Defense", codes: ["D", "LD", "RD"] },
  ],
  NBA: [
    { key: "G", label: "Guard", codes: ["G", "PG", "SG"] },
    { key: "F", label: "Forward", codes: ["F", "SF", "PF"] },
    { key: "C", label: "Center", codes: ["C"] },
  ],
  NFL: [
    { key: "QB", label: "Quarterback", codes: ["QB"] },
    { key: "RB", label: "Running back", codes: ["RB"] },
    { key: "WR", label: "Wide receiver", codes: ["WR"] },
    { key: "TE", label: "Tight end", codes: ["TE"] },
  ],
};

/** The group for a position Flow has no group for, or doesn't know. Never guessed from the player's stats. */
export const UNKNOWN_POSITION = "unknown";

/** Which group a saved position code belongs to. */
export const positionGroup = (league: string, code: string | null | undefined): string =>
  POSITION_GROUPS[league as League]?.find((g) => g.codes.includes(code?.trim().toUpperCase() ?? ""))?.key ??
  UNKNOWN_POSITION;
