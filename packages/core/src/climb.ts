/**
 * The climb: $10 to $1M, one parlay a day, in 13 levels. Every number on the page is worked out here from the saved
 * log, so nothing can drift from the bets behind it. All money is in whole cents.
 */

export interface ClimbLevel {
  /** the size of each parlay on this level */
  bet: number;
  /** the balance that finishes the level */
  reach: number;
  /** what to take out before starting the next one */
  cashOut: number;
}

export const CLIMB_START = 10_00;

const level = (bet: number, reach: number, cashOut: number): ClimbLevel => ({
  bet: bet * 100,
  reach: reach * 100,
  cashOut: cashOut * 100,
});

/** Agreed with Siddh on Dec 27, 2026. The last level ends where the balance plus every cash-out makes $1M. */
export const CLIMB_LEVELS: readonly ClimbLevel[] = [
  level(10, 200, 50),
  level(15, 275, 75),
  level(20, 400, 100),
  level(30, 1_250, 250),
  level(50, 2_500, 500),
  level(100, 5_000, 1_000),
  level(200, 10_000, 2_000),
  level(400, 20_000, 4_000),
  level(800, 40_000, 8_000),
  level(1_600, 80_000, 16_000),
  level(3_200, 160_000, 32_000),
  level(6_400, 320_000, 64_000),
  level(12_800, 872_025, 0),
];

/** Bets grow fast after this level, so it only ends once the results show the parlays are good enough. */
export const CLIMB_PROOF = { level: 4, bets: 100, hitRate: 0.27 } as const;

/** A usual 2 or 3 leg parlay pays about 4.5 times the bet. Only used to guess how many hits are left. */
const USUAL_PAYOUT = 4.5;

export type ClimbResult = "open" | "won" | "lost";

export interface ClimbBet {
  date: string;
  stake: number;
  /** everything that comes back on a win, the stake included */
  pays: number;
  result: ClimbResult;
  legs: string[];
  note: string | null;
}

/** One line of the log. `adjust` moves the balance to match the sportsbook, up or down. */
export type ClimbEntry = { id: number; date: string } & (
  | ({ type: "bet" } & ClimbBet)
  | { type: "cash"; level: number; amount: number }
  | { type: "drop"; level: number }
  | { type: "adjust"; amount: number }
);

/**
 * keep = same bet size · locked = level reached, results not proven yet · up = cash out and move up ·
 * down = half the level's money is gone · stop = can't cover the smallest bet · summit = $1M
 */
export type ClimbState = "keep" | "locked" | "up" | "down" | "stop" | "summit";

export interface ClimbPoint {
  date: string;
  /** balance plus everything cashed out */
  value: number;
  /** null = the balance was corrected by hand */
  result: Exclude<ClimbResult, "open"> | null;
}

export interface Climb {
  levels: readonly ClimbLevel[];
  start: number;
  /** 1 to 13 */
  level: number;
  state: ClimbState;
  balance: number;
  /** staked on open bets. Still counted in `balance` until the bet is settled. */
  riding: number;
  cashedOut: number;
  profit: number;
  settled: number;
  hits: number;
  /** how far through this level, 0 to 1 */
  levelProgress: number;
  /** how far up the mountain, 0 to 1 */
  progress: number;
  /** at this balance or less, go back a level. null on level 1. */
  dropAt: number | null;
  /** about how many hits finish the level */
  hitsAway: number;
  points: ClimbPoint[];
  /** newest first */
  entries: ClimbEntry[];
}

/** What a parlay pays per dollar bet, boosts included: 10 to 45 is 4.5. null until both amounts are real. */
export const payoutMultiple = (stake: number, pays: number) =>
  stake > 0 && pays > 0 ? Math.round((pays / stake) * 100) / 100 : null;

/** What a level starts with: the last level's finish line minus its cash-out. */
export const levelStart = (n: number) =>
  n <= 1 ? 0 : CLIMB_LEVELS[n - 2]!.reach - CLIMB_LEVELS[n - 2]!.cashOut;

const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** Work out the whole climb from its log. */
export function climbFrom(log: ClimbEntry[]): Climb {
  const entries = [...log].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  let level = 1;
  let balance = CLIMB_START;
  let riding = 0;
  let cashedOut = 0;
  let settled = 0;
  let hits = 0;
  const points: ClimbPoint[] = [];
  const mark = (date: string, result: ClimbPoint["result"]) =>
    points.push({ date, value: balance + cashedOut, result });

  for (const e of entries) {
    switch (e.type) {
      case "bet":
        if (e.result === "open") {
          riding += e.stake;
          break;
        }
        settled++;
        if (e.result === "won") hits++;
        balance += (e.result === "won" ? e.pays : 0) - e.stake;
        mark(e.date, e.result);
        break;
      case "cash":
        balance -= e.amount;
        cashedOut += e.amount;
        level = Math.min(CLIMB_LEVELS.length, e.level + 1);
        break;
      case "drop":
        level = Math.max(1, e.level - 1);
        break;
      case "adjust":
        balance += e.amount;
        mark(e.date, null);
    }
  }

  const { bet, reach } = CLIMB_LEVELS[level - 1]!;
  const from = levelStart(level);
  const dropAt = level > 1 ? from / 2 : null;
  const proven = settled >= CLIMB_PROOF.bets && hits / settled >= CLIMB_PROOF.hitRate;
  const state: ClimbState =
    balance >= reach
      ? level === CLIMB_LEVELS.length
        ? "summit"
        : level === CLIMB_PROOF.level && !proven
          ? "locked"
          : "up"
      : dropAt != null && balance <= dropAt
        ? "down"
        : balance < bet && !riding
          ? "stop"
          : "keep";
  const levelProgress = clamp((balance - from) / (reach - from), 0, 1);

  return {
    levels: CLIMB_LEVELS,
    start: CLIMB_START,
    level,
    state,
    balance,
    riding,
    cashedOut,
    profit: balance + cashedOut - CLIMB_START,
    settled,
    hits,
    levelProgress,
    progress: (level - 1 + levelProgress) / CLIMB_LEVELS.length,
    dropAt,
    hitsAway: Math.max(0, Math.ceil((reach - balance) / (bet * (USUAL_PAYOUT - 1)))),
    points,
    entries: entries.reverse(),
  };
}
