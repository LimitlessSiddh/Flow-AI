import {
  estimatedLineChance,
  estimateLine,
  LINE_RULES,
  mean,
  MIN_ROLE_MINUTES,
  modelProbability,
  overChance,
  propFeatures,
  propFitGroup,
  summarizeForm,
  type League,
  type PropFeatures,
  type PropWeights,
} from "@flow/core";
import { mapLimit, type LeagueSource, type PlayerGame, type StatKey } from "@flow/data";
import { playHistory, plays as playsT, isNotNull, type Db } from "@flow/db";
import { propStats } from "../estimate.js";

/**
 * Fits the prop chance (packages/core/src/propmodel.ts) and checks it the honest way: every prediction in the
 * check is made with weights fit only on earlier dates. `pnpm fit-props` prints the result. It changes nothing.
 */
export interface PlayerSeason {
  league: League;
  position?: string;
  /** oldest first, this season only */
  games: PlayerGame[];
}

export interface PropSample {
  group: string;
  date: string;
  f: PropFeatures;
  over: boolean;
  /** true at the line Flow would have put on the board */
  atFlowLine: boolean;
  /** what the formula before this one said for the Over */
  before: number;
}

/** Stat feeds can return last season for a player who hasn't played yet; a season never starts before August. */
const seasonStart = (today: string) => {
  const year = Number(today.slice(0, 4));
  return `${today.slice(5) >= "08-01" ? year : year - 1}-08-01`;
};

/** Every player Flow has put on the board, with his games this season. Free sources, cached for 3 hours. */
export async function loadSeasons(
  db: Db,
  sources: Record<League, LeagueSource>,
  today: string,
): Promise<{ players: PlayerSeason[]; failed: number }> {
  const positions = new Map(
    db
      .select({ id: playsT.subjectId, position: playsT.position })
      .from(playsT)
      .where(isNotNull(playsT.position))
      .all()
      .map((r) => [r.id, r.position]),
  );
  const ids = db
    .selectDistinct({ league: playHistory.league, id: playHistory.subjectId })
    .from(playHistory)
    .where(isNotNull(playHistory.subjectId))
    .all();
  let failed = 0;
  const players = await mapLimit(ids, 6, async (r): Promise<PlayerSeason | null> => {
    const league = r.league as League;
    const position = positions.get(r.id) ?? undefined;
    try {
      const games = await sources[league].playerLog(
        { id: r.id!, name: "", team: "", position, league },
        today,
      );
      return { league, position, games: games.filter((g) => g.date >= seasonStart(today)) };
    } catch {
      failed++;
      return null;
    }
  });
  return { players: players.filter((p) => p != null), failed };
}

/** Also learn one step either side of Flow's line, since a book's line is often a little different. */
const LINE_STEP: Partial<Record<StatKey, number>> = { recYds: 8, rushYds: 8, passYds: 20 };

const step = (lg: League, stat: StatKey) => LINE_STEP[stat] ?? (lg === "NBA" && stat === "points" ? 3 : 1);

/** One sample per past game and line, using only games played before it. */
export function propSamples(players: PlayerSeason[]): PropSample[] {
  const out: PropSample[] = [];
  for (const { league, position, games } of players) {
    const minRole = MIN_ROLE_MINUTES[league];
    for (const stat of propStats(league, position)) {
      const rule = LINE_RULES[league][stat];
      if (!rule) continue;
      const played = games.filter((g) => g.stats[stat] != null);
      const all = played.map((g) => g.stats[stat]!);
      for (let i = 8; i < all.length; i++) {
        if (minRole != null) {
          const mins = played
            .slice(Math.max(0, i - 10), i)
            .map((g) => g.minutes)
            .filter((m): m is number => m != null);
          if (mins.length < 5 || mean(mins) < minRole) continue;
        }
        const values = all.slice(0, i);
        const flowLine = estimateLine(values, rule);
        if (flowLine == null) continue;
        const s = step(league, stat);
        const lines = rule.fixed != null ? [flowLine] : [flowLine - s, flowLine, flowLine + s];
        const log = values.slice(-20).map((value) => ({ date: "", value }));
        for (const line of lines) {
          const f = line >= 0.5 ? propFeatures(values, line) : null;
          if (!f) continue;
          out.push({
            group: propFitGroup(league, stat),
            date: played[i]!.date,
            f,
            over: all[i]! > line,
            atFlowLine: line === flowLine,
            before: estimatedLineChance(modelProbability(summarizeForm(log, line, "Over")), "Over") ?? 0.5,
          });
        }
      }
    }
  }
  return out;
}

/** Shrinks weights slightly toward 0, so a stat with few games can't fit noise. */
const RIDGE = 3;

/** Logistic regression by Newton's method: three numbers, so it settles in a handful of steps. */
export function fitPropWeights(samples: Pick<PropSample, "f" | "over">[]): PropWeights {
  let w = [0, 0, 0];
  for (let iter = 0; iter < 25; iter++) {
    const grad = [0, -RIDGE * w[1]!, -RIDGE * w[2]!];
    const hess = [
      [1e-9, 0, 0],
      [0, RIDGE, 0],
      [0, 0, RIDGE],
    ];
    for (const s of samples) {
      const x = [1, s.f.rate, s.f.distance];
      const p = overChance(s.f, { base: w[0]!, rate: w[1]!, distance: w[2]! });
      for (let a = 0; a < 3; a++) {
        grad[a]! += x[a]! * ((s.over ? 1 : 0) - p);
        for (let b = 0; b < 3; b++) hess[a]![b]! += p * (1 - p) * x[a]! * x[b]!;
      }
    }
    const move = solve3(hess, grad);
    w = w.map((v, i) => v + move[i]!);
    if (Math.max(...move.map(Math.abs)) < 1e-8) break;
  }
  return { base: w[0]!, rate: w[1]!, distance: w[2]! };
}

function solve3(m: number[][], v: number[]): number[] {
  const a = m.map((row, i) => [...row, v[i]!]);
  for (let c = 0; c < 3; c++) {
    const pivot = [0, 1, 2].slice(c).reduce((p, r) => (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!) ? r : p), c);
    [a[c], a[pivot]] = [a[pivot]!, a[c]!];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const k = a[r]![c]! / a[c]![c]!;
      for (let j = c; j < 4; j++) a[r]![j]! -= k * a[c]![j]!;
    }
  }
  return a.map((row, i) => row[3]! / row[i]!);
}

export const groupBy = <T>(xs: T[], key: (x: T) => string): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const list = m.get(k);
    if (list) list.push(x);
    else m.set(k, [x]);
  }
  return m;
};

/** Average log loss: how far off the chances were, with confident misses costing most. Lower is better. */
export function logLoss(rows: { chance: number; won: boolean }[]): number {
  let s = 0;
  for (const r of rows) {
    const p = Math.min(0.99, Math.max(0.01, r.chance));
    s -= Math.log(r.won ? p : 1 - p);
  }
  return s / rows.length;
}

/** Fewer earlier samples than this and a group isn't checked yet. */
const MIN_TRAIN = 150;

export interface PropFitReport {
  weights: Record<string, PropWeights>;
  /** games before `from` are only learned from; the rest are predicted a week at a time */
  from: string;
  groups: { group: string; n: number; before: number; after: number }[];
  overall: { n: number; before: number; after: number };
  /** what the new chance said against what happened, on unseen games */
  honesty: { said: number; hit: number; n: number }[];
}

export function fitProps(samples: PropSample[], from: string, blockDays = 7): PropFitReport {
  const byGroup = groupBy(samples, (s) => s.group);
  const checked: { group: string; before: number; after: number; over: boolean }[] = [];
  const weights: Record<string, PropWeights> = {};
  for (const [group, all] of byGroup) {
    weights[group] = fitPropWeights(all);
    const later = all.filter((s) => s.date >= from && s.atFlowLine);
    const block = (d: string) =>
      String(Math.floor((Date.parse(d) - Date.parse(from)) / 86_400_000 / blockDays));
    for (const rows of groupBy(later, (s) => block(s.date)).values()) {
      const blockNo = Number(block(rows[0]!.date));
      const start = new Date(Date.parse(from) + blockNo * blockDays * 86_400_000).toISOString().slice(0, 10);
      const train = all.filter((s) => s.date < start);
      if (train.length < MIN_TRAIN) continue;
      const w = fitPropWeights(train);
      for (const s of rows)
        checked.push({ group, before: s.before, after: overChance(s.f, w), over: s.over });
    }
  }
  const score = (rows: typeof checked) => ({
    n: rows.length,
    before: logLoss(rows.map((r) => ({ chance: r.before, won: r.over }))),
    after: logLoss(rows.map((r) => ({ chance: r.after, won: r.over }))),
  });
  return {
    weights,
    from,
    groups: [...groupBy(checked, (r) => r.group)].map(([group, rows]) => ({ group, ...score(rows) })),
    overall: score(checked),
    honesty: [...groupBy(checked, (r) => String(Math.min(7, Math.floor(r.after * 10))))]
      .map(([, rows]) => ({
        said: mean(rows.map((r) => r.after)),
        hit: rows.filter((r) => r.over).length / rows.length,
        n: rows.length,
      }))
      .sort((a, b) => a.said - b.said),
  };
}

export function describePropFit(r: PropFitReport): string {
  const row = (g: { n: number; before: number; after: number }, name: string) =>
    `  ${name.padEnd(16)} ${String(g.n).padStart(6)} games   before ${g.before.toFixed(4)}   now ${g.after.toFixed(4)}   ${g.after < g.before ? "better" : "worse"}`;
  const f = (x: number) => x.toFixed(3);
  return [
    `Prop chance check: games from ${r.from} on, each predicted from earlier games only (lower is better)`,
    row(r.overall, "All"),
    ...r.groups.sort((a, b) => a.group.localeCompare(b.group)).map((g) => row(g, g.group)),
    "",
    "Are the chances honest? (said vs hit, Overs)",
    ...r.honesty.map(
      (h) => `  said ${(h.said * 100).toFixed(1)}%  hit ${(h.hit * 100).toFixed(1)}%  (${h.n})`,
    ),
    "",
    "Weights fit on everything (copy into PROP_WEIGHTS only if the check above is better):",
    ...Object.entries(r.weights)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([g, w]) => `  "${g}": { base: ${f(w.base)}, rate: ${f(w.rate)}, distance: ${f(w.distance)} },`),
  ].join("\n");
}
