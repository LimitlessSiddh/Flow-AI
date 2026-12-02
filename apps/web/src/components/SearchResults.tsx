import type { Board, PlaySummary } from "@flow/core";
import type { SearchResult } from "../lib/search";
import { fmtTime } from "../lib/format";
import { TeamLogo, TeamPair } from "./TeamLogo";

export const BET_TABS = [
  ["all", "All"],
  ["prop", "Props"],
  ["moneyline", "Moneyline"],
  ["spread", "Spread"],
  ["total", "Total"],
] as const;
export type BetTab = (typeof BET_TABS)[number][0];

/** Who the search found, tonight's game for them, and bet-type tabs with counts. */
export function SearchResults({
  board,
  sr,
  base,
  tab,
  tz,
  onTab,
}: {
  board: Board;
  sr: SearchResult;
  /** matching plays before the bet-type tab */
  base: PlaySummary[];
  tab: BetTab;
  tz: string;
  onTab: (t: BetTab) => void;
}) {
  const one = sr.who.length === 1 ? sr.who[0] : undefined;
  const g = one?.code
    ? board.games.find((x) => x.home.code === one.code || x.away.code === one.code)
    : undefined;
  const vs = g && one ? (g.home.code === one.code ? `vs ${g.away.code}` : `at ${g.home.code}`) : "";
  const bets = sr.markets.map((m) => m.label).join(" · ");
  const shown = tab === "all" ? base.length : base.filter((p) => p.kind === tab).length;

  return (
    <div className="sres" aria-live="polite">
      <div className="sres-who">
        {one ? (
          <TeamLogo team={one.team} size={40} />
        ) : g ? (
          <TeamPair away={g.away} home={g.home} size={26} />
        ) : (
          <span className="sres-n">{shown}</span>
        )}
        <div className="sres-t">
          <div className="nm">
            {one ? one.name : sr.who.length ? sr.who.map((e) => e.short).join(", ") : "All plays"}
          </div>
          <div className="mt">
            <b>
              {shown} {shown === 1 ? "play" : "plays"}
            </b>
            {bets && <> · {bets}</>}
            {g && (
              <>
                {" "}
                · {one?.type === "player" ? `${one.code} ` : ""}
                {vs} · {fmtTime(g.startTime, tz)}
              </>
            )}
          </div>
        </div>
      </div>
      <div className="tabs sres-tabs" role="group" aria-label="Bet type">
        {BET_TABS.map(([k, l]) => {
          const n = k === "all" ? base.length : base.filter((p) => p.kind === k).length;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k}
              disabled={!n && k !== "all"}
              onClick={() => onTab(k)}
            >
              {l}
              <span className="k">{n}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
