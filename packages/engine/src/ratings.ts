import {
  LEAGUES,
  ratingRuleBreak,
  ratingRuleSplit,
  streakOverride,
  type League,
  type PlayerRating,
  type RatingRuleBreak,
  type RatingRuleRow,
} from "@flow/core";
import { fetchRatings, nameKey, normName, type GameRating } from "@flow/data";
import {
  and,
  eq,
  gameRatings,
  notInArray,
  type GameRatingRow,
  games as gamesT,
  picks,
  playHistory,
  sql,
  type Db,
} from "@flow/db";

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

/**
 * Sites read in a real browser on the Mac and loaded with `pnpm ratings import`, never by a scan.
 * 2kratings.com: full NBA 2K rosters. nhlratings.net: every NHL player, last season's game until it updates.
 */
export const IMPORT_SOURCES = ["2kratings.com", "nhlratings.net"];

/** When a league's ratings were last saved by a scan's own sources (imports don't count), or null if never. */
export function ratingsUpdatedAt(db: Db, league: League): string | null {
  const r = db
    .select({ at: sql<string | null>`max(${gameRatings.updatedAt})` })
    .from(gameRatings)
    .where(and(eq(gameRatings.league, league), notInArray(gameRatings.source, IMPORT_SOURCES)))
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
      const count = saveRatings(db, league, rows, at);
      out.push({ league, status: "updated", count, game: rows[0]?.game ?? null });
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

/**
 * Replace one source's ratings for a league. Other sources stay: NBA keeps both 2K's Top 100 (refreshed by
 * scans) and the full 2kratings.com rosters (imported from a browser read, see importRatings).
 */
function saveRatings(db: Db, league: League, rows: GameRating[], at: string): number {
  const seen = new Map<string, typeof gameRatings.$inferInsert>();
  for (const r of rows) {
    const key = nameKey(r.name);
    if (!key) continue;
    const team = r.team ?? "";
    seen.set(`${r.source}|${key}|${team}`, {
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
  const sources = [...new Set(values.map((v) => v.source))];
  db.transaction((tx) => {
    for (const src of sources)
      tx.delete(gameRatings)
        .where(and(eq(gameRatings.league, league), eq(gameRatings.source, src)))
        .run();
    for (let i = 0; i < values.length; i += 200)
      tx.insert(gameRatings)
        .values(values.slice(i, i + 200))
        .run();
  });
  return values.length;
}

/** Full NBA 2K rosters read from 2kratings.com in a real browser, saved as a file. Fewer than this is a bad read. */
export const IMPORT_MIN_PLAYERS = 300;

export interface RatingsFile {
  league: League;
  game: string;
  source: string;
  /** when the pages were read */
  readAt: string;
  /** [name, team, position, overall] */
  players: [string, string | null, string | null, number][];
}

/** Save a ratings file. Replaces only that file's source, so the scan's own sources keep working. */
export function importRatings(db: Db, file: RatingsFile, now = new Date()): number {
  if (!LEAGUES.includes(file.league)) throw new Error(`Unknown league ${String(file.league)}`);
  if (!file.game || !IMPORT_SOURCES.includes(file.source))
    throw new Error(`The file needs a game and one of these sources: ${IMPORT_SOURCES.join(", ")}`);
  const rows: GameRating[] = (file.players ?? [])
    .filter(([name, , , ovr]) => typeof name === "string" && Number.isInteger(ovr) && ovr > 0 && ovr <= 99)
    .map(([name, team, position, overall]) => ({
      league: file.league,
      game: file.game,
      name,
      team,
      position,
      overall,
      source: file.source,
    }));
  if (rows.length < IMPORT_MIN_PLAYERS)
    throw new Error(`Only ${rows.length} players in the file, so the old ratings were kept`);
  const at = Number.isNaN(Date.parse(file.readAt)) ? now.toISOString() : new Date(file.readAt).toISOString();
  return saveRatings(db, file.league, rows, at);
}

/** "NHL 27" before "NHL 26", then the newest read. Edition numbers compare as numbers ("2K27" vs "2K9"). */
const edition = (game: string) => Number(game.match(/(\d+)\D*$/)?.[1] ?? 0);
const bestFirst = (a: GameRatingRow, b: GameRatingRow) =>
  edition(b.game) - edition(a.game) || b.updatedAt.localeCompare(a.updatedAt);

/** "Los Angeles Clippers" and "LA Clippers" are the same team: compare the nickname. */
const nickname = (team: string) => normName(team).split(" ").pop() ?? "";
const sameTeam = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && nickname(a) === nickname(b);

/**
 * The rating for a player, matched by name within the league. When two players share a name the team decides.
 * Falls back to same team + same last name + a matching first name ("Cam" and "Cameron"). No match: null.
 */
// Short and long forms of a first name that sources swap ("Nick Robertson" vs "Nicholas Robertson").
// Only used once the team and last name already match, so a loose group can't pull in another player.
const FIRST_NAME_GROUPS = [
  ["alex", "alexander", "alexandre", "aleksander", "alexandr", "sasha"],
  ["andrew", "andy", "drew"],
  ["anthony", "tony"],
  ["ben", "benjamin", "benny"],
  ["bill", "billy", "will", "william", "willie", "liam"],
  ["bob", "bobby", "rob", "robbie", "robby", "robert", "bert"],
  ["charles", "charlie", "chuck"],
  ["chris", "christopher", "kris", "kristopher"],
  ["dan", "daniel", "danny"],
  ["dave", "david"],
  ["ed", "eddie", "edward"],
  ["fred", "freddie", "frederick", "frederik", "fredrik"],
  ["gabe", "gabriel"],
  ["jake", "jacob", "jakob"],
  ["jim", "jimmy", "james", "jamie"],
  ["joe", "joey", "joseph", "josef"],
  ["jon", "jonathan", "jonny", "johnny"],
  ["josh", "joshua"],
  ["matt", "matthew", "mathew", "matty", "mat"],
  ["mike", "michael", "mikey", "mickey"],
  ["mitch", "mitchell"],
  ["nate", "nathan", "nathaniel"],
  ["nic", "nick", "nicholas", "nicolas", "nik", "nikolas", "nico", "niko", "nicky"],
  ["ollie", "oliver"],
  ["pat", "patrick"],
  ["rick", "ricky", "richard", "rich"],
  ["sam", "samuel", "sammy"],
  ["steve", "steven", "stephen", "stefan"],
  ["tom", "tommy", "thomas"],
  ["zac", "zach", "zack", "zachary", "zachery", "zak"],
];
const FIRST_NAME_GROUP = new Map(FIRST_NAME_GROUPS.flatMap((g, i) => g.map((n) => [n, i] as const)));
function sameFirstName(a: string, b: string): boolean {
  if (a.startsWith(b) || b.startsWith(a)) return true;
  const ga = FIRST_NAME_GROUP.get(a);
  return ga !== undefined && ga === FIRST_NAME_GROUP.get(b);
}

export function ratingFor(db: Db, league: League, name: string, team: string | null): PlayerRating | null {
  const key = nameKey(name);
  if (!key) return null;
  const exact = db
    .select()
    .from(gameRatings)
    .where(and(eq(gameRatings.league, league), eq(gameRatings.nameKey, key)))
    .all();
  // The same player can come from two sources: keep the best per team. The current game beats an older one
  // (EA's NHL 27 over last season's NHL 26 fill-in), then the newest read wins (2K's Top 100 vs full rosters).
  const byTeam = new Map<string, (typeof exact)[number]>();
  for (const r of exact.sort(bestFirst)) {
    const k = r.team ? nickname(r.team) : "";
    if (!byTeam.has(k)) byTeam.set(k, r);
  }
  const people = [...byTeam.values()];
  let hit = people.length === 1 ? people[0] : people.find((r) => sameTeam(r.team, team));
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
        return sameFirstName(f, first);
      })
      .sort(bestFirst);
    if (new Set(near.map((r) => r.nameKey)).size === 1) hit = near[0];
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

/** The rating rule plus the 4-straight override: `pass` explains a play that breaks the rule but still shows. */
export function ratingRuleStatus(
  db: Db,
  p: { league: League; kind: string; side: string; subject: string; teamName: string | null; streak: number },
): { broke: RatingRuleBreak | null; pass: string | null } {
  const broke = ratingRuleFor(db, p);
  return { broke, pass: streakOverride(p.streak, broke) };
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
