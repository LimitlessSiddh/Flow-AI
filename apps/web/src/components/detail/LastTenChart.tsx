import type { PlayDetail } from "@flow/core";
import { compareLine, fmtNum, hit } from "../../lib/format";

/** The number printed on a bar: W/L for moneylines, the stat otherwise. */
function barLabel(p: PlayDetail, v: number): string {
  if (p.kind === "moneyline") return v >= 0.5 ? "W" : "L";
  if (p.stat === "anytimeTd") return String(Math.round(v));
  return tagLabel(p, v);
}

/** Tag text for the line and season average in the right gutter. */
function tagLabel(p: PlayDetail, v: number): string {
  const n = (Math.round(v * 10) / 10).toString();
  return p.kind === "spread" && v > 0 ? `+${n}` : n;
}

export function LastTenChart({ p }: { p: PlayDetail }) {
  const binary = p.kind === "moneyline" || p.stat === "anytimeTd";
  const W = 520,
    H = 180,
    pl = 10,
    pr = binary ? 10 : 52,
    pt = 22,
    pb = 26;
  const vals = p.log.map((g) => g.value);
  const played = vals.filter((v): v is number => v != null);
  const line = compareLine(p);
  const season = p.seasonAvg ?? line;
  let lo = Math.min(0, ...played, line);
  let hi = Math.max(...played, line, season, 1);
  hi = hi + (hi - lo) * 0.12;
  if (p.kind === "spread") {
    const m = Math.max(Math.abs(lo), Math.abs(hi));
    lo = -m - m * 0.08;
    hi = m;
  }
  const y = (v: number) => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
  const bw = (W - pl - pr) / Math.max(vals.length, 1);
  if (!vals.length) return <p className="exp">No games logged yet.</p>;

  // Keep the line and season tags from overlapping when the two values are close.
  let yLine = y(line);
  let ySeason = y(season);
  if (Math.abs(yLine - ySeason) < 18) {
    const mid = (yLine + ySeason) / 2;
    const d = yLine <= ySeason ? -9 : 9;
    yLine = mid + d;
    ySeason = mid - d;
  }
  const tx = W - pr + 6;
  const tw = pr - 8;

  return (
    <svg
      className="chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Each of the last ${vals.length} games against the line of ${p.line ?? line}`}
    >
      <line x1={pl} x2={W - pr} y1={y(0)} y2={y(0)} stroke="var(--line-2)" strokeWidth={1} />
      {p.log.map((g, i) => {
        const x = pl + i * bw + bw * 0.18;
        const w = bw * 0.64;
        const label = i === vals.length - 1 ? "Last" : (g.opponent ?? `G${i + 1}`);
        if (g.value == null)
          return (
            <g key={i}>
              <rect
                x={x}
                y={y(0) - 6}
                width={w}
                height={6}
                fill="none"
                stroke="var(--line-2)"
                strokeDasharray="3 2"
              />
              <text x={x + w / 2} y={H - 8} textAnchor="middle">
                DNP
              </text>
            </g>
          );
        const top = Math.min(y(g.value), y(0));
        const h = Math.max(1.5, Math.abs(y(g.value) - y(0)));
        const ok = hit(p, g.value);
        return (
          <g key={i}>
            <rect x={x} y={top} width={w} height={h} rx={2} fill={ok ? "var(--accent)" : "var(--miss)"}>
              <title>{`${g.date}${g.opponent ? ` vs ${g.opponent}` : ""}: ${fmtNum(p, g.value)}`}</title>
            </rect>
            <text x={x + w / 2} y={H - 8} textAnchor="middle">
              {label}
            </text>
          </g>
        );
      })}
      {!binary && (
        <line
          x1={pl}
          x2={W - pr}
          y1={y(season)}
          y2={y(season)}
          stroke="var(--muted)"
          strokeWidth={1.2}
          strokeDasharray="2 3"
        />
      )}
      <line x1={pl} x2={W - pr} y1={y(line)} y2={y(line)} stroke="var(--rule)" strokeWidth={1.6} />
      {/* Values go on top of the lines so they always read. */}
      {p.log.map((g, i) => {
        if (g.value == null) return null;
        const x = pl + i * bw + bw / 2;
        const below = g.value < 0;
        const yy = below ? Math.max(y(g.value), y(0)) + 14 : Math.min(y(g.value), y(0)) - 6;
        return (
          <text key={i} className={`v ${hit(p, g.value) ? "hit" : "miss"}`} x={x} y={yy} textAnchor="middle">
            {barLabel(p, g.value)}
          </text>
        );
      })}
      {!binary && (
        <>
          <rect x={tx} y={yLine - 9} width={tw} height={18} rx={4} fill="var(--rule)" />
          <text className="tag line" x={tx + tw / 2} y={yLine + 4} textAnchor="middle">
            {tagLabel(p, line)}
          </text>
          <rect x={tx} y={ySeason - 9} width={tw} height={18} rx={4} fill="none" stroke="var(--line-2)" />
          <text className="tag avg" x={tx + tw / 2} y={ySeason + 4} textAnchor="middle">
            {tagLabel(p, season)}
          </text>
        </>
      )}
    </svg>
  );
}
