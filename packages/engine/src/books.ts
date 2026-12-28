import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { matchOffer, playAtBook, type BoardBook, type BookOffer, type PlayDetail } from "@flow/core";
import { findByName } from "@flow/data";
import {
  and,
  bookChecks,
  eq,
  games as gamesT,
  inArray,
  plays as playsT,
  prices as pricesT,
  type Db,
  type PriceRow,
} from "@flow/db";
import { z } from "zod";
import { MANUAL_BOOK } from "./ids.js";
import { fillPickPrices } from "./record/pickPrices.js";
import { loadWaiting } from "./waiting.js";

type CheckRow = typeof bookChecks.$inferSelect;

/** "BetMGM (CA - ON)" is just "BetMGM" to the person betting there. */
const shortTitle = (t: string) => t.replace(/\s*\(.*\)$/, "").replace(/^PROLINE$/, "Proline");

/** The books Flow asks for by default, named even before it has a price from them. */
const BOOK_NAMES: [string, string][] = [
  ["betmgm_ca_on", "BetMGM"],
  ["betrivers_ca_on", "BetRivers"],
  ["proline_ca_on", "Proline"],
  ["draftkings", "DraftKings"],
  ["fanduel", "FanDuel"],
];

/** Names for the book keys Flow has seen ("betmgm_ca_on" is "BetMGM"). */
export function bookTitles(db: Db): Map<string, string> {
  const titles = new Map(BOOK_NAMES);
  for (const t of [pricesT, bookChecks])
    for (const r of db.selectDistinct({ book: t.book, title: t.bookTitle }).from(t).all())
      titles.set(r.book, shortTitle(r.title));
  return titles.set(MANUAL_BOOK, "Betway");
}

/** Every book's checks for these plays. */
export const checksFor = (db: Db, ids: string[]): CheckRow[] =>
  ids.length ? db.select().from(bookChecks).where(inArray(bookChecks.playId, ids)).all() : [];

/** What each book has for one play: Flow's own price pulls, then book checks, then a price you typed. */
export function offersFor(
  line: number | null,
  prices: PriceRow[],
  checks: CheckRow[],
): Record<string, BookOffer> {
  const out: Record<string, BookOffer> = {};
  for (const p of prices) if (p.origin !== "manual") out[p.book] = matchOffer(line, [p]);
  for (const c of checks) out[c.book] = matchOffer(line, c.listed);
  for (const p of prices) if (p.origin === "manual") out[p.book] = matchOffer(line, [p]);
  return out;
}

/** The day's books: yours first, even before it has been checked, then the rest in Flow's order. */
export function booksOn(
  prices: PriceRow[],
  checks: CheckRow[],
  o: { bookOrder: string[]; preferredBook: string },
): BoardBook[] {
  const books = new Map<string, BoardBook>();
  const see = (key: string, title: string, at: string) => {
    const b = books.get(key);
    if (!b) books.set(key, { key, title, checkedAt: at });
    else if (!b.checkedAt || at > b.checkedAt) b.checkedAt = at;
  };
  books.set(MANUAL_BOOK, { key: MANUAL_BOOK, title: o.preferredBook, checkedAt: null });
  for (const c of checks) see(c.book, c.bookTitle, c.checkedAt);
  for (const p of prices) if (p.origin === "api") see(p.book, shortTitle(p.bookTitle), p.retrievedAt);
  const rank = (k: string) => (o.bookOrder.includes(k) ? o.bookOrder.indexOf(k) : 100);
  return [...books.values()].sort(
    (a, b) => Number(b.key === MANUAL_BOOK) - Number(a.key === MANUAL_BOOK) || rank(a.key) - rank(b.key),
  );
}

/** The play at the price you'd get at your book, for saving a bet at the price you saw. */
export function atMyBook(db: Db, p: PlayDetail, o: { preferredBook: string; myBook?: string }): PlayDetail {
  const key = o.myBook ?? MANUAL_BOOK;
  const check = db
    .select()
    .from(bookChecks)
    .where(and(eq(bookChecks.playId, p.id), eq(bookChecks.book, key)))
    .get();
  const pull = p.prices.find((x) => x.book === key);
  const title = check?.bookTitle ?? pull?.bookTitle ?? o.preferredBook;
  return playAtBook(p, { key, title, checkedAt: check?.checkedAt ?? pull?.retrievedAt ?? null });
}

const American = z
  .number()
  .int()
  .refine((n) => Math.abs(n) >= 100, "Odds must be American, like -115");
/** One look at a book: which teams and stats it covered, and every line it had for them. */
export const BookCheckFile = z.object({
  book: z.string().regex(/^[a-z0-9_]+$/),
  title: z.string().min(2).max(40),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  league: z.enum(["NBA", "NFL", "NHL"]),
  checkedAt: z.iso.datetime(),
  teams: z.array(z.string()).min(1),
  stats: z.array(z.string()).min(1),
  offers: z.array(
    z.object({
      player: z.string().min(2),
      team: z.string(),
      stat: z.string(),
      line: z.number(),
      over: American.nullable(),
      under: American.nullable(),
    }),
  ),
  /** false when the source may be missing players: one it doesn't list stays "Not checked", not "Not listed" */
  complete: z.boolean().default(true),
});
export type BookCheck = z.infer<typeof BookCheckFile>;

/**
 * Save a look at a book. Only plays the check covered are touched, so a team whose page didn't load stays
 * "Not checked" and is never called "Not listed". Games that had started are skipped: those are live prices.
 * Bets you saved before this look, with no price, get theirs now.
 */
export function importBookCheck(db: Db, raw: unknown, bookOrder: string[] = [MANUAL_BOOK]) {
  const f = BookCheckFile.parse(raw);
  const started = new Set(
    db
      .select()
      .from(gamesT)
      .where(eq(gamesT.date, f.date))
      .all()
      .filter((g) => Date.parse(g.startTime) <= Date.parse(f.checkedAt))
      .map((g) => g.id),
  );
  const plays = db
    .select()
    .from(playsT)
    .where(and(eq(playsT.date, f.date), eq(playsT.league, f.league), eq(playsT.kind, "prop")))
    .all()
    .filter(
      (p) =>
        p.stat && f.stats.includes(p.stat) && p.team && f.teams.includes(p.team) && !started.has(p.gameId),
    );
  const count = { on: 0, line: 0, off: 0 };
  db.transaction((tx) => {
    for (const p of plays) {
      const rows = f.offers.filter((x) => x.team === p.team && x.stat === p.stat);
      const name = findByName(
        rows.map((x) => ({ name: x.player })),
        p.subject,
      )?.name;
      const listed = rows
        .filter((x) => x.player === name)
        .map((x) => ({ line: x.line, odds: p.side === "Over" ? x.over : x.under }))
        .filter((x): x is { line: number; odds: number } => x.odds != null);
      if (!listed.length && !f.complete) continue;
      count[matchOffer(p.line, listed).state]++;
      const row = {
        playId: p.id,
        date: f.date,
        book: f.book,
        bookTitle: f.title,
        listed,
        checkedAt: f.checkedAt,
      };
      const cur = tx
        .select()
        .from(bookChecks)
        .where(and(eq(bookChecks.playId, p.id), eq(bookChecks.book, f.book)))
        .get();
      if (cur && cur.checkedAt > f.checkedAt) continue; // an older file never replaces a newer look
      tx.insert(bookChecks)
        .values(row)
        .onConflictDoUpdate({ target: [bookChecks.playId, bookChecks.book], set: row })
        .run();
    }
  });
  const picksPriced = fillPickPrices(db, bookOrder, { date: f.date }).length;
  return { ...count, picksPriced, title: f.title, date: f.date };
}

/** Load every check file waiting in the folder. */
export const importWaitingChecks = (db: Db, dir: string, bookOrder?: string[]) =>
  loadWaiting(dir, (raw) => describeBookCheck(importBookCheck(db, raw, bookOrder)));

/**
 * Put the day's checks on the plays a scan just added, so a rescan doesn't leave them "Not checked". Reads the
 * files and leaves them in place. A check may only have covered the plays Flow had at the time, so a player it
 * doesn't mention stays "Not checked" here.
 */
export function reapplyBookChecks(db: Db, dir: string, date: string, bookOrder?: string[]) {
  if (!existsSync(dir)) return [];
  const checks = readdirSync(dir)
    .filter((n) => /\.json(\.done)?$/.test(n))
    .flatMap((n) => {
      try {
        const f = BookCheckFile.safeParse(JSON.parse(readFileSync(join(dir, n), "utf8")));
        return f.success && f.data.date === date ? [f.data] : [];
      } catch {
        return []; // the 10-minute job reports files it can't read
      }
    })
    .sort((a, b) => Date.parse(a.checkedAt) - Date.parse(b.checkedAt));
  for (const f of checks) importBookCheck(db, { ...f, complete: false }, bookOrder);
  return checks;
}

/** One line for the scan log: when your book was last checked today, or that it hasn't been. */
export function describeChecked(checks: BookCheck[], book: { key: string; title: string }, timezone: string) {
  const mine = checks.filter((c) => c.book === book.key);
  if (!mine.length) return null;
  const at = new Date(mine[mine.length - 1]!.checkedAt).toLocaleTimeString("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
  });
  return `${book.title} last checked at ${at} (${[...new Set(mine.map((c) => c.league))].join(", ")})`;
}

export const describeBookCheck = (r: ReturnType<typeof importBookCheck>) =>
  `${r.title} ${r.date}: ${r.on} plays at Flow's line, ${r.line} at another line, ${r.off} not listed${r.picksPriced ? `, ${r.picksPriced} of your bets priced` : ""}`;
