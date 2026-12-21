import type { OddsFormat } from "./types.js";

/** Break-even probability implied by American odds (vig included). */
export function impliedFromAmerican(odds: number): number {
  assertAmerican(odds);
  return odds < 0 ? -odds / (-odds + 100) : 100 / (odds + 100);
}

export function americanToDecimal(odds: number): number {
  assertAmerican(odds);
  return odds < 0 ? 1 + 100 / -odds : 1 + odds / 100;
}

export function decimalToAmerican(decimal: number): number {
  if (!(decimal > 1)) throw new RangeError(`Decimal odds must be above 1, got ${decimal}`);
  return decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
}

/** Profit on a 1-unit stake if the bet wins. */
export function payoutPerUnit(odds: number): number {
  return americanToDecimal(odds) - 1;
}

export function formatOdds(odds: number, format: OddsFormat = "american"): string {
  if (format === "decimal") return americanToDecimal(odds).toFixed(2);
  return odds > 0 ? `+${odds}` : String(odds);
}

export interface ShopQuote {
  book: string;
  bookTitle: string;
  odds: number;
}

export interface ShopResult {
  best: ShopQuote;
  /** average implied probability at the other books; null when only one book has this line */
  othersImplied: number | null;
  books: number;
}

/**
 * How a play's price compares with every book offering the same line. `others` leaves out the book the play uses,
 * so a cheap price there can be measured against what the rest of the market thinks.
 */
export function shopPrice(used: ShopQuote, sameLine: ShopQuote[]): ShopResult {
  const all = [used, ...sameLine.filter((q) => q.book !== used.book)];
  const best = all.reduce((a, b) => (impliedFromAmerican(b.odds) < impliedFromAmerican(a.odds) ? b : a));
  const others = all.slice(1).map((q) => impliedFromAmerican(q.odds));
  return {
    best,
    othersImplied: others.length ? others.reduce((s, x) => s + x, 0) / others.length : null,
    books: all.length,
  };
}

/** Parse what a person types: "-115", "+105", "105", "1.87". */
export function parseOdds(input: string): number | null {
  const s = input.trim().replace(/\s+/g, "");
  if (!s) return null;
  if (/^[+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (Math.abs(n) < 100) return null;
    return n;
  }
  if (/^\d+(\.\d+)?$/.test(s)) {
    const d = Number(s);
    return d > 1 ? decimalToAmerican(d) : null;
  }
  return null;
}

function assertAmerican(odds: number) {
  if (!Number.isFinite(odds) || (odds > -100 && odds < 100)) {
    throw new RangeError(`American odds must be <= -100 or >= +100, got ${odds}`);
  }
}
