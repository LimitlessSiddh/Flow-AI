import { LEAGUES } from "@flow/core";
import type { Game } from "@flow/data";
import { and, eq, games as gamesT, gte, isNull, picks as picksT, type Db } from "@flow/db";
import { importBookCheck } from "./books.js";
import { ESPN_PROP_BOOK, espnPropStats } from "./espnProps.js";
import type { ScanDeps } from "./scan.js";

type PropDeps = Pick<ScanDeps, "espnProps" | "now">;

/**
 * Save DraftKings' free prop prices for games that haven't started, as a look at that book. Flow's lines, Signal and
 * ranking don't move; plays and saved bets on the same line get a price. Never fails the job that calls it.
 */
async function saveFreeProps(db: Db, deps: PropDeps, games: Game[], bookOrder: string[]) {
  let offers = 0;
  let picksPriced = 0;
  for (const league of LEAGUES) {
    const inLeague = games.filter((g) => g.league === league);
    for (const date of new Set(inLeague.map((g) => g.date))) {
      const list = inLeague.filter((g) => g.date === date);
      const found = (await deps.espnProps?.(league, date, list).catch(() => [])) ?? [];
      if (!found.length) continue;
      offers += found.length;
      picksPriced += importBookCheck(
        db,
        {
          ...ESPN_PROP_BOOK,
          date,
          league,
          checkedAt: deps.now().toISOString(),
          teams: [...new Set(found.map((x) => x.team))],
          stats: espnPropStats(league),
          offers: found,
          complete: false,
        },
        bookOrder,
      ).picksPriced;
    }
  }
  return { offers, picksPriced };
}

const notStarted = (db: Db, now: Date): Game[] =>
  db
    .select()
    .from(gamesT)
    .where(eq(gamesT.status, "scheduled"))
    .all()
    .filter((g) => Date.parse(g.startTime) > now.getTime()) as unknown as Game[];

/** After a scan: every game on that day still to come. */
export const freePropsForDate = (db: Db, deps: PropDeps, date: string, bookOrder: string[]) =>
  saveFreeProps(
    db,
    deps,
    notStarted(db, deps.now()).filter((g) => g.date === date),
    bookOrder,
  );

/** Between scans: only games with a saved prop bet that still has no price. No network call when there are none. */
export function freePropsForOpenBets(db: Db, deps: PropDeps, bookOrder: string[]) {
  const waiting = new Set(
    db
      .select({ gameId: picksT.gameId })
      .from(picksT)
      .where(
        and(
          eq(picksT.kind, "prop"),
          isNull(picksT.odds),
          isNull(picksT.priceFrom),
          gte(picksT.date, new Date(deps.now().getTime() - 2 * 86_400_000).toISOString().slice(0, 10)),
        ),
      )
      .all()
      .map((p) => p.gameId),
  );
  return saveFreeProps(
    db,
    deps,
    notStarted(db, deps.now()).filter((g) => waiting.has(g.id)),
    bookOrder,
  );
}
