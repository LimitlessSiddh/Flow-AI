import type { CalibrationRange } from "@flow/core";
import { useState } from "react";
import { fmtDay } from "../../../lib/format";
import { biggestIndex, calDots, nearestIndex } from "./logic";

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pct1 = (x: number) => `${(x * 100).toFixed(1)}%`;
const short = (iso: string) => fmtDay(iso).replace(/^\w+,?\s*/, "");

/** The line above a chart that says what the tapped mark means. Fixed height, so the chart never jumps. */
function Readout({ children }: { children: React.ReactNode }) {
  return (
    <div className="msc-readout" aria-live="polite">
      {children}
    </div>
  );
}

/**
 * Flow's chance (x) against how often those plays won (y), drawn at phone size.
 * Tap a dot to read it; each dot has a 44 pt target, far bigger than the mark.
 */
export function PhoneCalibration({ buckets }: { buckets: CalibrationRange[] }) {
  const dots = calDots(buckets);
  const [sel, setSel] = useState(() => biggestIndex(dots));
  const W = 388,
    H = 232,
    L = 34,
    R = 8,
    T = 8,
    B = 26;
  const X0 = 0.3,
    X1 = 0.8,
    Y0 = 0.2,
    Y1 = 0.9;
  const x = (v: number) => L + ((clamp(v, X0, X1) - X0) / (X1 - X0)) * (W - L - R);
  const y = (v: number) => T + (1 - (clamp(v, Y0, Y1) - Y0) / (Y1 - Y0)) * (H - T - B);
  const d = dots[sel];
  return (
    <>
      <Readout>
        {d ? (
          <>
            Flow said <b className="tn">{pct(d.predicted!)}</b>, they won{" "}
            <b className="tn">{pct1(d.actual!)}</b>
            <span className="mut"> of {d.n}</span>
          </>
        ) : (
          <span className="mut">No group has 20 plays yet</span>
        )}
      </Readout>
      <svg
        className="scr-chart msc-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Flow's chance against how often plays won"
      >
        {[0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((v) => (
          <g key={`x${v}`}>
            <line className="grid" x1={x(v)} x2={x(v)} y1={T} y2={H - B} />
            <text x={x(v)} y={H - B + 16} textAnchor="middle">
              {pct(v)}
            </text>
          </g>
        ))}
        <line className="grid" x1={L} x2={W - R} y1={y(Y0)} y2={y(Y0)} />
        {[0.4, 0.6, 0.8].map((v) => (
          <g key={`y${v}`}>
            <line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end">
              {pct(v)}
            </text>
          </g>
        ))}
        <line className="diag" x1={x(X0)} y1={y(X0)} x2={x(X1)} y2={y(X1)} />
        {dots.map((b, i) => {
          const cx = x(b.predicted!);
          const cy = y(b.actual!);
          const r = Math.min(9, 4 + Math.sqrt(b.n) / 5);
          const on = i === sel;
          return (
            <g key={b.from} className={on ? "on" : ""}>
              {b.low != null && b.high != null && (
                <line className="band" x1={cx} x2={cx} y1={y(b.high)} y2={y(b.low)} />
              )}
              <circle className="pt" cx={cx} cy={cy} r={r} />
              {on && <circle className="ring" cx={cx} cy={cy} r={r + 4} />}
              <circle
                className="hit"
                cx={cx}
                cy={cy}
                r={22}
                role="button"
                tabIndex={0}
                aria-label={`Flow said ${pct(b.predicted!)}, won ${pct1(b.actual!)} of ${b.n}`}
                aria-pressed={on}
                onClick={() => setSel(i)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(i)}
              />
            </g>
          );
        })}
      </svg>
      <div className="msc-axis">
        <span>Flow's chance →</span>
        <span>↑ Actually won</span>
      </div>
      {d && d.low != null && d.high != null && (
        <p className="msc-foot">
          Luck alone could put that group anywhere from {pct(d.low)} to {pct(d.high)}.
        </p>
      )}
    </>
  );
}

/** Share of plays whose price beat the close, week by week, against a coin flip. Tap a week to read it. */
export function PhoneCloseChart({ weeks }: { weeks: { week: string; n: number; beatRate: number }[] }) {
  const shown = weeks.slice(-8);
  const [sel, setSel] = useState(shown.length - 1);
  const W = 388,
    H = 168,
    L = 32,
    R = 4,
    T = 6,
    B = 24;
  const bw = (W - L - R) / Math.max(shown.length, 1);
  const y = (v: number) => T + (1 - (clamp(v, 0.35, 0.65) - 0.35) / 0.3) * (H - T - B);
  const w = shown[sel];
  return (
    <>
      <Readout>
        {w ? (
          <>
            Week of {fmtDay(w.week)}: <b className="tn">{pct1(w.beatRate)}</b>
            <span className="mut"> of {w.n} beat the close</span>
          </>
        ) : null}
      </Readout>
      <svg
        className="scr-chart msc-chart"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Beat the close by week"
      >
        {[0.4, 0.5, 0.6].map((v) => (
          <g key={v}>
            <line className={v === 0.5 ? "grid mid" : "grid"} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
            <text x={L - 6} y={y(v) + 4} textAnchor="end">
              {pct(v)}
            </text>
          </g>
        ))}
        {shown.map((wk, i) => {
          const x0 = L + i * bw + bw * 0.2;
          const bwid = bw * 0.6;
          const up = wk.beatRate >= 0.5;
          const on = i === sel;
          return (
            <g key={wk.week}>
              <rect
                className={`${up ? "up" : "down"} ${on ? "last" : ""}`}
                x={x0}
                y={Math.min(y(wk.beatRate), y(0.5))}
                width={bwid}
                height={Math.max(2, Math.abs(y(wk.beatRate) - y(0.5)))}
                rx={3}
              />
              <text x={x0 + bwid / 2} y={H - 6} textAnchor="middle" className={on ? "on" : ""}>
                {short(wk.week)}
              </text>
              <rect
                className="hit"
                x={L + i * bw}
                y={0}
                width={bw}
                height={H}
                role="button"
                tabIndex={0}
                aria-label={`Week of ${fmtDay(wk.week)}: ${pct1(wk.beatRate)} of ${wk.n} beat the close`}
                aria-pressed={on}
                onClick={() => setSel(i)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setSel(i)}
              />
            </g>
          );
        })}
      </svg>
    </>
  );
}

/** Cumulative ROI after each day. Drag a finger along it to read any day; it opens on the latest. */
export function PhoneTrend({ trend }: { trend: { date: string; roi: number }[] }) {
  const [sel, setSel] = useState(trend.length - 1);
  const W = 348,
    H = 120,
    P = 6;
  const mx = Math.max(0.12, ...trend.map((t) => Math.abs(t.roi)));
  const px = (i: number) => P + (i / (trend.length - 1)) * (W - 2 * P);
  const py = (v: number) => H / 2 - (v / mx) * (H / 2 - 10);
  const d = trend.map((t, i) => `${i ? "L" : "M"}${px(i).toFixed(1)} ${py(t.roi).toFixed(1)}`).join(" ");
  const last = trend.at(-1)!;
  const cur = trend[Math.min(sel, trend.length - 1)]!;
  const i = Math.min(sel, trend.length - 1);
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W - P;
    setSel(nearestIndex(x, W - 2 * P, trend.length));
  };
  return (
    <>
      <Readout>
        {fmtDay(cur.date)}:{" "}
        <b className={`tn ${cur.roi > 0 ? "pos" : cur.roi < 0 ? "neg" : ""}`}>
          {cur.roi > 0 ? "+" : cur.roi < 0 ? "–" : ""}
          {Math.abs(cur.roi * 100).toFixed(1)}%
        </b>
        <span className="mut"> ROI so far</span>
      </Readout>
      <svg
        className={`scr-chart scr-trend msc-chart msc-trend ${last.roi >= 0 ? "up" : "down"}`}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="ROI over time"
        onPointerDown={pick}
        onPointerMove={(e) => e.buttons && pick(e)}
      >
        <line className="grid mid" x1={0} x2={W} y1={H / 2} y2={H / 2} />
        <path className="area" d={`${d} L${px(trend.length - 1)} ${H / 2} L${px(0)} ${H / 2}Z`} />
        <path className="line" d={d} />
        <line className="cross" x1={px(i)} x2={px(i)} y1={4} y2={H - 4} />
        <circle className="end" cx={px(i)} cy={py(cur.roi)} r={4} />
      </svg>
      <div className="msc-axis">
        <span>{fmtDay(trend[0]!.date)}</span>
        <span>{fmtDay(last.date)}</span>
      </div>
    </>
  );
}
