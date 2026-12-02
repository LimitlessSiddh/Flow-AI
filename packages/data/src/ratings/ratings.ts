import type { League } from "@flow/core";
import { fetchText, mapLimit, SourceError } from "../http.js";

/**
 * Video game overall ratings (NBA 2K, Madden, EA NHL), for showing next to a player's name.
 * They are a fan reference only: nothing in Flow's numbers uses them.
 *
 * Free public sources, read a few times a week and kept in Flow's database:
 * - Madden and NHL: EA's own ratings pages (ea.com/games/<game>/ratings). Madden lists every player;
 *   EA publishes only the top 300 or so for NHL, so depth players have no NHL rating.
 * - NBA 2K: 2kratings.com team pages. 2K publishes only its top 100 itself; 2kratings tracks the full rosters.
 */
export interface GameRating {
  league: League;
  /** The game the number comes from, read from the page, e.g. "NBA 2K27", "Madden NFL 27", "NHL 27" */
  game: string;
  name: string;
  team: string | null;
  position: string | null;
  overall: number;
  /** Who published it, e.g. "EA SPORTS", "2kratings.com" */
  source: string;
}

export const RATING_SOURCES: Record<League, { source: string; url: string }> = {
  NBA: { source: "2kratings.com", url: "https://www.2kratings.com" },
  NFL: { source: "EA SPORTS", url: "https://www.ea.com/games/madden-nfl/ratings" },
  NHL: { source: "EA SPORTS", url: "https://www.ea.com/games/nhl/ratings" },
};

// ---------------------------------------------------------------- EA (Madden, NHL)

interface EaItem {
  firstName?: string | null;
  lastName?: string | null;
  commonName?: string | null;
  overallRating?: number | null;
  team?: { label?: string | null } | null;
  position?: { shortLabel?: string | null; id?: string | null } | null;
}

/** One page of EA's ratings list. The data sits in the page's Next.js JSON blob. */
export function parseEaRatingsPage(
  html: string,
  league: League,
): { items: GameRating[]; total: number; pageSize: number } {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("EA ratings page has no data block (the page layout may have changed)");
  const data = JSON.parse(m[1]!) as { props?: { pageProps?: { ratingDetails?: { items?: EaItem[]; totalItems?: number } } } };
  const details = data.props?.pageProps?.ratingDetails;
  if (!details || !Array.isArray(details.items)) throw new Error("EA ratings page has no ratings list");
  const game = eaGameName(html, league);
  const items: GameRating[] = [];
  for (const it of details.items) {
    const name = (it.commonName?.trim() || [it.firstName, it.lastName].filter(Boolean).join(" ")).trim();
    const overall = it.overallRating;
    if (!name || typeof overall !== "number" || overall <= 0 || overall > 99) continue;
    items.push({
      league,
      game,
      name,
      team: it.team?.label?.trim() || null,
      position: it.position?.shortLabel?.trim() || it.position?.id?.trim() || null,
      overall: Math.round(overall),
      source: RATING_SOURCES[league].source,
    });
  }
  return { items, total: details.totalItems ?? items.length, pageSize: details.items.length };
}

/** "Madden NFL 27 Player Ratings - Week 11" -> "Madden NFL 27"; "EA SPORTS™ NHL 27 Player Ratings" -> "NHL 27". */
function eaGameName(html: string, league: League): string {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "");
  const g = title
    .replace(/^EA SPORTS(™|&trade;)?\s*/i, "")
    .replace(/®/g, "")
    .split(/\s+Player Ratings/i)[0]!
    .trim();
  return g || (league === "NFL" ? "Madden NFL" : "NHL");
}

const EA_SLUG: Partial<Record<League, string>> = { NFL: "madden-nfl", NHL: "nhl" };

export async function fetchEaRatings(league: League, opts: { ttl?: number } = {}): Promise<GameRating[]> {
  const slug = EA_SLUG[league];
  if (!slug) throw new Error(`EA has no ratings for ${league}`);
  const url = (page: number) => `https://www.ea.com/games/${slug}/ratings${page > 1 ? `?page=${page}` : ""}`;
  const first = parseEaRatingsPage(await fetchText(url(1), { ttl: opts.ttl ?? 0, timeoutMs: 30000 }), league);
  const pages = first.pageSize > 0 ? Math.min(60, Math.ceil(first.total / first.pageSize)) : 1;
  const rest = await mapLimit(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) => i + 2),
    2,
    async (p) => parseEaRatingsPage(await fetchText(url(p), { ttl: opts.ttl ?? 0, timeoutMs: 30000 }), league).items,
  );
  return [...first.items, ...rest.flat()];
}

// ---------------------------------------------------------------- 2kratings.com (NBA 2K)

export const NBA_2K_TEAMS = [
  "atlanta-hawks", "boston-celtics", "brooklyn-nets", "charlotte-hornets", "chicago-bulls",
  "cleveland-cavaliers", "dallas-mavericks", "denver-nuggets", "detroit-pistons", "golden-state-warriors",
  "houston-rockets", "indiana-pacers", "los-angeles-clippers", "los-angeles-lakers", "memphis-grizzlies",
  "miami-heat", "milwaukee-bucks", "minnesota-timberwolves", "new-orleans-pelicans", "new-york-knicks",
  "oklahoma-city-thunder", "orlando-magic", "philadelphia-76ers", "phoenix-suns", "portland-trail-blazers",
  "sacramento-kings", "san-antonio-spurs", "toronto-raptors", "utah-jazz", "washington-wizards",
]; // prettier-ignore

/**
 * A 2kratings.com team page. The first table is the current roster; later tables are classic and all-time
 * teams, which are skipped.
 */
export function parse2kTeamPage(html: string): GameRating[] {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "");
  // "Toronto Raptors NBA 2K27 Roster | 2K Ratings"
  const tm = title.match(/^(.*?)\s+(NBA 2K\d+)\s+Roster/i);
  const team = tm?.[1]?.trim() || null;
  const game = tm?.[2]?.replace(/\s+/g, " ").replace(/2k/i, "2K") ?? "NBA 2K";
  const table = html.match(/<table[\s\S]*?<\/table>/)?.[0];
  if (!table) throw new Error("2kratings team page has no roster table (the page layout may have changed)");
  const out: GameRating[] = [];
  for (const row of table.split(/<tr[\s>]/).slice(1)) {
    const name = row.match(/class="player-name"[^>]*data-full="([^"]+)"/)?.[1];
    const ovr = row.match(/class="attribute-box[^"]*"[^>]*>\s*(\d{2})\s*</)?.[1];
    if (!name || !ovr) continue;
    const pos = row.match(/href="\/lists\/[a-z-]+"[^>]*title="[^"]*(?:Guard|Forward|Center)"[^>]*>([A-Z]{1,2})</)?.[1];
    out.push({
      league: "NBA",
      game,
      name: decodeEntities(name).trim(),
      team,
      position: pos ?? null,
      overall: Number(ovr),
      source: RATING_SOURCES.NBA.source,
    });
  }
  return out;
}

export async function fetch2kRatings(opts: { ttl?: number } = {}): Promise<GameRating[]> {
  const failed: string[] = [];
  const teams = await mapLimit(NBA_2K_TEAMS, 2, async (slug) => {
    try {
      return parse2kTeamPage(await fetchText(`https://www.2kratings.com/teams/${slug}`, { ttl: opts.ttl ?? 0 }));
    } catch {
      failed.push(slug);
      return [];
    }
  });
  // a few missing teams is fine; most missing means the site is down or changed
  if (failed.length > NBA_2K_TEAMS.length / 2)
    throw new SourceError(`2kratings.com failed for ${failed.length} teams`, "https://www.2kratings.com");
  return teams.flat();
}

/** Every rating for a league from its free source. */
export function fetchRatings(league: League, opts: { ttl?: number } = {}): Promise<GameRating[]> {
  return league === "NBA" ? fetch2kRatings(opts) : fetchEaRatings(league, opts);
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&trade;/g, "™")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}
