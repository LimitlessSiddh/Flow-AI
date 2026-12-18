import type { BoardGame, OddsFormat, PlaySummary } from "@flow/core";
import { ListPlus, X } from "lucide-react";
import type { ReactNode } from "react";
import { FormTape } from "../../../components/FormTape";
import { hits10, payout, PlayLogo } from "../../../components/starred/StarredPage";
import { fmtOdds, fmtValue, marketShort, pct0 } from "../../../lib/format";
import { Ico, Sheet } from "../../phone-ui";
import { rowWho } from "../board/PlayRow";

/** Two or three ticked plays in columns, one row per fact. Cyan marks who leads each row. */
export function CompareSheet({
  open,
  onClose,
  plays,
  games,
  fmt,
  onKeep,
  onScratch,
}: {
  open: boolean;
  onClose: () => void;
  plays: PlaySummary[];
  games: Map<string, BoardGame>;
  fmt: OddsFormat;
  onKeep: (p: PlaySummary) => void;
  onScratch: (p: PlaySummary) => void;
}) {
  const lead = (f: (p: PlaySummary) => number | null) => {
    const vals = plays.map(f).filter((v): v is number => v != null);
    const m = vals.length ? Math.max(...vals) : null;
    return (p: PlaySummary) => m != null && f(p) === m;
  };
  const rows: [string, (p: PlaySummary) => ReactNode, (p: PlaySummary) => boolean][] = [
    ["Flow Signal", (p) => <b className="ms-cmp-big">{p.signal ?? "—"}</b>, lead((p) => p.signal)],
    ["Flow chance", (p) => <b className="ms-cmp-big">{pct0(p.estimate)}</b>, lead((p) => p.estimate)],
    [
      "Odds",
      (p) =>
        p.price ? (
          <>
            <b>{fmtOdds(p.price.odds, fmt)}</b>
            <small>book {pct0(p.price.implied)}</small>
          </>
        ) : (
          <small>No price yet</small>
        ),
      lead(payout),
    ],
    [
      "Value",
      (p) => <b className={p.value == null ? "" : p.value >= 0 ? "pos" : "neg"}>{fmtValue(p.value)}</b>,
      lead((p) => p.value),
    ],
    [
      "Last 10",
      (p) => (
        <>
          <FormTape p={p} />
          <small>{hits10(p)} of 10</small>
        </>
      ),
      lead(hits10),
    ],
  ];
  return (
    <Sheet open={open} onClose={onClose} title="Side by side" cancel="Close" tall>
      <div className="ms-cmp" style={{ ["--n" as string]: plays.length }}>
        <div className="ms-cmp-row head">
          {plays.map((p) => {
            const g = games.get(p.gameId);
            return (
              <div key={p.id} className="ms-cmp-col">
                <PlayLogo p={p} game={g} size={32} />
                <b className="ms-cmp-who">{rowWho(p, g).who}</b>
                <small>{marketShort(p)}</small>
                {p.watch.length > 0 && <span className="flag watch">Watch</span>}
              </div>
            );
          })}
        </div>
        {rows.map(([label, cell, win]) => (
          <div key={label}>
            <p className="ms-cmp-label">{label}</p>
            <div className="ms-cmp-row">
              {plays.map((p) => (
                <div key={p.id} className={`ms-cmp-col${win(p) ? " win" : ""}`}>
                  {cell(p)}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="ms-cmp-row acts">
          {plays.map((p) => (
            <div key={p.id} className="ms-cmp-col">
              <button className="ms-act keep" onClick={() => onKeep(p)}>
                <Ico I={ListPlus} small />
                Keep
              </button>
              <button className="ms-act cut" onClick={() => onScratch(p)}>
                <Ico I={X} small />
                Scratch
              </button>
            </div>
          ))}
        </div>
        <p className="m-group-foot">Cyan marks who leads each row.</p>
      </div>
    </Sheet>
  );
}
