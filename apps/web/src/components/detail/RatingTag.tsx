import type { PlayerRating } from "@flow/core";
import { fmtDay } from "../../lib/format";

/** "NBA 2K27" -> "2K27", "Madden NFL 27" -> "Madden 27", "NHL 27" stays. */
export function shortGame(game: string): string {
  return game
    .replace(/^NBA\s+/i, "")
    .replace(/\s+NFL\s+/i, " ")
    .trim();
}

/** The player's overall in their league's video game, beside the name. Reference only. */
export function RatingTag({ rating, league }: { rating: PlayerRating | null; league: string }) {
  if (!rating) {
    const game = league === "NBA" ? "2K" : league === "NFL" ? "Madden" : "NHL";
    return (
      <span className="rtag none" title={`No ${game} rating found for this player`}>
        <span className="rtag-game">{game}</span>
        <span className="rtag-ovr">–</span>
      </span>
    );
  }
  const asOf = fmtDay(rating.updatedAt.slice(0, 10));
  return (
    <span
      className="rtag"
      title={`${rating.game} overall ${rating.overall}. From ${rating.source}, checked ${asOf}.`}
      aria-label={`${rating.game} overall ${rating.overall}`}
    >
      <span className="rtag-game">{shortGame(rating.game)}</span>
      <span className="rtag-ovr">{rating.overall}</span>
    </span>
  );
}
