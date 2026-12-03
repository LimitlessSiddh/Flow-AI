import { summarizeForm, stdev } from "./form.js";
import { MARGIN_SD, normCdf, TOTAL_SD } from "./matchup.js";
import { blendSignal, flowSignal, modelProbability } from "./score.js";
import type { FormSummary, GameValue, League } from "./types.js";

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Inverse standard normal CDF (Acklam's rational approximation, accurate to about 1e-9). */
export function normInv(p: number): number {
  const q0 = clamp(p, 1e-9, 1 - 1e-9);
  const a = [
    -39.69683028665376, 220.9460984245205, -275.928510446969, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ];
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572,
  ];
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
    2.938163982698783,
  ];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (q0 < lo) {
    const q = Math.sqrt(-2 * Math.log(q0));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (q0 > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - q0));
    return (
      -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  const q = q0 - 0.5;
  const r = q * q;
  return (
    ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
    (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
  );
}

/** The board play Flow judged: its line, chance and stored form. */
export interface BoardPlayForm {
  league: League;
  kind: "prop" | "moneyline" | "spread" | "total";
  side: string;
  line: number | null;
  model: number | null;
  log: GameValue[]; // the last games the play stored, oldest first
  seasonGames: number | null;
  seasonAvg: number | null;
  seasonRate: number | null; // share of season games that cleared the board line
}

/**
 * Flow's numbers for the same market at another line, e.g. Over 19.5 points when the board judged Over 22.5.
 *
 * Props: the last games are counted exactly at the new line. The play only keeps the last 10 games, so the
 * season clear rate is moved to the new line with a normal curve fit to those games. Then the usual model.
 * Team markets (spread, total): Flow's matchup model is a normal curve around a predicted margin or total.
 * The board chance gives that prediction back, and the chance is read off at the new line.
 *
 * Returns null when there's nothing to work from. Same line: the board's own numbers.
 */
export function chanceAtLine(
  play: BoardPlayForm,
  line: number,
  boardSignal: number | null,
): { model: number | null; signal: number | null } | null {
  if (play.kind === "moneyline" || play.line == null) return null;
  if (line === play.line) return { model: play.model, signal: boardSignal };
  const side = play.kind === "spread" ? "Over" : play.side === "Under" ? "Under" : "Over";
  // spread logs are margins: covering +4.5 means a margin over -4.5
  const cmp = (l: number) => (play.kind === "spread" ? -l : l);
  const form = shiftedForm(play, cmp(play.line), cmp(line), side);

  let model: number | null;
  if (play.kind === "spread" || play.kind === "total") {
    model = play.model == null ? null : teamChanceAtLine(play, line);
  } else {
    model = form ? modelProbability(form) : null;
  }
  const signal = form ? blendSignal(flowSignal(form, cmp(line), side), model) : null;
  if (model == null && signal == null) return null;
  return { model, signal };
}

function teamChanceAtLine(play: BoardPlayForm, line: number): number {
  const p = clamp(play.model!, 0.03, 0.97);
  let next: number;
  if (play.kind === "spread") {
    const sd = MARGIN_SD[play.league];
    const pred = sd * normInv(p) - play.line!; // chance = Φ((pred + points) / sd)
    next = normCdf((pred + line) / sd);
  } else {
    const sd = TOTAL_SD[play.league];
    const over = play.side === "Under" ? 1 - p : p;
    const pred = play.line! + sd * normInv(over); // over = 1 - Φ((line - pred) / sd)
    const overNext = 1 - normCdf((line - pred) / sd);
    next = play.side === "Under" ? 1 - overNext : overNext;
  }
  return clamp(next, 0.03, 0.97);
}

/** Form at the new line: recent windows counted exactly, the season rate moved along a normal curve. */
function shiftedForm(
  play: BoardPlayForm,
  fromCmp: number,
  toCmp: number,
  side: "Over" | "Under",
): FormSummary | null {
  const recent = summarizeForm(play.log, toCmp, side);
  const played = play.log.map((g) => g.value).filter((v): v is number => v != null);
  if (!played.length || play.seasonGames == null || play.seasonRate == null) return null;
  const sd = Math.max(stdev(played), 0.5);
  const dir = side === "Under" ? -1 : 1;
  const rate = normCdf(normInv(clamp(play.seasonRate, 0.02, 0.98)) + (dir * (fromCmp - toCmp)) / sd);
  return {
    ...recent,
    season: { games: play.seasonGames, avg: play.seasonAvg ?? recent.season.avg, rate, sd },
  };
}
