import { CUT_REASONS, type BoardGame, type OddsFormat, type PlaySummary } from "@flow/core";
import { Check, Link2, ListPlus, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";
import { FormTape } from "../../../components/FormTape";
import { gameLine, hits10, Outcome, PlayLogo } from "../../../components/starred/StarredPage";
import { rowWho } from "../board/PlayRow";
import { fmtOdds, fmtValue, marketShort, pct0 } from "../../../lib/format";
import { Ico } from "../../phone-ui";

const best = (on: boolean, v: ReactNode) => (on ? <span className="ms-best">{v}</span> : v);

/**
 * A play in review. Tap opens its evidence; Keep and Scratch sit on the right in thumb reach.
 * In Select mode the whole row ticks instead, like Mail.
 */
export function ReviewRow({
  p,
  game,
  fmt,
  tz,
  mate,
  lead,
  selecting,
  ticked,
  onOpen,
  onTick,
  onKeep,
  onScratch,
}: {
  p: PlaySummary;
  game: BoardGame | undefined;
  fmt: OddsFormat;
  tz: string;
  /** number of the final-list play from the same game, or 0 */
  mate: number;
  lead: (k: "odds" | "chance" | "value" | "signal", p: PlaySummary) => boolean;
  selecting: boolean;
  ticked: boolean;
  onOpen: () => void;
  onTick: () => void;
  onKeep: () => void;
  onScratch: () => void;
}) {
  const t = p.tier?.toLowerCase() ?? "mild";
  return (
    <div className={`ms-row${ticked ? " ticked" : ""}${selecting ? " selecting" : ""}`}>
      <button
        className="ms-row-main"
        onClick={selecting ? onTick : onOpen}
        aria-pressed={selecting ? ticked : undefined}
        aria-label={selecting ? `${ticked ? "Untick" : "Tick"} ${p.subject}` : undefined}
      >
        {selecting && (
          <span className="ms-tick" aria-hidden>
            {ticked && <Check className="m-i s" strokeWidth={2.5} />}
          </span>
        )}
        <span className="ms-logo">
          <PlayLogo p={p} game={game} size={36} />
        </span>
        <span className="ms-text">
          <span className="ms-who">{rowWho(p, game).who}</span>
          <span className="ms-pick">{marketShort(p)}</span>
          <span className="ms-meta">
            {gameLine(p, game, tz)}
            {p.watch.length > 0 && <span className="flag watch">Watch</span>}
          </span>
          {mate > 0 && (
            <span className="ms-same">
              <Ico I={Link2} small />
              Same game as #{mate} on your list
            </span>
          )}
          {!p.price && p.estimate == null && p.value == null ? (
            <span className="ms-noprice">No price yet. Tap to add yours.</span>
          ) : (
            <span className="ms-nums">
              <span>
                {p.price ? (
                  best(lead("odds", p), fmtOdds(p.price.odds, fmt))
                ) : (
                  <span className="est">est.</span>
                )}
                <small>{p.price ? `book ${pct0(p.price.implied)}` : "no price"}</small>
              </span>
              <span>
                {best(lead("chance", p), pct0(p.estimate))}
                <small>Flow chance</small>
              </span>
              <span className={p.value == null ? "" : p.value >= 0 ? "pos" : "neg"}>
                {best(lead("value", p), fmtValue(p.value))}
                <small>Value</small>
              </span>
            </span>
          )}
          <span className="ms-tape">
            <FormTape p={p} />
            <small>{hits10(p)} of 10</small>
          </span>
        </span>
        <span className={`ms-sig sig ${t}`}>{best(lead("signal", p), p.signal ?? "—")}</span>
      </button>
      {!selecting && (
        <span className="ms-acts">
          <button className="ms-act keep" aria-label={`Keep ${p.subject}`} onClick={onKeep}>
            <Ico I={ListPlus} small />
            Keep
          </button>
          <button className="ms-act cut" aria-label={`Scratch ${p.subject}`} onClick={onScratch}>
            <Ico I={X} small />
            Scratch
          </button>
        </span>
      )}
    </div>
  );
}

/** A play on the final list, numbered. The X sends it back to review. */
export function ListRow({
  p,
  n,
  game,
  fmt,
  onOpen,
  onUnkeep,
}: {
  p: PlaySummary;
  n: number;
  game: BoardGame | undefined;
  fmt: OddsFormat;
  onOpen: () => void;
  onUnkeep: () => void;
}) {
  return (
    <li className="ms-li">
      <button className="ms-li-main" onClick={onOpen}>
        <span className="ms-li-n">{n}</span>
        <PlayLogo p={p} game={game} size={30} />
        <span className="ms-text">
          <span className="ms-whorow">
            <span className="ms-who">{rowWho(p, game).who}</span>
            <Outcome p={p} />
          </span>
          <span className="ms-pick">{marketShort(p)}</span>
        </span>
        <span className="ms-li-r">
          <b>{p.price ? fmtOdds(p.price.odds, fmt) : "est."}</b>
          <small className={p.pick ? "logged" : undefined}>{p.pick ? "Logged" : pct0(p.estimate)}</small>
        </span>
      </button>
      <button
        className="m-iconbtn ms-li-x"
        aria-label={`Move ${p.subject} back to review`}
        onClick={onUnkeep}
      >
        <Ico I={X} small />
      </button>
    </li>
  );
}

/** A scratched play: how it turned out, why you cut it (optional), and Restore. */
export function CutRow({
  p,
  game,
  fmt,
  onOpen,
  onReason,
  onRestore,
}: {
  p: PlaySummary;
  game: BoardGame | undefined;
  fmt: OddsFormat;
  onOpen: () => void;
  onReason: (r: string) => void;
  onRestore: () => void;
}) {
  return (
    <div className="ms-cut">
      <div className="ms-cut-top">
        <button className="ms-li-main" onClick={onOpen}>
          <PlayLogo p={p} game={game} size={30} />
          <span className="ms-text">
            <span className="ms-whorow">
              <span className="ms-who">{rowWho(p, game).who}</span>
              <Outcome p={p} />
            </span>
            <span className="ms-pick">
              {[
                marketShort(p),
                p.price ? fmtOdds(p.price.odds, fmt) : "no price",
                p.estimate != null ? pct0(p.estimate) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </button>
        <button className="ms-restore" onClick={onRestore}>
          <Ico I={RotateCcw} small />
          Restore
        </button>
      </div>
      <div className="m-chips ms-why" role="group" aria-label={`Why you scratched ${p.subject}`}>
        {CUT_REASONS.map((r) => (
          <button key={r} className="m-chip" aria-pressed={p.star?.reason === r} onClick={() => onReason(r)}>
            {r}
          </button>
        ))}
      </div>
    </div>
  );
}
