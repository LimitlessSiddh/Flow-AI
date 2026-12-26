import type { BoardBook, OddsFormat, PlaySummary } from "@flow/core";
import { Check } from "lucide-react";
import { fmtOdds } from "../lib/format";

/** One play at your sportsbook: a check and the price, the line it has instead, or that it isn't there. */
export function BookCell({ p, book, fmt }: { p: PlaySummary; book: BoardBook; fmt: OddsFormat }) {
  const at = p.at;
  if (at?.state === "on")
    return (
      <span className="bkc on">
        <Check className="ico" strokeWidth={2.5} aria-hidden />
        <span className="sr-only">On {book.title} at </span>
        <b>{fmtOdds(at.odds, fmt)}</b>
      </span>
    );
  if (at?.state === "line")
    return (
      <span className="bkc line">
        <b>{fmtOdds(at.odds, fmt)}</b>
        <small>
          {p.side === "Over" || p.side === "Under" ? `${p.side} ` : ""}
          {at.line}
        </small>
      </span>
    );
  return <span className="bkc off">{at ? "Not listed" : "Not checked"}</span>;
}
