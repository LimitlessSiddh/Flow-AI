import type { OddsFormat, PickView, RecordReport, RecordSplit } from "@flow/core";
import { ChevronRight, Clock3 } from "lucide-react";
import { useState } from "react";
import { RESULT, recordText, unitsMoney, wlText } from "../../../components/record/RecordPage";
import { fmtDay, fmtMoney, fmtOdds, pct0, signedPct } from "../../../lib/format";
import { Ico, Segmented } from "../../phone-ui";
import { moneyTone, pickDays } from "./logic";

type SplitKey = "kind" | "league" | "tier" | "value";

/** Where Flow wins: the same bets split four ways, one split at a time so each row has room. */
export function Splits({ r, unit }: { r: RecordReport; unit: string }) {
  const [by, setBy] = useState<SplitKey>("kind");
  const rows: RecordSplit[] =
    by === "kind" ? r.byKind : by === "league" ? r.byLeague : by === "tier" ? r.byTier : r.byValue;
  return (
    <section className="m-section">
      <h2 className="m-h2">Where Flow wins</h2>
      <p className="m-note">
        The same {unit}s, split four ways. Profit is at ${r.stake} a {unit}.
      </p>
      <Segmented
        label="Split by"
        options={[
          { id: "kind", name: "Bet type" },
          { id: "league", name: "Sport" },
          { id: "tier", name: "Signal" },
          { id: "value", name: "Value" },
        ]}
        value={by}
        onChange={setBy}
      />
      <div className="m-group m-rgap">
        {rows.length === 0 && (
          <div className="m-cell">
            <span className="m-cell-l">Nothing yet</span>
          </div>
        )}
        {rows.map((x) => {
          const money = x.stats.priced ? unitsMoney(x.stats.units) : null;
          return (
            <div className="m-cell m-split" key={x.key}>
              <span className="m-cell-l">
                <span className="m-rtrunc">{x.label}</span>
                <small>
                  {pct0(x.stats.winRate)} win
                  {x.stats.priced && x.stats.roi != null ? ` · ROI ${signedPct(x.stats.roi)}` : ""}
                </small>
              </span>
              <span className="m-split-r">
                <b>
                  {wlText(x.stats)}
                  {x.stats.pending > 0 && (
                    <span className="m-wait" aria-label={`${x.stats.pending} waiting`}>
                      <Ico I={Clock3} small />
                      {x.stats.pending}
                    </span>
                  )}
                </b>
                <span className={money == null ? "na" : moneyTone(money)}>
                  {money == null ? "—" : fmtMoney(money)}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const DAYS_LISTED = 10;

/** Your bets by day. A day row folds open to its bets; a bet opens the edit sheet. */
export function Bets({
  r,
  fmt,
  onEdit,
}: {
  r: RecordReport;
  fmt: OddsFormat;
  onEdit: (p: PickView) => void;
}) {
  const days = pickDays(r.picks, r.byDay);
  const [open, setOpen] = useState<Set<string>>(() => new Set(days.slice(0, 1).map((d) => d.date)));
  const [all, setAll] = useState(false);
  const shown = all ? days : days.slice(0, DAYS_LISTED);
  const toggle = (d: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  return (
    <section className="m-section">
      <h2 className="m-h2">Your bets</h2>
      <p className="m-note">Tap a day to see its bets. Tap a bet to fix its price or result.</p>
      <div className="m-bets">
        {shown.map(({ date, picks, day }) => {
          const isOpen = open.has(date);
          return (
            <div key={date} className={`m-bday${isOpen ? " open" : ""}`}>
              <button className="m-bday-h" aria-expanded={isOpen} onClick={() => toggle(date)}>
                <Ico I={ChevronRight} small className="chev" />
                <span className="d">{fmtDay(date)}</span>
                <span className="rec">{day ? recordText(day.stats) : `${picks.length} bets`}</span>
                <b className={day?.stats.priced ? moneyTone(day.profit) : "na"}>
                  {day?.stats.priced ? fmtMoney(day.profit) : "—"}
                </b>
              </button>
              {isOpen && (
                <div className="m-group">
                  {picks.map((p) => (
                    <BetRow key={p.id} p={p} fmt={fmt} onEdit={() => onEdit(p)} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {days.length > DAYS_LISTED && (
        <button className="m-big quiet m-rgap" onClick={() => setAll((x) => !x)}>
          {all ? `Show the latest ${DAYS_LISTED} days` : `Show all ${days.length} days`}
        </button>
      )}
    </section>
  );
}

/** Three lines: who, the bet, then the price with the whole width to itself. Nothing is cut off with dots. */
function BetRow({ p, fmt, onEdit }: { p: PickView; fmt: OddsFormat; onEdit: () => void }) {
  const res = p.outcome ? RESULT[p.outcome]! : null;
  const prop = p.kind === "prop";
  const facts = [
    p.odds != null ? [fmtOdds(p.odds, fmt), p.priceLabel].filter(Boolean).join(" ") : "No price",
    p.estimate != null ? `Flow ${pct0(p.estimate)}${p.altFrom != null ? " your line" : ""}` : null,
    // clv is null when the closing price was for another line, so it can't be read against this bet
    p.closeOdds != null && p.clv != null && p.closeOdds !== p.odds
      ? `close ${fmtOdds(p.closeOdds, fmt)}`
      : null,
  ].filter((x) => x != null);
  return (
    <button className="m-cell m-bet" onClick={onEdit}>
      <span className="who">{prop ? p.subject : p.market}</span>
      <b className={`res ${res?.cls ?? "wait"}`}>
        {res ? res.text : "Waiting"}
        {p.gradedBy === "you" && <span className="by"> · you</span>}
      </b>
      <span className="what">{prop ? `${p.market} · ${p.league}` : p.league}</span>
      <span className={`won ${moneyTone(p.profit)}`}>{p.profit != null ? fmtMoney(p.profit) : "—"}</span>
      <small className="facts">
        {facts.map((x) => (
          <span key={x}>{x}</span>
        ))}
      </small>
    </button>
  );
}
