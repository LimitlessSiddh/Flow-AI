import { lineVerdict, LINE_RULES, mean, MIN_ROLE_MINUTES, type League } from "@flow/core";
import {
  mapLimit,
  normName,
  STAT_LABEL,
  type Game,
  type Player,
  type PlayerGame,
  type StatKey,
} from "@flow/data";
import { marketLabel, type Market } from "./analyze.js";
import { last10, type Drop } from "./drops.js";

/** NFL props worth rating by position. Other positions (OL, defence, kickers) have no props. */
const NFL_STATS: Record<string, StatKey[]> = {
  QB: ["passYds", "rushYds", "anytimeTd"],
  RB: ["rushYds", "recYds", "receptions", "anytimeTd"],
  WR: ["recYds", "receptions", "anytimeTd"],
  TE: ["recYds", "receptions", "anytimeTd"],
};

/** The stats worth rating for a player. Empty for NFL positions with no props. */
export const propStats = (lg: League, position?: string): StatKey[] =>
  lg === "NFL" ? (NFL_STATS[position ?? ""] ?? []) : (Object.keys(LINE_RULES[lg]) as StatKey[]);

export interface EstimateSource {
  /** Throws when the roster can't be loaded, so the scan can say so instead of losing the team. */
  roster(lg: League, team: Game["home"]): Promise<Player[]>;
  log(lg: League, p: Player): Promise<PlayerGame[]>;
}

export interface EstimatedGroup {
  m: Market;
  quotes: [];
}

/**
 * Props for every player in the given games, each at a line Flow estimates from the player's own numbers.
 * Skips any player and stat that already has a real price (`priced` holds "gameId|player|stat" keys).
 * Each entry is a group of sides (Over and Under, or Over only for yes/no props), like groupMarkets returns.
 */
const LINE_REASON: Record<string, string> = {
  "few-games": "Fewer than 8 games this season, so Flow can't guess a line.",
  "below-min": "Usually under the lowest line books post for this stat, so Flow skipped it.",
};

export async function estimatedMarkets(
  src: EstimateSource,
  games: Game[],
  date: string,
  priced: Set<string>,
): Promise<{ groups: EstimatedGroup[][]; drops: Drop[] }> {
  const jobs: { game: Game; player: Player }[] = [];
  const drops: Drop[] = [];
  const where = (g: Game) => `${g.away.code} @ ${g.home.code}`;
  for (const game of games) {
    const lg = game.league as League;
    for (const team of [game.home, game.away]) {
      let players: Player[];
      try {
        players = await src.roster(lg, team);
      } catch (e) {
        drops.push({
          stage: "roster",
          code: "roster-failed",
          reason: `Couldn't load the ${team.code} roster (${e instanceof Error ? e.message : String(e)}), so none of its players were rated.`,
          market: `${where(game)} · ${team.code} roster`,
          league: lg,
          gameId: game.id,
        });
        continue;
      }
      for (const player of players) {
        if (!propStats(lg, player.position).length) continue;
        jobs.push({ game, player });
      }
    }
  }
  const out: EstimatedGroup[][] = [];
  await mapLimit(jobs, 6, async ({ game, player }) => {
    const lg = game.league as League;
    const base = { league: lg, gameId: game.id, subject: player.name };
    let log: PlayerGame[];
    try {
      log = await src.log(lg, player);
    } catch (e) {
      drops.push({
        ...base,
        stage: "data",
        code: "log-failed",
        reason: `Couldn't load ${player.name}'s game log (${e instanceof Error ? e.message : String(e)}).`,
        market: `${where(game)} · ${player.name}`,
      });
      return;
    }
    const minRole = MIN_ROLE_MINUTES[lg];
    if (minRole != null) {
      const mins = log
        .slice(-10)
        .map((g) => g.minutes)
        .filter((x): x is number => x != null);
      if (mins.length < 5 || mean(mins) < minRole) {
        // Bench roles are expected; keep the log short by noting them once per player.
        drops.push({
          ...base,
          stage: "line",
          code: "small-role",
          reason:
            mins.length < 5
              ? `Played fewer than 5 of the last 10 games with minutes logged.`
              : `Averages ${Math.round(mean(mins))} ${lg === "NHL" ? "minutes on ice" : "minutes"} over the last 10, under ${minRole}.`,
          market: `${where(game)} · ${player.name}`,
        });
        return;
      }
    }
    for (const stat of propStats(lg, player.position)) {
      if (priced.has(pricedKey(game.id, player.name, stat))) continue;
      const rule = LINE_RULES[lg][stat];
      if (!rule) continue;
      const values = log.map((g) => g.stats[stat]).filter((v): v is number => v != null);
      const v = lineVerdict(values, rule);
      if (v.line == null) {
        const near = v.reason !== "few-games" ? v.nearest : undefined;
        const l10 = near != null ? last10(values, near) : null;
        drops.push({
          ...base,
          stage: "line",
          code: v.reason,
          reason: LINE_REASON[v.reason] ?? "No line.",
          market: `${where(game)} · ${player.name} ${near != null ? marketLabel({ kind: "prop", stat, side: l10?.side ?? "Over", line: near, subject: player.name }) : STAT_LABEL[stat].label}`,
          stat,
          side: l10?.side ?? null,
          line: near ?? null,
          last10Hits: l10?.hits ?? null,
          last10Games: l10?.games ?? null,
        });
        continue;
      }
      const line = v.line;
      const sides = rule.fixed != null ? ["Over"] : ["Over", "Under"];
      out.push(
        sides.map((side) => ({
          m: {
            date,
            game,
            kind: "prop" as const,
            subject: player.name,
            team: player.team,
            stat,
            side,
            line,
            estimated: true,
          },
          quotes: [],
        })),
      );
    }
  });
  return { groups: out, drops };
}

export const pricedKey = (gameId: string, player: string, stat: string) =>
  `${gameId}|${normName(player)}|${stat}`;
