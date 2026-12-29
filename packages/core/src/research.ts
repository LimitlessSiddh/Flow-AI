import { profitUnits, type Outcome } from "./record.js";

/** Where a claim stands. Set by the rule written down before the test, never by AI. */
export type ResearchVerdict = "testing" | "works" | "promising" | "no_edge" | "idea";

/** Return in percent, which is also dollars won or lost per $100 bet. */
export interface MoneyRow {
  label: string;
  value: number;
  /** the 95% range, when the study worked one out */
  low?: number;
  high?: number;
  /** how many bets are behind the number */
  n?: number;
  /** the group the claim is about; the others are there to compare */
  main?: boolean;
}

/** The shape is picked by the question: how many wins, how much money, or which of two is better. */
export type ResearchVisual =
  | { kind: "hundred"; base: { label: string; value: number }; now: { label: string; value: number } }
  | { kind: "money"; rows: MoneyRow[] }
  | { kind: "signal"; axis: string; rows: MoneyRow[] }
  | {
      kind: "pairs";
      /** win = win rate in percent; error = prediction error, shown as how far it beats a coin flip */
      unit: "win" | "error";
      a: string;
      b: string;
      gapLabel: string;
      rows: { label: string; a: number; b: number; luck?: boolean }[];
    };

/** The one drawing that settles (or doesn't settle) the claim. */
export interface Proof {
  title: string;
  how: string;
  visual: ResearchVisual;
  note?: string;
}

export interface ResearchRead {
  sample: string;
  effect: string;
  luck: "real" | "maybe" | "unchecked";
}

/** The small meter in the list: how far the result sits from zero. A running test shows its progress instead. */
export interface ResearchMini {
  kind: "edge";
  value: number;
}

export interface ResearchUpdate {
  /** set on notes added in the app, so they can be taken back */
  id?: number;
  date: string;
  who: "you" | "flow";
  text: string;
  /** the update that settled or changed the verdict */
  key?: boolean;
}

/** A running paper test, counted from graded results on every read. */
export interface ResearchProgress {
  won: number;
  lost: number;
  /** won + lost; pushes and voids don't count */
  done: number;
  waiting: number;
  /** dollars won or lost per $100 bet, over the bets that had a price */
  per100: number | null;
  /** enough bets to rule the claim out */
  stop: number;
  /** enough bets to prove it */
  full: number;
}

export interface Research {
  id: string;
  claim: string;
  sport: string;
  verdict: ResearchVerdict;
  /** id of the project this test belongs to */
  project?: string;
  /** the test proved a profit, not just a better guess */
  profitable?: boolean;
  /** one line for the list */
  finding: string;
  /** two or three sentences for the post */
  answer: string;
  headline: { value: string; label: string; tone?: "pos" | "neg" };
  mini?: ResearchMini;
  started: string;
  progress?: ResearchProgress;
  read?: ResearchRead;
  proof?: Proof;
  support: string[];
  against: string[];
  table?: { head: string[]; rows: string[][]; note?: string };
  changed: string;
  test: { label: string; value: string }[];
  next?: string;
  report?: { label: string; url: string };
  updates: ResearchUpdate[];
}

/** Error of a 50/50 guess. Flow's error is measured the same way, so the two can be compared. */
const COIN_FLIP_ERROR = Math.LN2;
/** How much sharper than a coin flip a prediction error is, in percent. */
export const betterThanCoinFlip = (error: number) => (100 * (COIN_FLIP_ERROR - error)) / COIN_FLIP_ERROR;

/** Where a paper test stands, from the graded result of every bet logged for it. */
export function paperProgress(
  bets: { outcome: Outcome | null; odds: number | null }[],
  target: { stop: number; full: number },
): ResearchProgress {
  const won = bets.filter((b) => b.outcome === "win").length;
  const lost = bets.filter((b) => b.outcome === "loss").length;
  const units = bets
    .filter((b) => b.outcome === "win" || b.outcome === "loss")
    .map((b) => profitUnits(b.outcome!, b.odds))
    .filter((u) => u != null);
  return {
    won,
    lost,
    done: won + lost,
    waiting: bets.filter((b) => b.outcome == null).length,
    per100: units.length ? (100 * units.reduce((a, b) => a + b, 0)) / units.length : null,
    ...target,
  };
}
