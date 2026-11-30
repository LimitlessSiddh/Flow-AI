import type { PlaySummary } from "./api.js";

/** Flow Signal at or above this is a Hot play. Same cut as `tier`. */
export const HOT_SIGNAL = 80;

/** The counts in the Board page header. Pass the plays the board shows for that day. */
export interface BoardCounts {
  plays: number;
  hot: number;
  /** plays whose price beats Flow's chance by enough to call it a good price */
  goodPrice: number;
  starred: number;
  /** graded plays, pushes left out */
  hit: number;
  missed: number;
  /** waiting on a result */
  pending: number;
  /** hit ÷ (hit + missed); null before anything is graded */
  hitRate: number | null;
}

export function boardCounts(plays: PlaySummary[]): BoardCounts {
  let hot = 0;
  let goodPrice = 0;
  let starred = 0;
  let hit = 0;
  let missed = 0;
  let pending = 0;
  for (const p of plays) {
    if ((p.signal ?? 0) >= HOT_SIGNAL) hot++;
    if (p.valueLabel === "Good price") goodPrice++;
    if (p.saved) starred++;
    if (p.result?.push) continue;
    if (p.result?.won == null) pending++;
    else if (p.result.won) hit++;
    else missed++;
  }
  const decided = hit + missed;
  return {
    plays: plays.length,
    hot,
    goodPrice,
    starred,
    hit,
    missed,
    pending,
    hitRate: decided ? hit / decided : null,
  };
}

/** Wins and losses over the last `days` days up to and including `today` (ISO dates). */
export function recentRecord(
  byDay: { date: string; stats: { won: number; lost: number } }[],
  today: string,
  days = 7,
): { won: number; lost: number } {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  const from = d.toISOString().slice(0, 10);
  let won = 0;
  let lost = 0;
  for (const x of byDay)
    if (x.date >= from && x.date <= today) {
      won += x.stats.won;
      lost += x.stats.lost;
    }
  return { won, lost };
}

/** The counts in the Scorecard page header. */
export function scorecardCounts(r: {
  overall: { decided: number; pending: number };
  segments: { score: { verdict: string } }[];
  changes: { ready: boolean }[];
}): { graded: number; waiting: number; working: number; notWorking: number; changesReady: number } {
  return {
    graded: r.overall.decided,
    waiting: r.overall.pending,
    working: r.segments.filter((s) => s.score.verdict === "working").length,
    notWorking: r.segments.filter((s) => s.score.verdict === "not_working").length,
    changesReady: r.changes.filter((c) => c.ready).length,
  };
}
