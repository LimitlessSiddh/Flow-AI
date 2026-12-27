import { normName } from "@flow/data";
import type { PickRow } from "@flow/db";

/** Includes the league, since team codes repeat across leagues (DAL, MIN, UTAH, BOS...). */
export function playId(p: {
  date: string;
  league: string;
  kind: string;
  subject: string;
  stat?: string | null;
  side: string;
}) {
  return [
    p.date,
    p.league.toLowerCase(),
    p.kind,
    normName(p.subject).replace(/ /g, "-"),
    p.stat ?? "",
    normName(p.side),
  ]
    .filter(Boolean)
    .join(":");
}

/** The id Flow's play has for the market a pick is on, whether or not that play exists. */
export const pickMarketId = (
  p: Pick<PickRow, "playId" | "date" | "league" | "kind" | "subject" | "gameId" | "stat" | "side">,
) => p.playId ?? playId({ ...p, subject: p.kind === "total" ? (p.gameId ?? "") : p.subject });

export const MANUAL_BOOK = "betway";
