import type { League } from "@flow/core";
import { normName, type Game, type Quote, type StatKey } from "@flow/data";
import {
  and,
  eq,
  games as gamesT,
  gte,
  inArray,
  isNull,
  lte,
  picks as picksT,
  playHistory,
  settings,
  type Db,
  type GameRow,
} from "@flow/db";
import type { Config } from "../config.js";
import { creditsHeld, creditsLeft, saveCredits } from "../credits.js";
import type { ScanDeps } from "../scan.js";

/** Games starting within this many minutes get their closing prices captured. */
export const CLOSE_WINDOW_MIN = 40;
/** Real prop prices cost Odds API credits, so props are only fetched this close to the start, for your picks. */
export const PROP_CLOSE_WINDOW_MIN = 20;

export type CloseConfig = Pick<Config, "bookmakers" | "oddsMinCredits" | "oddsResetDay" | "timezone">;

interface Target {
  table: "history" | "pick";
  id: string;
  gameId: string;
  kind: string;
  subject: string;
  stat: string | null;
  side: string;
  line: number | null;
  closeAt: string | null;
}

/**
 * Capture the closing price for plays and picks whose games start soon. Run it every few minutes: each run
 * overwrites the last, so the stored price is the last one seen before the start.
 * Game lines come from ESPN (free). Prop prices come from The Odds API, only for your prop picks.
 */
export async function captureCloses(
  db: Db,
  deps: Pick<ScanDeps, "espnLines" | "odds" | "now">,
  cfg: CloseConfig,
  windowMin = CLOSE_WINDOW_MIN,
): Promise<{ games: number; updated: number }> {
  const now = deps.now();
  const soon = db
    .select()
    .from(gamesT)
    .where(
      and(
        gte(gamesT.startTime, now.toISOString()),
        lte(gamesT.startTime, new Date(now.getTime() + windowMin * 60_000).toISOString()),
      ),
    )
    .all()
    .filter((g) => g.status === "scheduled");
  if (!soon.length) return { games: 0, updated: 0 };
  const ids = soon.map((g) => g.id);
  const targets = targetsFor(db, ids);
  if (!targets.length) return { games: 0, updated: 0 };

  const quotes: Quote[] = [];
  const byKey = new Map<string, GameRow[]>();
  for (const g of soon) {
    const k = `${g.league}|${g.date}`;
    byKey.set(k, [...(byKey.get(k) ?? []), g]);
  }
  for (const [k, gs] of byKey) {
    const [league, date] = k.split("|") as [League, string];
    const wanted = gs.filter((g) => targets.some((t) => t.gameId === g.id && t.kind !== "prop"));
    if (!wanted.length) continue;
    try {
      quotes.push(...(await deps.espnLines(league, date, wanted.map(asGame))));
    } catch {
      /* try again next run */
    }
  }
  if (deps.odds) quotes.push(...(await propCloses(db, deps.odds, soon, targets, now, creditsHeld(cfg, now))));

  const updated = saveCloses(db, targets, quotes, cfg, { at: now, source: "live" });
  return { games: soon.length, updated };
}

/** On-board plays and picks on these games. Picks that already have a result only when asked. */
function targetsFor(db: Db, gameIds: string[], graded = false): Target[] {
  return [
    ...db
      .select()
      .from(playHistory)
      .where(and(inArray(playHistory.gameId, gameIds), eq(playHistory.onBoard, true)))
      .all()
      .map((h) => ({ ...h, table: "history" as const, id: h.playId })),
    ...db
      .select()
      .from(picksT)
      .where(inArray(picksT.gameId, gameIds))
      .all()
      .filter((p) => graded || !p.outcome)
      .map((p) => ({ ...p, table: "pick" as const, gameId: p.gameId! })),
  ];
}

/** Give each target its closing price: the same line first, then your book order. */
function saveCloses(
  db: Db,
  targets: Target[],
  quotes: Quote[],
  cfg: Pick<CloseConfig, "bookmakers">,
  { at, source }: { at: Date; source: "live" | "recovered" },
): number {
  const rank = (b: string) => {
    const i = cfg.bookmakers.indexOf(b);
    return i >= 0 ? i : 100;
  };
  let updated = 0;
  db.transaction((tx) => {
    for (const t of targets) {
      const match = quotes
        .filter(
          (q) =>
            q.gameId === t.gameId &&
            q.kind === t.kind &&
            q.side === t.side &&
            (t.kind !== "prop" || (q.stat === t.stat && normName(q.player ?? "") === normName(t.subject))),
        )
        .sort(
          (a, b) => Number(b.line === t.line) - Number(a.line === t.line) || rank(a.book) - rank(b.book),
        )[0];
      if (!match) continue;
      const close = {
        closeOdds: match.odds,
        closeLine: match.line,
        closeBook: match.bookTitle,
        closeAt: at.toISOString(),
        closeSource: source,
      };
      // a recovered price only fills a blank, even if a live one landed while ESPN was answering
      const blank = (col: typeof playHistory.closeAt | typeof picksT.closeAt) =>
        source === "recovered" ? isNull(col) : undefined;
      const r =
        t.table === "history"
          ? tx
              .update(playHistory)
              .set(close)
              .where(and(eq(playHistory.playId, t.id), blank(playHistory.closeAt)))
              .run()
          : tx
              .update(picksT)
              .set(close)
              .where(and(eq(picksT.id, t.id), blank(picksT.closeAt)))
              .run();
      updated += r.changes;
    }
  });
  return updated;
}

/**
 * Closing prices the Mac slept through: ESPN keeps DraftKings' closing game lines after the game, free. Fills
 * finished games between the two dates and only where there's no closing price. Props aren't covered.
 * Safe to run any number of times.
 */
export async function recoverCloses(
  db: Db,
  deps: Pick<ScanDeps, "espnCloses" | "now">,
  cfg: Pick<CloseConfig, "bookmakers">,
  { from, to }: { from: string; to: string },
): Promise<{ games: number; updated: number }> {
  if (!deps.espnCloses) return { games: 0, updated: 0 };
  const over = db
    .select()
    .from(gamesT)
    .where(and(gte(gamesT.date, from), lte(gamesT.date, to), eq(gamesT.status, "final")))
    .all();
  const targets = targetsFor(
    db,
    over.map((g) => g.id),
    true,
  ).filter((t) => t.kind !== "prop" && !t.closeAt);
  const missing = new Set(targets.map((t) => t.gameId));
  const byKey = new Map<string, GameRow[]>();
  for (const g of over.filter((x) => missing.has(x.id))) {
    const k = `${g.league}|${g.date}`;
    byKey.set(k, [...(byKey.get(k) ?? []), g]);
  }
  const quotes: Quote[] = [];
  for (const [k, gs] of byKey) {
    const [league, date] = k.split("|") as [League, string];
    try {
      quotes.push(...(await deps.espnCloses(league, date, gs.map(asGame))));
    } catch {
      /* ESPN is down for this league: the next grading run tries again */
    }
  }
  const updated = saveCloses(db, targets, quotes, cfg, { at: deps.now(), source: "recovered" });
  return { games: new Set(quotes.map((q) => q.gameId)).size, updated };
}

const triedKey = (gameId: string) => `prop_close_tried:${gameId}`;

/**
 * Prop prices for your prop picks: at most one paid call per game, inside the last PROP_CLOSE_WINDOW_MIN
 * minutes, never touching credits held for later morning scans. The attempt is saved in the database before the
 * paid call, so a run every few minutes (the app, the Mac's scheduler, or both) can't spend twice on the same
 * game, even when the book has no price for the player.
 */
async function propCloses(
  db: Db,
  odds: NonNullable<ScanDeps["odds"]>,
  soon: GameRow[],
  targets: Target[],
  now: Date,
  held: number,
): Promise<Quote[]> {
  const tried = (id: string) =>
    !!db
      .select()
      .from(settings)
      .where(eq(settings.key, triedKey(id)))
      .get();
  const due = soon.filter(
    (g) =>
      Date.parse(g.startTime) - now.getTime() <= PROP_CLOSE_WINDOW_MIN * 60_000 &&
      targets.some((t) => t.table === "pick" && t.gameId === g.id && t.kind === "prop" && !t.closeAt) &&
      !tried(g.id),
  );
  const out: Quote[] = [];
  const events = new Map<League, Awaited<ReturnType<typeof odds.events>>>();
  for (const g of due) {
    const league = g.league as League;
    const stats = [
      ...new Set(
        targets
          .filter((t) => t.table === "pick" && t.gameId === g.id && t.kind === "prop" && t.stat)
          .map((t) => t.stat as StatKey),
      ),
    ];
    try {
      if (!events.has(league)) events.set(league, await odds.events(league));
      const left = creditsLeft(db, odds);
      if (left != null && left <= held) break;
      const ev = events
        .get(league)!
        .find(
          (e) => normName(e.home) === normName(g.home.name) && normName(e.away) === normName(g.away.name),
        );
      if (!ev) continue;
      db.insert(settings)
        .values({ key: triedKey(g.id), value: now.toISOString() })
        .onConflictDoNothing()
        .run();
      out.push(...(await odds.props(league, ev.id, asGame(g), stats)));
      if (odds.credits.remaining != null) saveCredits(db, odds.credits.remaining, now);
    } catch {
      // a failed events call is tried again next run; a failed paid call isn't (the attempt is saved)
    }
  }
  return out;
}

const asGame = (g: GameRow): Game => ({
  ...g,
  league: g.league as League,
  status: g.status as Game["status"],
  homeScore: g.homeScore ?? undefined,
  awayScore: g.awayScore ?? undefined,
});
