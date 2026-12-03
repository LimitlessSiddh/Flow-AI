/**
 * Rating rule, from Siddh's own results: Overs on players rated under 80 in their video game tend to miss,
 * and so do Unders on players rated 80 or more. Plays that break it stay off the board.
 * A player the game doesn't rate (e.g. an NBA player outside 2K's Top 100) counts as under 80.
 * It only uses the published overall, never Flow's numbers, and it never changes a score.
 */
export const RATING_CUTOFF = 80;

export interface RatingRuleInput {
  /** "Over", "Under" or "Yes" (a yes/no prop like anytime touchdown reads as an Over) */
  side: string;
  /** the player's overall, or null when the game doesn't rate them */
  overall: number | null;
  /** e.g. "NBA 2K27" */
  game?: string | null;
}

export interface RatingRuleBreak {
  kind: "over-low" | "under-high";
  /** plain words for the board, e.g. "Over on a player rated 76 in NBA 2K27, under 80." */
  reason: string;
}

const isOver = (side: string) => side === "Over" || side === "Yes";

/** null when the play is fine under the rule; otherwise why it breaks it. */
export function ratingRuleBreak(p: RatingRuleInput, cutoff = RATING_CUTOFF): RatingRuleBreak | null {
  const game = p.game ?? "the video game";
  if (isOver(p.side) && (p.overall == null || p.overall < cutoff)) {
    const side = p.side === "Yes" ? "Yes" : "Over";
    return {
      kind: "over-low",
      reason:
        p.overall == null
          ? `${side} on a player ${game} doesn't rate, which counts as under ${cutoff}.`
          : `${side} on a player rated ${p.overall} in ${game}, under ${cutoff}.`,
    };
  }
  if (p.side === "Under" && p.overall != null && p.overall >= cutoff)
    return {
      kind: "under-high",
      reason: `Under on a player rated ${p.overall} in ${game}, ${cutoff} or higher.`,
    };
  return null;
}

/**
 * Hit-streak override, from Siddh (Dec 2): a play that cleared its line in each of the player's last 4 games
 * shows even when it breaks the rating rule, whatever the overall and whichever side.
 * The streak is checked against today's line, so a line that moved the hard way has to earn it again.
 */
export const STREAK_OVERRIDE = 4;

/** Why a play that breaks the rating rule still shows, or null when the override doesn't apply. */
export function streakOverride(
  streak: number,
  broke: RatingRuleBreak | null,
  n = STREAK_OVERRIDE,
): string | null {
  if (!broke || streak < n) return null;
  return `Hit ${streak} straight, so it's on the board even though it breaks your rating rule. ${broke.reason}`;
}

export interface RatingRuleRow {
  side: string;
  overall: number | null;
  outcome: "win" | "loss" | "push" | "void";
}

export interface RatingRuleBucket {
  label: string;
  /** true for the two groups the rule keeps off the board */
  ruledOut: boolean;
  wins: number;
  losses: number;
  /** wins / (wins + losses); null with nothing graded */
  hitRate: number | null;
}

/** Graded player props split four ways (Over/Under × under 80/80+), to check the rating rule against results. */
export function ratingRuleSplit(rows: RatingRuleRow[], cutoff = RATING_CUTOFF): RatingRuleBucket[] {
  const groups = [
    { label: `Over, under ${cutoff}`, over: true, high: false },
    { label: `Over, ${cutoff}+`, over: true, high: true },
    { label: `Under, under ${cutoff}`, over: false, high: false },
    { label: `Under, ${cutoff}+`, over: false, high: true },
  ];
  return groups.map((g) => {
    const mine = rows.filter(
      (r) =>
        (r.side === "Under" ? !g.over : isOver(r.side) && g.over) &&
        (r.overall != null && r.overall >= cutoff) === g.high,
    );
    const wins = mine.filter((r) => r.outcome === "win").length;
    const losses = mine.filter((r) => r.outcome === "loss").length;
    return {
      label: g.label,
      ruledOut: g.over !== g.high,
      wins,
      losses,
      hitRate: wins + losses ? wins / (wins + losses) : null,
    };
  });
}
