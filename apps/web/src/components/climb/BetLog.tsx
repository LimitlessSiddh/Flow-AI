import { payoutMultiple, type ClimbEntry, type ClimbResult } from "@flow/core";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock3,
  Minus,
  Pencil,
  Scale,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { fmtCents, fmtDay } from "../../lib/format";
import { parlayName } from "./words";

export type BetEntry = Extract<ClimbEntry, { type: "bet" }>;

const RESULT: Record<ClimbResult, { label: string; tone: string; Leg: LucideIcon }> = {
  won: { label: "Hit", tone: "pos", Leg: Check },
  // which leg missed isn't saved, so a missed parlay doesn't blame one
  lost: { label: "Missed", tone: "neg", Leg: Minus },
  open: { label: "Open", tone: "", Leg: Clock3 },
};
const FIRST = 3;

/** Every parlay with what was in it, and the level changes between them. Newest first. */
export function BetLog({
  entries,
  busy,
  onEdit,
  onSettle,
  onUndo,
}: {
  entries: ClimbEntry[];
  busy: boolean;
  onEdit: (bet: BetEntry) => void;
  onSettle: (bet: BetEntry, result: "won" | "lost") => void;
  onUndo: (entry: ClimbEntry) => void;
}) {
  const [all, setAll] = useState(false);
  const lastMove = entries.find((e) => e.type === "cash" || e.type === "drop")?.id;
  if (!entries.length)
    return (
      <div className="empty">
        <b>No bets yet.</b>Add the first parlay and the climb starts.
      </div>
    );
  return (
    <>
      <ul className="cl-log">
        {(all ? entries : entries.slice(0, FIRST)).map((e) =>
          e.type === "bet" ? (
            <Bet key={e.id} e={e} busy={busy} onEdit={onEdit} onSettle={onSettle} />
          ) : (
            <Move
              key={e.id}
              e={e}
              busy={busy}
              onUndo={e.type === "adjust" || e.id === lastMove ? onUndo : undefined}
            />
          ),
        )}
      </ul>
      {entries.length > FIRST && (
        <button type="button" className="linkbtn cl-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${entries.length}`}
        </button>
      )}
    </>
  );
}

function Bet({
  e,
  busy,
  onEdit,
  onSettle,
}: {
  e: BetEntry;
  busy: boolean;
  onEdit: (bet: BetEntry) => void;
  onSettle: (bet: BetEntry, result: "won" | "lost") => void;
}) {
  const { label, tone, Leg } = RESULT[e.result];
  const multiple = payoutMultiple(e.stake, e.pays);
  return (
    <li className={`cl-slip ${tone}`}>
      <div className="cl-row">
        <b>{parlayName(e.legs.length)}</b>
        {multiple && <span className="cl-mult">{multiple}x</span>}
      </div>
      <ul className="cl-legs">
        {e.legs.map((leg, i) => (
          <li key={i}>
            <Leg className="ico" aria-hidden="true" />
            {leg}
          </li>
        ))}
      </ul>
      <dl className="cl-pay">
        <div>
          <dt>Stake</dt>
          <dd>{fmtCents(e.stake)}</dd>
        </div>
        <div>
          <dt>{e.result === "open" ? "Could return" : "Return"}</dt>
          <dd className="ret">{fmtCents(e.result === "lost" ? 0 : e.pays)}</dd>
        </div>
      </dl>
      {e.result === "open" && (
        <div className="cl-acts">
          <button type="button" className="tb" disabled={busy} onClick={() => onSettle(e, "won")}>
            <Check className="ico" />
            It hit
          </button>
          <button type="button" className="tb" disabled={busy} onClick={() => onSettle(e, "lost")}>
            <X className="ico" />
            It missed
          </button>
        </div>
      )}
      <div className="cl-row foot">
        <span>
          <b className="cl-res">{label}</b>
          {` · ${fmtDay(e.date)}`}
          {e.note && ` · ${e.note}`}
        </span>
        <button
          type="button"
          className="tb icon"
          aria-label={`Edit the ${fmtCents(e.stake)} bet from ${fmtDay(e.date)}`}
          onClick={() => onEdit(e)}
        >
          <Pencil className="ico" />
        </button>
      </div>
    </li>
  );
}

function Move({
  e,
  busy,
  onUndo,
}: {
  e: Exclude<ClimbEntry, BetEntry>;
  busy: boolean;
  onUndo?: (entry: ClimbEntry) => void;
}) {
  const [Icon, tone, text] =
    e.type === "cash"
      ? ([ArrowUp, "pos", `Level ${e.level} done. Took out ${fmtCents(e.amount)}`] as const)
      : e.type === "drop"
        ? ([ArrowDown, "neg", `Back to level ${e.level - 1}`] as const)
        : ([Scale, "", `Balance corrected by ${e.amount > 0 ? "+" : ""}${fmtCents(e.amount)}`] as const);
  return (
    <li className="cl-move">
      <Icon className={`ico ${tone}`} aria-hidden="true" />
      <span>
        <b>{text}</b>
        <small>{fmtDay(e.date)}</small>
      </span>
      {onUndo && (
        <button type="button" className="tb" disabled={busy} onClick={() => onUndo(e)}>
          <Undo2 className="ico" />
          Undo
        </button>
      )}
    </li>
  );
}
