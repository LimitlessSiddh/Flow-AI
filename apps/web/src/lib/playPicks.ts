import { POSITION_GROUPS, positionGroup, UNKNOWN_POSITION, type League, type PlaySummary } from "@flow/core";

/**
 * Prop type and position picks. Every sport has its own, so a pick is saved with its sport: "NHL:points" and
 * "NBA:points" are two different picks.
 */
export const LEAGUES: readonly League[] = ["NBA", "NFL", "NHL"];

/** The props Flow scans in each sport, in the order bettors look for them. */
export const PROP_TYPES: Record<League, readonly { key: string; label: string }[]> = {
  NBA: [
    { key: "points", label: "Points" },
    { key: "rebounds", label: "Rebounds" },
    { key: "assists", label: "Assists" },
    { key: "threes", label: "Threes" },
  ],
  NFL: [
    { key: "passYds", label: "Passing yards" },
    { key: "rushYds", label: "Rushing yards" },
    { key: "recYds", label: "Receiving yards" },
    { key: "receptions", label: "Receptions" },
    { key: "anytimeTd", label: "Touchdown" },
  ],
  NHL: [
    { key: "points", label: "Points" },
    { key: "shots", label: "Shots on goal" },
    { key: "goals", label: "Goals" },
  ],
};

const UNKNOWN = { key: UNKNOWN_POSITION, label: "Position unknown" };
export const positionsIn = (lg: League) => [...POSITION_GROUPS[lg], UNKNOWN];

export const pickId = (league: string, key: string) => `${league}:${key}`;
export const pickLeague = (id: string) => id.slice(0, id.indexOf(":"));

const LABELS = new Map(
  LEAGUES.flatMap((lg) =>
    (["prop", "position"] as const).flatMap((dim) =>
      (dim === "prop" ? PROP_TYPES[lg] : positionsIn(lg)).map(
        (o) => [`${dim}|${pickId(lg, o.key)}`, o.label] as const,
      ),
    ),
  ),
);
export const propLabel = (id: string) => LABELS.get(`prop|${id}`);
export const positionLabel = (id: string) => LABELS.get(`position|${id}`);

export const propIdOf = (p: PlaySummary, league: string) => pickId(league, p.stat ?? "");
export const positionIdOf = (p: PlaySummary, league: string) =>
  pickId(league, positionGroup(league, p.position));

/**
 * Does a play fit the picks? Picks only narrow their own sport: with NHL defense and NBA points picked, you see
 * both. A sport with no picks drops out, unless `keepOthers` (a search, which looks across every sport).
 */
export function fitsPicks(
  p: PlaySummary,
  league: string,
  props: readonly string[],
  positions: readonly string[],
  keepOthers: boolean,
): boolean {
  if (!props.length && !positions.length) return true;
  const here = (ids: readonly string[]) => ids.filter((id) => pickLeague(id) === league);
  const pr = here(props);
  const po = here(positions);
  if (!pr.length && !po.length) return keepOthers;
  return (
    p.kind === "prop" &&
    (!pr.length || pr.includes(propIdOf(p, league))) &&
    (!po.length || po.includes(positionIdOf(p, league)))
  );
}
