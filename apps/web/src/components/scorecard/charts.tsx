import type { CalibrationRange, RoiRange } from "@flow/core";
import { fmtDay } from "../../lib/format";

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const pct = (x: number) => `${Math.round(x * 100)}%`;
/** A dot from fewer plays than this is mostly noise, so the chart leaves it out. */
export const MIN_BUCKET_DOTS = 20;

/** Flow's chance (x) against how often those plays won (y). Dot size = plays; bar = 90% range. */
export function CalibrationChart({ buckets }: { buckets: CalibrationRange[] }) {
  const W = 560,
    H = 300,
    L = 42,
    R = 14,
    T = 12,
    B = 38;
  const X0 = 0.3,
    X1 = 0.8,
    Y0 = 0.2,
    Y1 = 0.9;
  const x = (v: number) => L + ((clamp(v, X0, X1) - X0) / (X1 - X0)) * (W - L - R);
  const y = (v: number) => T + (1 - (clamp(v, Y0, Y1) - Y0) / (Y1 - Y0)) * (H - T - B);
  const xs = [0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
  const ys = [0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  return (
    <svg
      className="scr-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Flow's chance against how often plays won"
    >
      {xs.map((v) => (
        <g key={`x${v}`}>
          <line className="grid" x1={x(v)} x2={x(v)} y1={T} y2={H - B} />
          <text x={x(v)} y={H - B + 18} textAnchor="middle">
            {pct(v)}
          </text>
        </g>
      ))}
      {ys.map((v) => (
        <g key={`y${v}`}>
          <line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 8} y={y(v) + 4} textAnchor="end">
            {pct(v)}
          </text>
        </g>
      ))}
      <line className="diag" x1={x(X0)} y1={y(X0)} x2={x(X1)} y2={y(X1)} />
      <text x={x(0.78)} y={y(0.8) - 8} textAnchor="end">
        perfectly honest
      </text>
      {buckets
        .filter((b) => b.n >= MIN_BUCKET_DOTS && b.predicted != null && b.actual != null)
        .map((b) => {
          const cx = x(b.predicted!);
          const r = Math.min(9, 3.5 + Math.sqrt(b.n) / 4.5);
          return (
            <g key={b.from}>
              {b.low != null && b.high != null && (
                <line className="band" x1={cx} x2={cx} y1={y(b.high)} y2={y(b.low)} />
              )}
              <circle className="pt" cx={cx} cy={y(b.actual!)} r={r}>
                <title>
                  Flow said {pct(b.predicted!)} · won {(b.actual! * 100).toFixed(1)}% of {b.n}
                  {b.low != null ? ` (likely ${pct(b.low)} to ${pct(b.high!)})` : ""}
                </title>
              </circle>
            </g>
          );
        })}
      <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle">
        Flow's chance
      </text>
      <text transform={`translate(11 ${(T + H - B) / 2}) rotate(-90)`} textAnchor="middle">
        Actually won
      </text>
    </svg>
  );
}

/** Share of plays whose price beat the close, week by week, against a coin flip. */
export function CloseChart({ weeks }: { weeks: { week: string; n: number; beatRate: number }[] }) {
  const shown = weeks.slice(-10);
  const W = 440,
    H = 190,
    L = 36,
    R = 8,
    T = 10,
    B = 28;
  const bw = (W - L - R) / Math.max(shown.length, 1);
  const y = (v: number) => T + (1 - (clamp(v, 0.35, 0.65) - 0.35) / 0.3) * (H - T - B);
  return (
    <svg className="scr-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Beat the close by week">
      {[0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65].map((v) => (
        <g key={v}>
          <line className={v === 0.5 ? "grid mid" : "grid"} x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 7} y={y(v) + 4} textAnchor="end">
            {pct(v)}
          </text>
        </g>
      ))}
      {shown.map((w, i) => {
        const x0 = L + i * bw + bw * 0.22;
        const bwid = bw * 0.56;
        const up = w.beatRate >= 0.5;
        return (
          <g key={w.week}>
            <rect
              className={`${up ? "up" : "down"} ${i === shown.length - 1 ? "last" : ""}`}
              x={x0}
              y={Math.min(y(w.beatRate), y(0.5))}
              width={bwid}
              height={Math.max(1, Math.abs(y(w.beatRate) - y(0.5)))}
              rx={2}
            >
              <title>
                Week of {fmtDay(w.week)}: {(w.beatRate * 100).toFixed(1)}% of {w.n} beat the close
              </title>
            </rect>
            <text x={x0 + bwid / 2} y={H - 8} textAnchor="middle">
              {fmtDay(w.week).replace(/^\w+,?\s*/, "")}
            </text>
          </g>
        );
      })}
      <text x={L + 4} y={y(0.5) + 14}>
        coin flip
      </text>
    </svg>
  );
}

/** Where the true ROI likely sits, on a fixed –20% to +20% scale, against zero. */
export function RangeBar({ range, faint }: { range: RoiRange; faint?: boolean }) {
  const W = 260,
    H = 22,
    M = 0.2;
  const x = (v: number) => clamp(W / 2 + (v / M) * (W / 2 - 6), 4, W - 4);
  const cls = range.low > 0 ? "up" : range.high < 0 ? "down" : "flat";
  const a = x(range.low);
  const b = x(range.high);
  return (
    <svg
      className={`scr-rng ${cls} ${faint ? "faint" : ""}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Likely ROI ${Math.round(range.low * 100)}% to ${Math.round(range.high * 100)}%`}
    >
      <line className="axis" x1={0} x2={W} y1={H / 2} y2={H / 2} />
      <line className="zero" x1={W / 2} x2={W / 2} y1={2} y2={H - 2} />
      <g className="mark">
        <rect className="span" x={a} y={H / 2 - 3} width={Math.max(2, b - a)} height={6} rx={3} />
        <rect className="mid" x={x(range.roi) - 1.5} y={H / 2 - 7} width={3} height={14} rx={1.5} />
        {range.low < -M && <path className="mid" d={`M2 ${H / 2} l5 -4 v8z`} />}
        {range.high > M && <path className="mid" d={`M${W - 2} ${H / 2} l-5 -4 v8z`} />}
      </g>
    </svg>
  );
}

/** Cumulative ROI after each day, with break-even marked. */
export function TrendChart({ trend }: { trend: { date: string; roi: number }[] }) {
  const W = 400,
    H = 120;
  const mx = Math.max(0.12, ...trend.map((t) => Math.abs(t.roi)));
  const px = (i: number) => 4 + (i / (trend.length - 1)) * (W - 8);
  const py = (v: number) => H / 2 - (v / mx) * (H / 2 - 12);
  const d = trend.map((t, i) => `${i ? "L" : "M"}${px(i).toFixed(1)} ${py(t.roi).toFixed(1)}`).join(" ");
  const last = trend.at(-1)!;
  const cls = last.roi >= 0 ? "up" : "down";
  return (
    <svg
      className={`scr-chart scr-trend ${cls}`}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="ROI over time"
    >
      <line className="grid mid" x1={0} x2={W} y1={H / 2} y2={H / 2} />
      <path className="area" d={`${d} L${px(trend.length - 1)} ${H / 2} L${px(0)} ${H / 2}Z`} />
      <path className="line" d={d} />
      <circle className="end" cx={px(trend.length - 1)} cy={py(last.roi)} r={3.5} />
      <text x={4} y={H - 3}>
        {fmtDay(trend[0]!.date)}
      </text>
      <text x={W - 4} y={H - 3} textAnchor="end">
        {fmtDay(last.date)}
      </text>
    </svg>
  );
}
