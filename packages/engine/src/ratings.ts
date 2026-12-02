import {
  LEAGUES,
  ratingRuleBreak,
  ratingRuleSplit,
  type League,
  type PlayerRating,
  type RatingRuleBreak,
  type RatingRuleRow,
} from "@flow/core";
import { fetchRatings, nameKey, normName, type GameRating } from "@flow/data";
import { and, eq, gameRatings, games as gamesT, picks, playHistory, sql, type Db } from "@flow/db";

/**
 * Video game overall ratings, kept in the database and refreshed from free public pages.
 * Ratings change about once a week (Madden posts weekly updates), so a refresh every few days is plenty.
 * They are shown for reference only and never feed Flow's numbers.
 */

export type RatingsFetcher = (league: League) => Promise<GameRating[]>;

export const RATINGS_MAX_AGE_HOURS = 72;
/** A page that suddenly returns only a handful of players is broken; keep the old ratings instead. */
const MIN_PLAYERS: Record<League, number> = { NBA: 80, NFL: 500, NHL: 100 };

export interface RatingsRefresh {
  league: League;
  status: "fresh" | "updated" | "failed";
  count: number;
  game: string | null;
  error?: string;
}

/** When a league's ratings were last saved, or null if never. */
export function ratingsUpdatedAt(db: Db, league: League): string | null {
  const r = db
    .select({ at: sql<string | null>`max(${gameRatings.updatedAt})` })
    .from(gameRatings)
    .where(eq(gameRatings.league, league))
    .get();
  return r?.at ?? null;
}

export async function refreshRatings(
  db: Db,
  fetch: RatingsFetcher = (lg) => fetchRatings(lg),
  opts: { leagues?: League[]; force?: boolean; now?: () => Date; maxAgeHours?: number } = {},
): Promise<RatingsRefresh[]> {
  const now = opts.now ?? (() => new Date());
  const maxAge = (opts.maxAgeHours ?? RATINGS_MAX_AGE_HOURS) * 3600_000;
  const out: RatingsRefresh[] = [];
  for (const league of opts.leagues ?? [...LEAGUES]) {
    const last = ratingsUpdatedAt(db, league);
    if (!opts.force && last && now().getTime() - Date.parse(last) < maxAge) {
      const n = db
        .select({ n: sql<number>`count(*)` })
        .from(gameRatings)
        .where(eq(gameRatings.league, league))
        .get();
      out.push({ league, status: "fresh", count: n?.n ?? 0, game: null });
      continue;
    }
    try {
      const rows = await fetch(league);
      if (rows.length < MIN_PLAYERS[league])
        throw new Error(`only ${rows.length} players came back, so the old ratings were kept`);
      const at = now().toISOString();
      const seen = new Map<string, typeof gameRatings.$inferInsert>();
      for (const r of rows) {
        const key = nameKey(r.name);
        if (!key) continue;
        const team = r.team ?? "";
        seen.set(`${key}|${team}`, {
          league,
          nameKey: key,
          name: r.name,
          team,
          position: r.position,
          overall: r.overall,
          game: r.game,
          source: r.source,
          updatedAt: at,
        });
      }
      const values = [...seen.values()];
      db.transaction((tx) => {
        tx.delete(gameRatings).where(eq(gameRatings.league, league)).run();
        for (let i = 0; i < values.length; i += 200)
          tx.insert(gameRatings)
            .values(values.slice(i, i + 200))
            .run();
      });
      out.push({ league, status: "updated", count: values.length, game: rows[0]?.game ?? null });
    } catch (e) {
      out.push({
        league,
        status: "failed",
        count: 0,
        game: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/** "Los Angeles Clippers" and "LA Clippers" are the same team: compare the nickname. */
const nickname = (team: string) => normName(team).split(" ").pop() ?? "";
const sameTeam = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && nickname(a) === nickname(b);

/**
 * The rating for a player, matched by name within the league. When two players share a name the team decides.
 * Falls back to same team + same last name + a matching first name ("Cam" and "Cameron"). No match: null.
 */
export function ratingFor(db: Db, league: League, name: string, team: string | null): PlayerRating | null {
  const key = nameKey(name);
  if (!key) return null;
  const exact = db
    .select()
    .from(gameRatings)
    .where(and(eq(gameRatings.league, league), eq(gameRatings.nameKey, key)))
    .all();
  let hit = exact.length === 1 ? exact[0] : exact.find((r) => sameTeam(r.team, team));
  if (!hit && exact.length === 0 && team) {
    const [first = "", ...rest] = normName(name).split(" ");
    const last = rest.join("");
    const nick = nickname(team);
    const near = db
      .select()
      .from(gameRatings)
      .where(and(eq(gameRatings.league, league), sql`lower(${gameRatings.team}) like ${"%" + nick}`))
      .all()
      .filter((r) => {
        const [f = "", ...l] = normName(r.name).split(" ");
        if (!last || l.join("") !== last) return false;
        return f.startsWith(first) || first.startsWith(f);
      });
    if (near.length === 1) hit = near[0];
  }
  if (!hit) return null;
  return { game: hit.game, overall: hit.overall, source: hit.source, updatedAt: hit.updatedAt };
}

/** The game a league's ratings come from ("NBA 2K27"), or null when no ratings are saved for it yet. */
export function ratedGame(db: Db, league: League): string | null {
  const r = db
    .select({ game: gameRatings.game })
    .from(gameRatings)
    .where(eq(gameRatings.league, league))
    .limit(1)
    .get();
  return r?.game ?? null;
}

/**
 * Checks a player prop against the rating rule (see ratingRuleBreak in @flow/core).
 * Leagues with no saved ratings are skipped, so a failed ratings download never empties the board.
 */
export function ratingRuleFor(
  db: Db,
  p: { league: League; kind: string; side: string; subject: string; teamName: string | null },
): RatingRuleBreak | null {
  if (p.kind !== "prop") return null;
  const game = ratedGame(db, p.league);
  if (!game) return null;
  const rating = ratingFor(db, p.league, p.subject, p.teamName);
  return ratingRuleBreak({ side: p.side, overall: rating?.overall ?? null, game: rating?.game ?? game });
}

/**
 * Graded player props split by the rating rule, for your own picks and for every play Flow put on the board.
 * Uses today's ratings, so it's a rough check: a player's overall may have moved since the game.
 */
export function ratingRuleReport(db: Db) {
  const teams = new Map(
    db
      .select()
      .from(gamesT)
      .all()
      .map((g) => [g.id, g]),
  );
  const rows = (
    list: {
      league: string;
      kind: string;
      side: string;
      subject: string;
      team: string | null;
      gameId: string | null;
      outcome: string | null;
    }[],
  ): RatingRuleRow[] =>
    list
      .filter((r) => r.kind === "prop" && r.outcome && ratedGame(db, r.league as League))
      .map((r) => {
        const g = r.gameId ? teams.get(r.gameId) : undefined;
        const name =
          g && r.team
            ? g.home.code === r.team
              ? g.home.name
              : g.away.code === r.team
                ? g.away.name
                : null
            : null;
        return {
          side: r.side,
          overall: ratingFor(db, r.league as League, r.subject, name)?.overall ?? null,
          outcome: r.outcome as RatingRuleRow["outcome"],
        };
      });
  return {
    picks: ratingRuleSplit(rows(db.select().from(picks).all())),
    flow: ratingRuleSplit(rows(db.select().from(playHistory).all())),
  };
}
