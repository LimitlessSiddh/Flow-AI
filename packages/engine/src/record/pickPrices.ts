import { betValue, flowEstimate } from "@flow/core";
import {
  and,
  bookChecks,
  eq,
  games as gamesT,
  isNull,
  picks as picksT,
  playHistory,
  prices as pricesT,
  type Db,
  type PickRow,
} from "@flow/db";
import { MANUAL_BOOK, pickMarketId } from "../ids.js";

/**
 * A bet's price can reach Flow after you save the bet: a sportsbook check, a price you type on the play, or the
 * closing price fetched before the start. So a pick saved without a price stays open for one, and every place
 * that saves prices calls `fillPickPrices`.
 */

/** Where a pick's price came from. `you` is never replaced, and covers a price you cleared on purpose. */
export type PriceFrom = "you" | "flow" | "close";

export interface SavedPrice {
  odds: number;
  book: string;
  from: Exclude<PriceFrom, "you">;
}

/** "DraftKings", "Draft Kings" or "BetMGM" as the key Flow files that book under. */
function bookKey(title: string, bookOrder: string[]): string {
  const name = title
    .replace(/\(.*\)/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return bookOrder.find((k) => k.split("_")[0] === name) ?? name;
}

/**
 * The best price Flow saved before the start for one market at exactly this line. Betway first. Then prices seen
 * while the bet was open, in your book order. Then closing prices. Null when no book had this line.
 */
export function savedPrice(
  db: Db,
  bet: Pick<PickRow, "line" | "startTime"> & { market: string },
  bookOrder: string[],
): SavedPrice | null {
  const beforeStart = (at: string | null) =>
    !bet.startTime || (at != null && Date.parse(at) < Date.parse(bet.startTime));
  const found: SavedPrice[] = [];

  for (const p of db.select().from(pricesT).where(eq(pricesT.playId, bet.market)).all())
    if (p.line === bet.line && (p.origin === "manual" || beforeStart(p.retrievedAt)))
      found.push({ odds: p.odds, book: p.book, from: "flow" });
  for (const c of db.select().from(bookChecks).where(eq(bookChecks.playId, bet.market)).all())
    for (const x of c.listed)
      if (x.line === bet.line && beforeStart(c.checkedAt))
        found.push({ odds: x.odds, book: c.book, from: "flow" });
  const h = db.select().from(playHistory).where(eq(playHistory.playId, bet.market)).get();
  if (h?.odds != null && h.book && h.line === bet.line)
    found.push({ odds: h.odds, book: h.book, from: "flow" });
  // a recovered close was read after the game, so it was never a price you could have had
  if (
    h?.closeOdds != null &&
    h.closeBook &&
    h.closeLine === bet.line &&
    h.closeSource !== "recovered" &&
    beforeStart(h.closeAt)
  )
    found.push({ odds: h.closeOdds, book: bookKey(h.closeBook, bookOrder), from: "close" });

  const rank = (p: SavedPrice) => {
    if (p.book === MANUAL_BOOK) return -1;
    const i = bookOrder.indexOf(p.book);
    return (p.from === "close" ? 1000 : 0) + (i >= 0 ? i : 100);
  };
  // the sort is stable, so within one book a typed or scanned price beats a later look
  return found.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export interface FilledPrice {
  id: string;
  date: string;
  subject: string;
  odds: number;
  book: string;
  from: SavedPrice["from"];
}

/**
 * Give every unpriced pick the price Flow has for it. Only fills blanks: a price already logged, a price you
 * cleared, the line and the result never change. Safe to run any number of times.
 */
export function fillPickPrices(
  db: Db,
  bookOrder: string[],
  q: { date?: string } = {},
  now = new Date(),
): FilledPrice[] {
  const open = db
    .select()
    .from(picksT)
    .where(and(isNull(picksT.odds), isNull(picksT.priceFrom), q.date ? eq(picksT.date, q.date) : undefined))
    .all();
  const out: FilledPrice[] = [];
  for (const p of open) {
    // game times move, so the schedule wins over the time saved with the pick
    const startTime =
      (p.gameId && db.select().from(gamesT).where(eq(gamesT.id, p.gameId)).get()?.startTime) || p.startTime;
    const price =
      savedPrice(db, { market: pickMarketId(p), line: p.line, startTime }, bookOrder) ??
      ownClose(p, bookOrder);
    if (!price) continue;
    db.update(picksT)
      .set({
        odds: price.odds,
        book: price.book,
        priceFrom: price.from,
        estimate: flowEstimate(p.model, price.odds),
        value: betValue(p.model, price.odds),
        updatedAt: now.toISOString(),
      })
      // checked again in the write, so a price typed meanwhile wins
      .where(and(eq(picksT.id, p.id), isNull(picksT.odds), isNull(picksT.priceFrom)))
      .run();
    out.push({ id: p.id, date: p.date, subject: p.subject, ...price });
  }
  return out;
}

/** The pick's own closing price, for a bet Flow had no play for. */
function ownClose(p: PickRow, bookOrder: string[]): SavedPrice | null {
  if (p.closeSource === "recovered" || p.closeOdds == null || !p.closeBook || p.closeLine !== p.line)
    return null;
  return { odds: p.closeOdds, book: bookKey(p.closeBook, bookOrder), from: "close" };
}
