import type { Board, BoardGame } from "@flow/core";
import { useEffect, useRef } from "react";
import { gamePlays, railGames } from "../lib/filters";
import { fmtTime, tzAbbr } from "../lib/format";
import { TeamLogo } from "./TeamLogo";

export function GameRail({
  board,
  league,
  game,
  past,
  tz,
  onGame,
  matches,
  shown,
}: {
  board: Board;
  /** while searching: matching plays per game id */
  matches?: Map<string, number>;
  /** while filters narrow the list: plays left per game id */
  shown?: Map<string, number>;
  league: string;
  game: string;
  past: boolean;
  tz: string;
  onGame: (id: string) => void;
}) {
  const games = railGames(board, league, matches);
  const plays = (g: BoardGame) => gamePlays(board, g, past);
  const rail = useRef<HTMLElement>(null);

  // Keep the picked game in view without moving the page.
  useEffect(() => {
    const el = rail.current;
    const card = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !card) return;
    const left = card.offsetLeft - el.offsetLeft;
    const right = left + card.offsetWidth;
    const pad = 48; // clears the fade on the right edge
    let to: number | null = null;
    if (left < el.scrollLeft) to = left;
    else if (right > el.scrollLeft + el.clientWidth - pad) to = right - el.clientWidth + pad;
    if (to == null) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: to, behavior: calm ? "auto" : "smooth" });
  }, [game, league]);
  // a new search starts the strip at the front, where the matching games are
  const searching = !!matches;
  useEffect(() => {
    rail.current?.scrollTo({ left: 0 });
  }, [searching, matches?.size]);
  const total = matches ? [...matches.values()].reduce((a, b) => a + b, 0) : 0;

  if (!board.games.length) return null;
  return (
    <div className="wrap">
      <nav className="rail" aria-label="Games" ref={rail}>
        <button className="game all" aria-pressed={game === "all"} onClick={() => onGame("all")}>
          <span className="g-top">
            <span>{league === "All" ? "All leagues" : league}</span>
          </span>
          <span className="g-teams">All games</span>
          <span className="g-n">
            {matches ? (
              <>
                <b>{total}</b> {total === 1 ? "match" : "matches"}
              </>
            ) : (
              <>
                {games.length} game{games.length === 1 ? "" : "s"}
              </>
            )}
          </span>
        </button>
        {games.map((g) => {
          const ps = plays(g);
          const settled = ps.filter((p) => p.result && !p.result.push);
          const won = settled.filter((p) => p.result!.won).length;
          const final = g.status === "final";
          const m = matches?.get(g.id) ?? 0;
          return (
            <button
              key={g.id}
              className={`game ${matches && !m ? "dim" : ""}`}
              aria-pressed={game === g.id}
              onClick={() => onGame(g.id)}
            >
              <span className="g-top">
                <span>{g.league}</span>
                <span>
                  {final
                    ? `Final ${g.awayScore ?? ""}–${g.homeScore ?? ""}`
                    : g.status === "live"
                      ? "Live"
                      : `${fmtTime(g.startTime, tz)} ${tzAbbr(tz)}`}
                </span>
              </span>
              <span className="g-teams">
                <TeamLogo team={g.away} size={22} />
                {g.away.code}
                <span className="at">@</span>
                <TeamLogo team={g.home} size={22} />
                {g.home.code}
              </span>
              <span className="g-n">
                {matches ? (
                  m ? (
                    <>
                      <b>{m}</b> {m === 1 ? "match" : "matches"}
                    </>
                  ) : (
                    "No matches"
                  )
                ) : !ps.length ? (
                  "No plays"
                ) : past && settled.length ? (
                  <>
                    <span className="rw">
                      {won}–{settled.length - won}
                    </span>{" "}
                    on {ps.length} {ps.length > 1 ? "plays" : "play"}
                  </>
                ) : shown ? (
                  <>
                    <b>{shown.get(g.id) ?? 0}</b> of {ps.length} {ps.length > 1 ? "plays" : "play"}
                  </>
                ) : (
                  <>
                    <b>{ps.length}</b> {ps.length > 1 ? "plays" : "play"}
                  </>
                )}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
