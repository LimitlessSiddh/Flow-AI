import { LEAGUES, type League, type PlayerRating } from "@flow/core";
import { fetchRatings, nameKey, normName, type GameRating } from "@flow/data";
import { and, eq, gameRatings, sql, type Db } from "@flow/db";

/**
 * Video game overall ratings, kept in the database and refreshed from free public pages.
 * Ratings change about once a week (Madden posts weekly updates), so a refresh every few days is plenty.
 * They are shown for reference only and never feed Flow's numbers.
 */

export type RatingsFetcher = (league: League) => Promise<GameRating[]>;

export const RATINGS_MAX_AGE_HOURS = 72;
/** A page that suddenly returns only a handful of players is broken; keep the old ratings instead. */
const MIN_PLAYERS: Record<League, number> = { NBA: 200, NFL: 500, NHL: 100 };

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
