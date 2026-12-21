/** Statistics for judging one version of Flow's chances against another. Pure math, same answer every run. */

/** Average log loss: how far off the chances were, with confident misses costing most. Lower is better. */
export function logLoss(rows: { chance: number; won: boolean }[]): number {
  return rows.reduce((s, r) => s + lossOf(r.chance, r.won), 0) / rows.length;
}

const lossOf = (chance: number, won: boolean) => {
  const p = Math.min(0.99, Math.max(0.01, chance));
  return -Math.log(won ? p : 1 - p);
};

/** Average of a value per play with its 95% range, resampling whole games: plays in one game rise and fall together. */
export interface Estimate {
  n: number;
  mean: number;
  low: number;
  high: number;
}

const RESAMPLES = 1000;

export function gameRange(rows: { game: string; value: number }[]): Estimate | null {
  if (!rows.length) return null;
  const games = new Map<string, { sum: number; n: number }>();
  for (const r of rows) {
    const g = games.get(r.game) ?? { sum: 0, n: 0 };
    g.sum += r.value;
    g.n++;
    games.set(r.game, g);
  }
  const list = [...games.values()];
  const next = random();
  const means = Array.from({ length: RESAMPLES }, () => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const g = list[Math.floor(next() * list.length)]!;
      sum += g.sum;
      n += g.n;
    }
    return sum / n;
  }).sort((a, b) => a - b);
  return {
    n: rows.length,
    mean: rows.reduce((s, r) => s + r.value, 0) / rows.length,
    low: means[Math.floor(RESAMPLES * 0.025)]!,
    high: means[Math.floor(RESAMPLES * 0.975)]!,
  };
}

/** How much lower the challenger's error is than the current one's, on the same plays. Above zero is better. */
export function errorDrop(
  rows: { game: string; won: boolean; current: number; challenger: number }[],
): Estimate | null {
  return gameRange(
    rows.map((r) => ({ game: r.game, value: lossOf(r.current, r.won) - lossOf(r.challenger, r.won) })),
  );
}

/** Small seeded generator (mulberry32), so a report run twice prints the same range. */
function random(seed = 1) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
