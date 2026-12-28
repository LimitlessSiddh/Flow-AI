import { daysUntilReset, GAME_LINE_CREDITS, heldCredits, LEAGUES, localDate, localHour } from "@flow/core";
import type { OddsApi } from "@flow/data";
import { desc, eq, isNotNull, scans, settings, type Db } from "@flow/db";
import type { Config } from "./config.js";

type CreditConfig = Pick<Config, "oddsMinCredits" | "oddsResetDay" | "timezone">;

const CREDITS_KEY = "odds_credits_remaining";
/** When a scan last paid for prices. */
const BOUGHT_KEY = "odds_scan_bought_at";

/** The newest credit count the database has seen, from a scan or a closing-price run. null = never seen. */
export function lastSeenCredits(db: Db): number | null {
  const saved = db.select().from(settings).where(eq(settings.key, CREDITS_KEY)).get();
  const scan = db
    .select({ n: scans.oddsCreditsRemaining, at: scans.startedAt })
    .from(scans)
    .where(isNotNull(scans.oddsCreditsRemaining)) // a failed scan saves no count; skip it
    .orderBy(desc(scans.startedAt))
    .limit(1)
    .get();
  const seen = [
    saved ? (JSON.parse(saved.value) as { n: number; at: string }) : null,
    scan?.n != null ? { n: scan.n, at: scan.at } : null,
  ].filter((x) => x != null);
  // the newest count wins (credits go back up when the month resets)
  return seen.sort((a, b) => b.at.localeCompare(a.at))[0]?.n ?? null;
}

/** Odds API credits left. A fresh process hasn't called the API yet, so it uses the last count the database saw. */
export function creditsLeft(db: Db, odds: Pick<OddsApi, "credits">): number | null {
  return odds.credits.remaining ?? lastSeenCredits(db);
}

export function saveCredits(db: Db, n: number, now: Date) {
  const value = JSON.stringify({ n, at: now.toISOString() });
  db.insert(settings)
    .values({ key: CREDITS_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

export function creditMonth(cfg: CreditConfig, now: Date) {
  return {
    daysLeft: daysUntilReset(localDate(now, cfg.timezone), cfg.oddsResetDay),
    leagues: LEAGUES.length,
    reserve: cfg.oddsMinCredits,
  };
}

/** Credits set aside for the mornings still to come; rescans and closing prices can't spend them. */
export const creditsHeld = (cfg: CreditConfig, now: Date) => heldCredits(creditMonth(cfg, now));

/**
 * May this scan buy game lines? The first scan of the day always may: its credits were held for it. A rescan may
 * only spend what isn't held for later mornings. It goes by the database's count: the app can stay open for days, and
 * its own count misses what the Mac's scheduled jobs spent.
 */
export function mayBuyGameLines(db: Db, cfg: CreditConfig, now: Date, leagues: number): boolean {
  const today = localDate(now, cfg.timezone);
  // A scan that bought nothing can still save a credit count (the app keeps its count for days), so go by when a
  // scan last really bought. Databases from before that note existed fall back to the last scan with a count.
  const bought = db.select().from(settings).where(eq(settings.key, BOUGHT_KEY)).get()?.value;
  const lastAt =
    bought ??
    db
      .select({ at: scans.startedAt })
      .from(scans)
      .where(isNotNull(scans.oddsCreditsRemaining))
      .orderBy(desc(scans.startedAt))
      .limit(1)
      .get()?.at;
  const boughtToday = lastAt != null && localDate(new Date(lastAt), cfg.timezone) === today;
  if (!boughtToday) return true;
  const left = lastSeenCredits(db);
  return left == null || left - leagues * GAME_LINE_CREDITS >= creditsHeld(cfg, now);
}

/** The scheduled morning scan's hour. Credits for today are kept for it. */
export const MORNING_SCAN_HOUR = 9;
/** A scan this soon after the last one that paid for prices reuses those prices. */
export const REPEAT_SCAN_HOURS = 3;
/** Below this many credits, scans say so (Dec 28 2026: 46 left with 4 days to go). */
export const LOW_CREDITS = 60;

export type CreditHold = "early" | "repeat";

/**
 * Should this scan keep its hands off the Odds API? Dec 28 2026 review: scans at 12:36 AM and 1:20 AM took the
 * day's share, so the 9 AM scan got no prop prices. Before 9 AM a scan builds the board from free sources and
 * leaves today's credits for the morning scan. Within 3 hours of a scan that paid, a scan reuses its prices.
 * null = it may spend as usual.
 */
export function creditHold(db: Db, cfg: Pick<Config, "timezone">, now: Date): CreditHold | null {
  if (localHour(now, cfg.timezone) < MORNING_SCAN_HOUR) return "early";
  const last = db.select().from(settings).where(eq(settings.key, BOUGHT_KEY)).get()?.value;
  if (last && now.getTime() - Date.parse(last) < REPEAT_SCAN_HOURS * 3_600_000) return "repeat";
  return null;
}

/** Note that a scan just paid for prices, so the next few hours of rescans reuse them. */
export function markScanBought(db: Db, now: Date) {
  const value = now.toISOString();
  db.insert(settings)
    .values({ key: BOUGHT_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
}

export const CREDIT_HOLD_TEXT: Record<CreditHold, string> = {
  early:
    "Before 9 AM, so this scan keeps today's Odds API credits for the morning scan and reuses saved prices",
  repeat: `Prices were bought less than ${REPEAT_SCAN_HOURS} hours ago, so this scan reuses them and spends no Odds API credits`,
};
