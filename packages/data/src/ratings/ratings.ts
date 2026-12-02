import type { League } from "@flow/core";
import { fetchText, mapLimit } from "../http.js";

/**
 * Video game overall ratings (NBA 2K, Madden, EA NHL), for showing next to a player's name.
 * They are a fan reference only: nothing in Flow's numbers uses them.
 *
 * Free public sources, read a few times a week and kept in Flow's database:
 * - Madden and NHL: EA's own ratings pages (ea.com/games/<game>/ratings). Madden lists every player;
 *   EA publishes only the top 300 or so for NHL, so depth players have no NHL rating.
 * - NBA 2K: 2K's own Top 100 page. 2K publishes no full list, and the fan sites that have one refuse
 *   automated requests, so only the top 100 players have an NBA 2K rating.
 */
export interface GameRating {
  league: League;
  /** The game the number comes from, read from the page, e.g. "NBA 2K27", "Madden NFL 27", "NHL 27" */
  game: string;
  name: string;
  team: string | null;
  position: string | null;
  overall: number;
  /** Who published it, e.g. "EA SPORTS", "NBA 2K" */
  source: string;
}

export const RATING_SOURCES: Record<League, { source: string; url: string }> = {
  NBA: { source: "NBA 2K", url: "https://nba.2k.com" },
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

// ---------------------------------------------------------------- NBA 2K (official top 100)

/** The NBA 2K edition for a date: the game for a season comes out in September, so Dec 2026 is NBA 2K27. */
export function nba2kEdition(d: Date): number {
  return ((d.getUTCMonth() >= 7 ? d.getUTCFullYear() + 1 : d.getUTCFullYear()) % 100) as number;
}

/**
 * 2K's own Top 100 page (nba.2k.com/2k27/top-100-ratings/), updated through the season. The table is in the
 * page's serialized props as a run of text cells: rank, player, "97 OVR", each player row led by a team logo
 * whose file name carries the team ("OKC_Oklahoma_City_Thunder.svg").
 */
export function parse2kTop100(html: string): GameRating[] {
  const raw = decodeEntities(html);
  const title = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? "";
  const game = title.match(/NBA 2K\d+/i)?.[0].replace(/2k/i, "2K") ?? "NBA 2K";
  const tokens = [...raw.matchAll(/"text":\[0,"((?:[^"\\]|\\.)*)"\]|\/([A-Z0-9]{2,4})_([A-Za-z0-9_]+)\.svg/g)];
  const out: GameRating[] = [];
  let team: string | null = null;
  let prev: string | null = null;
  for (const t of tokens) {
    if (t[3]) {
      team = t[3].replace(/_/g, " ");
      continue;
    }
    // names are escaped twice on this page ("De&amp;#39;Aaron"), so decode the cell text again
    const text = decodeEntities((t[1] ?? "").replace(/\\(.)/g, "$1")).trim();
    const ovr = text.match(/^(\d{2})\s*OVR$/i);
    if (ovr && prev && !/^\d+$/.test(prev)) {
      out.push({ league: "NBA", game, name: prev, team, position: null, overall: Number(ovr[1]), source: "NBA 2K" });
      team = null;
    }
    prev = text;
  }
  return out;
}

export async function fetch2kRatings(opts: { ttl?: number; now?: Date } = {}): Promise<GameRating[]> {
  const ed = nba2kEdition(opts.now ?? new Date());
  const html = await fetchText(`https://nba.2k.com/2k${ed}/top-100-ratings/`, { ttl: opts.ttl ?? 0, timeoutMs: 30000 });
  return parse2kTop100(html);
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
