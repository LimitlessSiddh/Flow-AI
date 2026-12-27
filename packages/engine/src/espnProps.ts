import type { League } from "@flow/core";
import { fetchJson, mapLimit, sameTeam, type Game, type StatKey } from "@flow/data";
import type { BookCheck } from "./books.js";

/**
 * Free player prop prices from ESPN's odds partner (DraftKings), for the props Flow can't afford to buy.
 * NBA and NHL only: ESPN lists NFL prop lines without prices.
 */
type Offer = BookCheck["offers"][number];
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

const DRAFTKINGS = "100";
export const ESPN_PROP_BOOK = { book: "draftkings", title: "DraftKings" };
const LEAGUE: Partial<Record<League, { site: string; core: string; stats: Record<string, StatKey> }>> = {
  NBA: {
    site: "basketball/nba",
    core: "basketball/leagues/nba",
    stats: {
      "Total Points": "points",
      "Total Rebounds": "rebounds",
      "Total Assists": "assists",
      "Total 3-Point Field Goals": "threes",
    },
  },
  NHL: {
    site: "hockey/nhl",
    core: "hockey/leagues/nhl",
    stats: { "Total Points": "points", "Total Shots on Goal": "shots" },
  },
};

export const espnPropStats = (league: League): StatKey[] => Object.values(LEAGUE[league]?.stats ?? {});

const american = (x: unknown): number | null => {
  const n = /^even$/i.test(String(x)) ? 100 : Number(x);
  return Number.isInteger(n) && Math.abs(n) >= 100 ? n : null;
};

/**
 * Read one game's prop list. ESPN sends two entries per player and stat and doesn't label them. The first is the
 * Over: on Dec 10 to 27 2026, all 157 pairs 10+ points apart matched the DraftKings price Flow already had.
 * Anything other than a clean pair on one line is skipped.
 */
export function parseEspnProps(
  items: unknown[],
  league: League,
  players: Map<string, { name: string; team: string }>,
): Offer[] {
  const stats = LEAGUE[league]?.stats ?? {};
  const pairs = new Map<string, Json[]>();
  for (const item of items.map(obj)) {
    const stat = stats[String(obj(item.type).name)];
    const id = /\/athletes\/(\d+)/.exec(String(obj(item.athlete).$ref))?.[1];
    if (!stat || !id) continue;
    const key = `${id}|${stat}`;
    pairs.set(key, [...(pairs.get(key) ?? []), obj(item.odds)]);
  }
  const out: Offer[] = [];
  for (const [key, pair] of pairs) {
    const [id, stat] = key.split("|") as [string, StatKey];
    const player = players.get(id);
    const [line, underLine] = pair.map((o) => Number(obj(o.total).value ?? NaN));
    if (!player || pair.length !== 2 || line !== underLine) continue;
    const [over, under] = pair.map((o) => american(obj(o.american).value));
    if (over == null || under == null) continue;
    out.push({ player: player.name, team: player.team, stat, line: line!, over, under });
  }
  return out;
}

export async function espnProps(league: League, date: string, games: Game[]): Promise<Offer[]> {
  const cfg = LEAGUE[league];
  if (!cfg || !games.length) return [];
  const site = `https://site.api.espn.com/apis/site/v2/sports/${cfg.site}`;
  const board = await fetchJson<Json>(`${site}/scoreboard?dates=${date.replaceAll("-", "")}`, { ttl: 600 });
  const found = arr(board.events).flatMap((e) => {
    const event = obj(e);
    const sides = arr(obj(arr(event.competitions)[0]).competitors).map(obj);
    const side = (homeAway: string) => obj(sides.find((s) => s.homeAway === homeAway)?.team);
    const [home, away] = [side("home"), side("away")];
    const game = games.find(
      (g) =>
        sameTeam(g.home.name, String(home.displayName)) && sameTeam(g.away.name, String(away.displayName)),
    );
    if (!game) return [];
    const teams = [
      { id: home.id, code: game.home.code },
      { id: away.id, code: game.away.code },
    ];
    return [{ id: String(event.id), teams }];
  });
  const perGame = await mapLimit(found, 3, async ({ id, teams }) => {
    try {
      const players = new Map<string, { name: string; team: string }>();
      for (const t of teams) {
        const roster = await fetchJson<Json>(`${site}/teams/${String(t.id)}/roster`, { ttl: 6 * 3600 });
        // NBA lists players flat; NHL groups them by position
        for (const a of arr(roster.athletes).flatMap((x) =>
          Array.isArray(obj(x).items) ? arr(obj(x).items) : [x],
        ))
          players.set(String(obj(a).id), { name: String(obj(a).displayName), team: t.code });
      }
      const url = `https://sports.core.api.espn.com/v2/sports/${cfg.core}/events/${id}/competitions/${id}/odds/${DRAFTKINGS}/propBets?limit=1000`;
      const items: unknown[] = [];
      for (let page = 1, pages = 1; page <= pages; page++) {
        const body = await fetchJson<Json>(`${url}&page=${page}`, { ttl: 540, retries: 1 });
        items.push(...arr(body.items));
        pages = Math.min(Number(body.pageCount) || 1, 10);
      }
      return parseEspnProps(items, league, players);
    } catch {
      return []; // no props posted for this game yet, or ESPN is down: the next run tries again
    }
  });
  return perGame.flat();
}
