import type { Board, BoardBook, BookOffer, PlayDetail, PlayPrice, PlaySummary } from "./api.js";
import { impliedFromAmerican } from "./odds.js";
import { boardRank } from "./rank.js";
import { betValue, flowEstimate, isSavedPriceReason, priceWatchReasons, valueLabel } from "./score.js";

/** What one sportsbook has for a play: its line, another line, nothing, or not looked at yet. */
export type BookState = "on" | "line" | "off" | "unchecked";

export const bookState = (offer: BookOffer | undefined): BookState => offer?.state ?? "unchecked";

/** Compare the line Flow rated with what a book lists for the same market and side. */
export function matchOffer(line: number | null, listed: { line: number | null; odds: number }[]): BookOffer {
  const same = listed.find((x) => x.line === line);
  if (same) return { state: "on", line: same.line, odds: same.odds };
  if (!listed.length) return { state: "off" };
  const near = [...listed].sort(
    (a, b) => Math.abs((a.line ?? 0) - (line ?? 0)) - Math.abs((b.line ?? 0) - (line ?? 0)),
  )[0]!;
  return { state: "line", line: near.line, odds: near.odds };
}

/**
 * A play as someone betting at `book` sees it. When the book has Flow's line, its price is the one Bet Value
 * uses, and Best first and the price warnings follow it, by the same rules as a price you type in. A price you
 * typed yourself always wins. The Flow Signal and Flow's own rating of the player never change here.
 */
export function playAtBook<T extends PlaySummary | PlayDetail>(
  p: T,
  book: BoardBook | undefined,
  startTime?: string,
  now = new Date(),
): T {
  if (!book) return p;
  const at = p.books?.[book.key];
  if (p.price?.origin === "manual" && p.price.book === book.key) return { ...p, at };
  if (at?.state !== "on") return { ...p, at, isPreferredBook: false };
  const price: PlayPrice = {
    book: book.key,
    bookTitle: book.title,
    odds: at.odds,
    line: at.line,
    retrievedAt: book.checkedAt ?? "",
    origin: "book",
    implied: impliedFromAmerican(at.odds),
  };
  const started = startTime != null && Date.parse(startTime) <= now.getTime();
  const checked = book.checkedAt ? Date.parse(book.checkedAt) : NaN;
  const priceAgeMinutes = startTime && checked ? (now.getTime() - checked) / 60000 : null;
  const value = betValue(p.model, at.odds);
  const out = {
    ...p,
    at,
    price,
    isPreferredBook: true,
    lineSource: "book" as const,
    estimate: flowEstimate(p.model, at.odds),
    value,
    valueLabel: value == null ? null : valueLabel(value),
    rank: boardRank({ signal: p.signal, odds: at.odds, lineSource: "book", kind: p.kind, side: p.side }),
    watch: [
      ...p.watch.filter((r) => !isSavedPriceReason(r)),
      ...priceWatchReasons({ odds: at.odds, priceAgeMinutes, started, signal: p.signal }),
    ],
  };
  if ("prices" in p) return { ...out, prices: [price, ...p.prices.filter((x) => x.book !== book.key)] };
  return out;
}

export function boardAtBook(board: Board, book: BoardBook | undefined, now = new Date()): Board {
  if (!book) return board;
  const start = new Map(board.games.map((g) => [g.id, g.startTime]));
  return { ...board, plays: board.plays.map((p) => playAtBook(p, book, start.get(p.gameId), now)) };
}
