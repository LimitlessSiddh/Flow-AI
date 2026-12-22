import type { League } from "@flow/core";
import { fetchJson } from "../http.js";
import { findByName, sameTeam } from "../names.js";
import type { Player } from "../types.js";

const PATH: Record<League, string> = { NBA: "basketball/nba", NFL: "football/nfl", NHL: "hockey/nhl" };

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

/** One player on ESPN's free injury list. */
export interface Injury {
  /** ESPN's player id, "espn:6442". Flow's NHL ids come from the NHL, so NHL matches on name and team. */
  playerId?: string;
  name: string;
  team: string;
  position?: string;
  /** ESPN's words: Out, Injured Reserve, Doubtful, Questionable, Day-To-Day */
  status: string;
  /** the earliest day ESPN expects the player back, YYYY-MM-DD; not a promise they play */
  returnDate?: string;
}

/** Free, no key, no odds credits. The NFL list is about 9 MB, so it is only fetched for leagues playing. */
export async function espnInjuries(league: League): Promise<Injury[]> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/${PATH[league]}/injuries`;
  const body = await fetchJson<Json>(url, { ttl: 600, retries: 1 });
  if (!Array.isArray(body.injuries)) throw new Error("ESPN's injury list came back in a new shape");
  return parseEspnInjuries(body);
}

export function parseEspnInjuries(body: Json): Injury[] {
  return arr(body.injuries)
    .map(obj)
    .flatMap((team) =>
      arr(team.injuries)
        .map(obj)
        .flatMap((i): Injury[] => {
          const a = obj(i.athlete);
          const name = str(a.displayName);
          const status = str(i.status);
          // the NFL list also carries healthy players, marked Active
          if (!name || !status || status === "Active") return [];
          // the feed has no athlete id, only profile links with the id inside
          const id = arr(a.links)
            .map((l) => /\/id\/(\d+)/.exec(str(obj(l).href))?.[1])
            .find(Boolean);
          return [
            {
              playerId: id && `espn:${id}`,
              name,
              team: str(team.displayName),
              position: str(obj(a.position).abbreviation) || undefined,
              status,
              returnDate: /^\d{4}-\d{2}-\d{2}/.exec(str(obj(i.details).returnDate))?.[0],
            },
          ];
        }),
    );
}

/**
 * Out or on injured reserve, and not expected back until after `date`. The status alone isn't enough: ESPN also
 * says "Out" for a player who is questionable tonight, with today as the return date.
 */
export function ruledOut(i: Injury, date: string): boolean {
  return (i.status === "Out" || i.status === "Injured Reserve") && !!i.returnDate && i.returnDate > date;
}

/** This player's entry on the list. `roster` is the player's own team, `teamName` its full name. */
export function findInjury(
  injuries: Injury[],
  player: Player,
  teamName: string,
  roster: Player[],
): Injury | undefined {
  if (player.id.startsWith("espn:")) return injuries.find((i) => i.playerId === player.id);
  const defense = (p?: string) => p === "D";
  return injuries.find((i) => {
    if (!sameTeam(i.team, teamName)) return false;
    // Vancouver has two players named Elias Pettersson, a center and a defenseman
    const pool = i.position ? roster.filter((p) => defense(p.position) === defense(i.position)) : roster;
    return findByName(pool, i.name)?.id === player.id;
  });
}
