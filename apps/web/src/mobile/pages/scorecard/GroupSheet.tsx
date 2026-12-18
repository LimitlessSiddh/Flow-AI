import type { OddsFormat, ScorecardSegment } from "@flow/core";
import { n0, pctText, signed, tone, VerdictPill, why } from "../../../components/scorecard/ScorecardPage";
import { RangeBar } from "../../../components/scorecard/charts";
import { fmtDay, fmtOdds } from "../../../lib/format";
import { Sheet } from "../../phone-ui";
import { PhoneTrend } from "./charts";

/** One group of plays in detail: why it got its verdict, the numbers, ROI over time and the latest results. */
export function GroupSheet({
  seg,
  fmt,
  onClose,
}: {
  seg: ScorecardSegment | null;
  fmt: OddsFormat;
  onClose: () => void;
}) {
  const s = seg?.score;
  return (
    <Sheet open={!!seg} onClose={onClose} title={seg ? seg.label : ""} cancel="Done">
      {seg && s && (
        <div className="msc-group">
          <div className="msc-group-top">
            <VerdictPill v={s.verdict} />
            {seg.sub && <span className="mut">{seg.sub}</span>}
          </div>
          <p className="msc-why">{why(s)}</p>
          <div className="msc-kv">
            <div>
              <span className="lbl">Priced</span>
              <span className="v tn">{n0(s.priced)}</span>
            </div>
            <div>
              <span className="lbl">Record</span>
              <span className="v tn">
                {s.won}–{s.lost}
              </span>
            </div>
            <div>
              <span className="lbl">ROI</span>
              <span className={`v tn ${tone(s.range?.roi)}`}>{s.range ? signed(s.range.roi) : "–"}</span>
            </div>
            <div>
              <span className="lbl">Beat close</span>
              <span className="v tn">{pctText(s.close.beatRate)}</span>
            </div>
          </div>
          {s.range && (
            <div className="msc-rng">
              <div className="msc-rng-k">
                <span>–20%</span>
                <span>0</span>
                <span>+20%</span>
              </div>
              <RangeBar range={s.range} />
              <p className="msc-foot">
                The true ROI probably sits between {signed(s.range.low)} and {signed(s.range.high)}.
              </p>
            </div>
          )}
          {s.hitRate != null && (
            <p className="msc-foot">
              Won {pctText(s.hitRate)} of {n0(s.decided)} graded
              {s.said != null ? `. Flow said ${pctText(s.said)} on average.` : "."}
            </p>
          )}
          {s.trend.length >= 2 && (
            <section className="msc-sec">
              <h3 className="msc-h3">ROI over time</h3>
              <PhoneTrend trend={s.trend} />
            </section>
          )}
          {s.recent.length > 0 && (
            <section className="msc-sec">
              <h3 className="msc-h3">Latest graded plays</h3>
              <ul className="scr-plays msc-plays">
                {s.recent.map((p, i) => (
                  <li key={i}>
                    <span>{p.market}</span>
                    <span className="tn mut">{p.odds == null ? fmtDay(p.date) : fmtOdds(p.odds, fmt)}</span>
                    <span className={`res ${p.outcome === "win" ? "w" : "l"}`}>
                      {p.outcome === "win" ? "W" : "L"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
