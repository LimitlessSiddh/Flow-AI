import type { BoardBook, BoardGame, OddsFormat, PlaySummary } from "@flow/core";
import { Star } from "lucide-react";
import { BookCell } from "../../../components/BookCell";
import { FormTape, rowNote } from "../../../components/FormTape";
import { resultText } from "../../../components/PlayList";
import { TeamLogo, TeamPair } from "../../../components/TeamLogo";
import { fmtOdds, fmtTime, fmtValue, marketShort } from "../../../lib/format";

/** Who a row is about: the player, the team, or "AWY @ HOM" for a game total. */
export function rowWho(p: PlaySummary, game: BoardGame | undefined) {
  const team = game && p.team ? (p.team === game.home.code ? game.home : game.away) : undefined;
  const who =
    p.kind === "total"
      ? `${game?.away.code ?? ""} @ ${game?.home.code ?? ""}`
      : p.kind === "prop"
        ? p.subject
        : (team?.name ?? p.subject);
  return { team, who };
}

/**
 * A play on the phone: logo, who, the pick with its price, then the form tape. Signal and value sit on the
 * right where the thumb doesn't cover them. The whole row opens the evidence; the star is its own 44 pt target.
 */
export function PlayRow({
  p,
  game,
  past,
  book,
  fmt,
  tz,
  onOpen,
  onStar,
}: {
  p: PlaySummary;
  game: BoardGame | undefined;
  past: boolean;
  book?: BoardBook;
  fmt: OddsFormat;
  tz: string;
  onOpen: () => void;
  onStar: () => void;
}) {
  const { team, who } = rowWho(p, game);
  const opp = game
    ? p.team
      ? p.team === game.home.code
        ? `vs ${game.away.code}`
        : `at ${game.home.code}`
      : `${game.away.code} @ ${game.home.code}`
    : p.league;
  const t = p.tier?.toLowerCase() ?? "mild";
  return (
    <div className={`m-row${p.saved ? " is-star" : ""}`} data-play={p.id}>
      <button className="m-row-main" onClick={onOpen}>
        <span className="m-row-logo">
          {team ? (
            <TeamLogo team={team} size={36} />
          ) : (
            <TeamPair away={game?.away} home={game?.home} size={22} />
          )}
        </span>
        <span className="m-row-text">
          <span className="m-row-who">{who}</span>
          <span className="m-row-pick">
            {marketShort(p)}
            {book && p.at?.state === "on" ? null : p.price ? (
              <b> · {fmtOdds(p.price.odds, fmt)}</b>
            ) : p.lineSource === "estimated" ? (
              <span className="est"> · est. line</span>
            ) : null}
          </span>
          {book && (
            <span className="m-row-book">
              {book.title} <BookCell p={p} book={book} fmt={fmt} />
            </span>
          )}
          <span className="m-row-meta">
            {opp}
            {game ? ` · ${fmtTime(game.startTime, tz)}` : ""}
            {p.watch.length > 0 && <span className="flag watch">Watch</span>}
            {p.streakPass && <span className="flag pass">Beats rating rule</span>}
            {p.star?.stage === "list" && <span className="flag on">Final list</span>}
          </span>
          {past && p.result ? (
            <span className={`m-row-res ${p.result.push ? "" : p.result.won ? "won" : "lost"}`}>
              <b>{p.result.push ? "Void" : p.result.won ? "Won" : "Lost"}</b> {resultText(p)}
            </span>
          ) : (
            <span className="m-row-tape">
              <FormTape p={p} />
              {rowNote(p)}
            </span>
          )}
        </span>
        <span className="m-row-score">
          <span className={`sig ${t}`}>{p.signal ?? "—"}</span>
          <span className={`val ${p.value == null ? "na" : p.value >= 0 ? "pos" : "neg"}`}>
            {fmtValue(p.value)}
          </span>
        </span>
      </button>
      <button
        className="m-row-star"
        aria-pressed={p.saved}
        aria-label={`${p.saved ? "Unstar" : "Star"} ${p.subject}`}
        onClick={onStar}
      >
        <Star className="m-i s" strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}
