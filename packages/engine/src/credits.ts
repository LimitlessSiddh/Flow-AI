import { daysUntilReset, GAME_LINE_CREDITS, heldCredits, LEAGUES, localDate } from "@flow/core";
import type { OddsApi } from "@flow/data";
import { desc, eq, isNotNull, scans, settings, type Db } from "@flow/db";
import type { Config } from "./config.js";

type CreditConfig = Pick<Config, "oddsMinCredits" | "oddsResetDay" | "timezone">;

const CREDITS_KEY = "odds_credits_remaining";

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
  const boughtToday = db
    .select({ at: scans.startedAt })
    .from(scans)
    .where(isNotNull(scans.oddsCreditsRemaining))
    .orderBy(desc(scans.startedAt))
    .limit(1)
    .all()
    .some((s) => localDate(new Date(s.at), cfg.timezone) === today);
  if (!boughtToday) return true;
  const left = lastSeenCredits(db);
  return left == null || left - leagues * GAME_LINE_CREDITS >= creditsHeld(cfg, now);
}
