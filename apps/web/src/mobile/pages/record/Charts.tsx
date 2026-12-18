import type { RecordReport } from "@flow/core";
import { useState } from "react";
import {
  calibrationRows,
  hitText,
  profitWindow,
  recordText,
  signalRows,
  type HitView,
} from "../../../components/record/RecordPage";
import { fmtDay, fmtMoney } from "../../../lib/format";
import { load, save } from "../../../lib/store";
import { Segmented } from "../../phone-ui";
import { moneyTone } from "./logic";

/**
 * Hit rate by Flow's chance (or by Signal), one bar per range with a tick for what it should be.
 * No hover on a phone: tapping a row opens its story in the card under the chart.
 */
export function HitCard({ r }: { r: RecordReport }) {
  const [view, setView] = useState<HitView>(() => load<HitView>("flow-record-hits", "chance"));
  const [sel, setSel] = useState<number | null>(null);
  const pick = (v: HitView) => {
    setView(v);
    setSel(null);
    save("flow-record-hits", v);
  };
  const rows = view === "chance" ? calibrationRows(r.calibration.buckets) : signalRows(r.bySignal.buckets);
  const open = rows.find((x) => x.key === sel);
  return (
    <section className="m-section m-rc">
      <h2 className="m-h2">
        {view === "chance" ? "Are Flow's chances honest?" : "Does a higher Signal hit more?"}
      </h2>
      <p className="m-note">
        {view === "chance"
          ? "The bar is how often plays hit. The tick is the chance Flow gave them."
          : "The bar is how often plays hit. The tick is what they needed to make money at their prices."}
      </p>
      <Segmented
        label="Group plays by"
        options={[
          { id: "chance", name: "Flow's chance" },
          { id: "signal", name: "Flow Signal" },
        ]}
        value={view}
        onChange={pick}
      />
      <div className="m-rc-legend" aria-hidden>
        <span>
          <i className="bar" />
          Hit rate
        </span>
        <span>
          <i className="tick" />
          {view === "chance" ? "Flow's chance" : "Needed to profit"}
        </span>
      </div>
      <div className="m-rc-hits" role="list">
        {rows.map((b) => (
          <button
            key={b.key}
            role="listitem"
            className="m-rc-hit"
            aria-pressed={b.key === sel}
            aria-label={`${b.label}: ${b.tip}`}
            disabled={!b.n}
            onClick={() => setSel(b.key === sel ? null : b.key)}
          >
            <span className="l">{b.label}</span>
            <span className="track" aria-hidden>
              {b.actual != null && <i className="bar" style={{ width: `${b.actual * 100}%` }} />}
              {b.mark != null && <i className="tick" style={{ left: `${b.mark * 100}%` }} />}
            </span>
            <span className="n">{hitText(b.hits, b.n)}</span>
          </button>
        ))}
      </div>
      <p className={`m-rc-tip${open ? " on" : ""}`} aria-live="polite">
        {open ? (
          <>
            <b>{open.label}.</b> {open.tip}
          </>
        ) : (
          "Tap a row to see what's behind it."
        )}
      </p>
    </section>
  );
}

/** The last 30 days as bars around a zero line: mint above, rose below. Tap a day for its record and money. */
export function ProfitCard({ r, unit }: { r: RecordReport; unit: string }) {
  const { shown, priced, total, up, span, best, worst } = profitWindow(r.byDay, r.profit);
  const [sel, setSel] = useState<string | null>(null);
  const day = shown.find((d) => d.date === sel);
  return (
    <section className="m-section m-rc">
      <div className="m-rc-h">
        <h2 className="m-h2">Profit by day</h2>
        {priced.length > 0 && <b className={`m-rc-total ${moneyTone(total)}`}>{fmtMoney(total)}</b>}
      </div>
      <p className="m-note">
        {best && worst
          ? `Best day ${fmtMoney(best.profit)}. Worst day ${fmtMoney(worst.profit)}.`
          : `Shows up once a ${unit} with a price is graded.`}
      </p>
      {shown.length > 0 && (
        <>
          <div className="m-pbd" style={{ ["--zero" as string]: `${(up / span) * 100}%` }}>
            {shown.map((d) => {
              const h = d.stats.priced ? (Math.abs(d.profit) / span) * 100 : 0;
              return (
                <button
                  key={d.date}
                  className="m-pbd-col"
                  aria-pressed={d.date === sel}
                  aria-label={`${fmtDay(d.date)}: ${recordText(d.stats)}${d.stats.priced ? `, ${fmtMoney(d.profit)}` : ""}`}
                  onClick={() => setSel(d.date === sel ? null : d.date)}
                >
                  <i
                    className={d.profit >= 0 ? "pos" : "neg"}
                    style={{ height: `${Math.max(h, d.stats.priced ? 1.5 : 0)}%` }}
                  />
                </button>
              );
            })}
          </div>
          <div className="m-pbd-x" aria-hidden>
            <span>{fmtDay(shown[0]!.date)}</span>
            <span>{fmtDay(shown[shown.length - 1]!.date)}</span>
          </div>
          <div className={`m-rc-day${day ? " on" : ""}`} aria-live="polite">
            {day ? (
              <>
                <span className="d">{fmtDay(day.date)}</span>
                <span className="rec">{recordText(day.stats)}</span>
                <b className={day.stats.priced ? moneyTone(day.profit) : ""}>
                  {day.stats.priced ? fmtMoney(day.profit) : "No price"}
                </b>
              </>
            ) : (
              <span className="d">Tap a bar to see that day.</span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
