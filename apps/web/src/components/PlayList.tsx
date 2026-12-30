import type { Board, BoardBook, BoardGame, OddsFormat, PlaySummary } from "@flow/core";
import { Star } from "lucide-react";
import { fmtNum, fmtOdds, fmtTime, fmtValue, marketShort } from "../lib/format";
import type { FilterState } from "../lib/filters";
import { BookCell } from "./BookCell";
import { FormTape, rowNote } from "./FormTape";
import { TeamLogo, TeamPair } from "./TeamLogo";

export function resultText(p: PlaySummary): string {
  const r = p.result!;
  if (r.push) return r.value == null ? "Didn't play, usually voided" : "Push";
  const v = r.value ?? 0;
  if (p.stat === "anytimeTd") return v ? "Scored" : "Didn't score";
  if (p.kind === "moneyline") return `${v > 0 ? "Won" : "Lost"} by ${Math.abs(v)}`;
  if (p.kind === "spread") return `${p.subject} ${v > 0 ? "won" : "lost"} the game by ${Math.abs(v)}`;
  return `Final ${fmtNum(p, v)} ${p.unit}`;
}

function Row({
  p,
  game,
  selected,
  past,
  book,
  fmt,
  tz,
  onSelect,
  onStar,
  onHover,
}: {
  p: PlaySummary;
  game: BoardGame | undefined;
  selected: boolean;
  past: boolean;
  book: BoardBook | undefined;
  fmt: OddsFormat;
  tz: string;
  onSelect: () => void;
  onStar: () => void;
  onHover: (id: string | null) => void;
}) {
  const team = game && p.team ? (p.team === game.home.code ? game.home : game.away) : undefined;
  const opp = game
    ? p.team
      ? p.team === game.home.code
        ? `vs ${game.away.code}`
        : `at ${game.home.code}`
      : `${game.away.code} @ ${game.home.code}`
    : p.league;
  const time = game ? fmtTime(game.startTime, tz) : "";
  // at your book the price sits in its own column, so the pick only carries a backup price
  const price =
    book && p.at?.state === "on" ? null : p.price ? (
      ` · ${fmtOdds(p.price.odds, fmt)}`
    ) : p.lineSource === "estimated" ? (
      <span className="est"> · est. line</span>
    ) : (
      ""
    );
  const who =
    p.kind === "total"
      ? `${game?.away.code ?? ""} @ ${game?.home.code ?? ""}`
      : p.kind === "prop"
        ? p.subject
        : (team?.name ?? p.subject);
  const flags = (
    <>
      {p.watch.length > 0 && (
        <>
          {" · "}
          <span className="flag watch">Watch</span>
        </>
      )}
      {p.streakPass && (
        <>
          {" · "}
          <span className="flag pass" title={p.streakPass}>
            Beats rating rule
          </span>
        </>
      )}
      {p.star?.stage === "list" && (
        <>
          {" · "}
          <span className="flag on">On final list</span>
        </>
      )}
    </>
  );
  const t = p.tier?.toLowerCase() ?? "mild";
  return (
    <div
      className={`prow ${p.saved ? "is-star" : ""}`}
      aria-current={selected}
      data-play={p.id}
      onMouseEnter={() => onHover(p.id)}
      onMouseLeave={() => onHover(null)}
    >
      <button
        className="star"
        aria-pressed={p.saved}
        aria-label={`${p.saved ? "Unstar" : "Star"} ${p.subject}`}
        title={p.saved ? "Unstar (S)" : "Star (S)"}
        onClick={onStar}
      >
        <Star className="ico" />
      </button>
      <button className="row" aria-current={selected} onClick={onSelect}>
        <span className="who">
          {team ? (
            <TeamLogo team={team} size={34} />
          ) : (
            <TeamPair away={game?.away} home={game?.home} size={21} />
          )}
          <span className="wt">
            <div className="n">{who}</div>
            <div className="m">
              {marketShort(p)}
              {price}
            </div>
            {book && (
              <div className="m-bk">
                {book.title} <BookCell p={p} book={book} fmt={fmt} />
              </div>
            )}
            <div className="g">
              {opp} · {time}
              {flags}
            </div>
          </span>
        </span>
        <span className="c-pick">
          {marketShort(p)}
          {price}
          {price && p.price && !p.isPreferredBook && <span className="bk"> · {p.price.bookTitle}</span>}
        </span>
        <span className="c-game">
          {opp} · {time}
          {flags}
        </span>
        <span className="tapebox">
          {past && p.result ? (
            <span className={`res ${p.result.push ? "" : p.result.won ? "won" : "lost"}`}>
              <b>{p.result.push ? "Void" : p.result.won ? "Won" : "Lost"}</b>
              <small>{resultText(p)}</small>
            </span>
          ) : (
            <>
              <FormTape p={p} />
              {rowNote(p)}
            </>
          )}
        </span>
        {book && (
          <span className="c-book">
            <BookCell p={p} book={book} fmt={fmt} />
          </span>
        )}
        <span className={`sig ${t}`} title={p.tier ?? ""}>
          {p.signal ?? "—"}
        </span>
        <span className={`val ${p.value == null ? "na" : p.value >= 0 ? "pos" : "neg"}`}>
          {fmtValue(p.value)}
        </span>
      </button>
    </div>
  );
}

export function PlayList({
  board,
  plays,
  f,
  sel,
  past,
  fmt,
  tz,
  onSelect,
  onStar,
  onHover,
  emptyHint,
  book,
  picker,
  groups,
  head = true,
  onReset,
}: {
  board: Board;
  plays: PlaySummary[];
  /** your sportsbook; without one the list has no book column */
  book?: BoardBook;
  /** the book column's heading */
  picker?: React.ReactNode;
  /** split the list under small headings (a team search: game lines, then player props) */
  groups?: { label: string; plays: PlaySummary[] }[];
  /** the count line above the columns; a search shows its own */
  head?: boolean;
  /** turns every narrowing filter off; undefined when none is on */
  onReset?: () => void;
  f: FilterState;
  sel: string | null;
  past: boolean;
  fmt: OddsFormat;
  tz: string;
  onSelect: (id: string) => void;
  onStar: (p: PlaySummary) => void;
  onHover: (id: string | null) => void;
  emptyHint: React.ReactNode;
}) {
  const g = f.game !== "all" ? board.games.find((x) => x.id === f.game) : undefined;
  const games = new Map(board.games.map((x) => [x.id, x]));
  return (
    <div className={book ? "plist has-book" : "plist"}>
      <div className="listhead">
        <h2>
          {head && (
            <span>
              {plays.length} {plays.length === 1 ? "play" : "plays"}
              {g ? ` · ${g.away.code} @ ${g.home.code}` : ""}
            </span>
          )}
          {onReset && (
            <button type="button" className="fclear" onClick={onReset}>
              Clear filters
            </button>
          )}
        </h2>
        <span className="lh-x">Pick</span>
        <span className="lh-x">Game</span>
        <span>{past ? "Result" : "Last 10"}</span>
        {book && picker}
        <span>Signal</span>
        <span>Value</span>
      </div>
      <div>
        {plays.length ? (
          (groups ?? [{ label: "", plays }]).map((grp) => (
            <div
              key={grp.label || "all"}
              role={grp.label ? "group" : undefined}
              aria-label={grp.label || undefined}
            >
              {grp.label && (
                <div className="lgrp">
                  {grp.label}
                  <span>{grp.plays.length}</span>
                </div>
              )}
              {grp.plays.map((p) => (
                <Row
                  key={p.id}
                  p={p}
                  game={games.get(p.gameId)}
                  selected={sel === p.id}
                  past={past}
                  book={book}
                  fmt={fmt}
                  tz={tz}
                  onSelect={() => onSelect(p.id)}
                  onStar={() => onStar(p)}
                  onHover={onHover}
                />
              ))}
            </div>
          ))
        ) : (
          <div className="empty">{emptyHint}</div>
        )}
      </div>
      {board.leftOff.length > 0 && (
        <details className="supp">
          <summary>
            {board.leftOff.length} {board.leftOff.length === 1 ? "market" : "markets"} left off the board
          </summary>
          <ul>
            {board.leftOff.map((l, i) => (
              <li key={i}>
                <b>{l.market}.</b> {l.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
