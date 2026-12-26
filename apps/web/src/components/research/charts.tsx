import {
  betterThanCoinFlip,
  type MoneyRow,
  type ResearchMini,
  type ResearchProgress,
  type ResearchRead,
  type ResearchVisual,
} from "@flow/core";
import type { CSSProperties } from "react";

/* Every drawing answers one plain question. Filled segments are the number, drawn to its exact size. */

const sign = (x: number) => (x > 0 ? "+" : x < 0 ? "–" : "");
/** Return in percent, read as dollars per $100 bet: a –3.1% return reads –$3.10. */
const dollars = (x: number) => `${sign(x)}$${Math.abs(x).toFixed(2)}`;
const pct = (part: number, whole: number) => `${Math.min(100, Math.max(0, (100 * part) / whole))}%`;
const tone = (x: number) => (x > 0 ? "up" : x < 0 ? "down" : "");
const plays = (n: number) => `${n.toLocaleString("en-US")} bets`;

export function Visual({ v }: { v: ResearchVisual }) {
  switch (v.kind) {
    case "hundred":
      return <Hundred v={v} />;
    case "money":
      return <Money rows={v.rows} />;
    case "signal":
      return <Columns rows={v.rows} axis={v.axis} />;
    case "pairs":
      return <Pairs v={v} />;
  }
}

/** A hundred bets, one block each. The missing blocks are the difference. */
function Hundred({ v }: { v: Extract<ResearchVisual, { kind: "hundred" }> }) {
  const base = Math.round(v.base.value);
  const now = Math.round(v.now.value);
  const grid = (won: number, cls: string, lost = 0) => (
    <div className={`rs-cells ${cls}`} aria-hidden="true">
      {Array.from({ length: 100 }, (_, i) => (
        <i
          key={i}
          className={i < won ? "on" : i < won + lost ? "gone" : ""}
          style={{ "--i": i } as CSSProperties}
        />
      ))}
    </div>
  );
  const gap = now - base;
  return (
    <div className="rs-100">
      <div>
        <p className="rs-big">
          <b>{base}</b>
          <span>
            {v.base.label}
            <small>wins out of 100</small>
          </span>
        </p>
        {grid(base, "base")}
      </div>
      <div>
        <p className="rs-big now">
          <b>{now}</b>
          <span>
            {v.now.label}
            <small>wins out of 100</small>
          </span>
        </p>
        {grid(now, "now", Math.max(0, -gap))}
      </div>
      <p className={`rs-gap ${tone(gap)}`}>
        <i aria-hidden="true" />
        <span>
          <b>
            {Math.abs(gap)} {gap < 0 ? "fewer" : "more"} wins
          </b>{" "}
          per 100 bets on a streak
        </span>
      </p>
    </div>
  );
}

/** Bet $100, what happens? Left of the line loses money, right of it makes money. */
function Money({ rows }: { rows: MoneyRow[] }) {
  const reach = Math.max(...rows.flatMap((r) => [r.value, r.low ?? 0, r.high ?? 0].map(Math.abs)));
  const max = Math.ceil((reach * 1.05) / 5) * 5;
  const at = (x: number) => pct(x + max, 2 * max);
  return (
    <div className="rs-money">
      <div className="rs-mhead" aria-hidden="true">
        <span>Loses money</span>
        <span>Break even</span>
        <span>Makes money</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.label} className={`${tone(r.value)} ${r.main ? "main" : ""}`}>
            <span className="rs-ml">
              {r.label}
              {r.n != null && <small>{plays(r.n)}</small>}
            </span>
            <b className="rs-mv">{dollars(r.value)}</b>
            <span className="rs-mt" aria-hidden="true">
              <span className="rs-half l">
                <i style={{ width: r.value < 0 ? pct(-r.value, max) : 0 }} />
              </span>
              <span className="rs-half r">
                <i style={{ width: r.value > 0 ? pct(r.value, max) : 0 }} />
              </span>
              {r.low != null && r.high != null && (
                <span className="rs-range" style={{ left: at(r.low), right: `calc(100% - ${at(r.high)})` }} />
              )}
            </span>
            {r.low != null && r.high != null && (
              <small className="rs-luck">
                The true number is likely {dollars(r.low)} to {dollars(r.high)}
              </small>
            )}
          </li>
        ))}
      </ul>
      <div className="rs-ruler" aria-hidden="true">
        <span>–${max}</span>
        <span>$0</span>
        <span>+${max}</span>
      </div>
    </div>
  );
}

/** The same money line, stood on its side so a peak or a cliff shows up as a shape. */
function Columns({ rows, axis }: { rows: MoneyRow[]; axis: string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)));
  const px = (x: number) => Math.max(0, (118 * x) / max);
  return (
    <div className="rs-eq">
      <ul>
        {rows.map((r) => (
          <li key={r.label} className={tone(r.value)}>
            <span className="rs-eu">
              {r.value > 0 && <b>{dollars(r.value)}</b>}
              <i style={{ height: px(r.value) }} aria-hidden="true" />
            </span>
            <span className="rs-ed">
              <i style={{ height: px(-r.value) }} aria-hidden="true" />
              {r.value < 0 && <b>{dollars(r.value)}</b>}
            </span>
            <span className="rs-el">{r.label}</span>
          </li>
        ))}
      </ul>
      <p className="rs-ax">{axis}</p>
    </div>
  );
}

/** Two bars per question: the group the claim is about on top, what it's compared with below. */
function Pairs({ v }: { v: Extract<ResearchVisual, { kind: "pairs" }> }) {
  const win = v.unit === "win";
  const val = (x: number) => (win ? x : betterThanCoinFlip(x));
  const max = win ? 100 : 15;
  const bar = (x: number, label: string, cls: string) => (
    <div className={`rs-pb ${cls}`}>
      <span>{label}</span>
      <span className="rs-meter" aria-hidden="true">
        <i style={{ width: pct(val(x), max) }} />
      </span>
      <b>{val(x).toFixed(1)}%</b>
    </div>
  );
  return (
    <div className={`rs-pairs ${win ? "win" : ""}`}>
      <ul>
        {v.rows.map((r) => {
          const gap = val(r.a) - val(r.b);
          return (
            <li key={r.label}>
              <h3>{r.label}</h3>
              <div className="rs-pbs">
                {bar(r.a, v.a, "a")}
                {bar(r.b, v.b, "b")}
              </div>
              <p className={`rs-pd ${r.luck ? "luck" : tone(gap)}`}>
                <b>
                  {sign(gap)}
                  {Math.abs(gap).toFixed(1)}
                </b>
                <small>{r.luck ? "Too close to call" : v.gapLabel}</small>
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const LUCK: Record<ResearchRead["luck"], { bars: number; text: string }> = {
  real: { bars: 3, text: "Probably real" },
  maybe: { bars: 1, text: "Could be luck" },
  unchecked: { bars: 0, text: "Not checked" },
};

/** The three things to know about any study: how big, how much, and can you trust it. */
export function Readout({ r }: { r: ResearchRead }) {
  const luck = LUCK[r.luck];
  return (
    <dl className="rs-read">
      <div>
        <dt>Sample</dt>
        <dd>{r.sample}</dd>
      </div>
      <div>
        <dt>What happened</dt>
        <dd>{r.effect}</dd>
      </div>
      <div>
        <dt>Real or luck?</dt>
        <dd className={`rs-lk ${r.luck}`}>
          <span aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <i key={i} className={i < luck.bars ? "on" : ""} />
            ))}
          </span>
          {luck.text}
        </dd>
      </div>
    </dl>
  );
}

/** How close a running test is to its verdict. The two marks are the points where the rule can decide. */
export function ProgressTrack({ p }: { p: ResearchProgress }) {
  return (
    <div className="rs-prog">
      <p className="rs-big now">
        <b>{p.done}</b>
        <span>
          of {p.full} paper bets graded
          <small>
            {p.done > 0 &&
              `${p.won}–${p.lost} so far${p.per100 == null ? "" : `, ${dollars(p.per100)} per $100`}. `}
            {p.waiting} waiting on results
          </small>
        </span>
      </p>
      <div className="rs-pg" aria-hidden="true">
        <span className="rs-meter">
          <i className="wait" style={{ width: pct(p.done + p.waiting, p.full) }} />
          <i style={{ width: pct(p.done, p.full) }} />
        </span>
        <s style={{ left: pct(p.stop, p.full) }} />
        <s style={{ left: "100%" }} />
      </div>
      <div className="rs-prog-k">
        <span style={{ left: pct(p.stop, p.full) }}>
          <b>{p.stop}</b> can rule it out
        </span>
        <span className="end">
          <b>{p.full}</b> can prove it
        </span>
      </div>
    </div>
  );
}

/** The list's small meter: left of centre hurt, right of centre helped. A running test fills from the left. */
export function MiniMeter({ m, p }: { m?: ResearchMini; p?: ResearchProgress }) {
  if (p)
    return (
      <span className="rs-mini" aria-hidden="true">
        <span className="rs-meter">
          <i className="wait" style={{ width: pct(p.done + p.waiting, p.full) }} />
          <i style={{ width: pct(p.done, p.full) }} />
        </span>
      </span>
    );
  if (!m) return null;
  return (
    <span className={`rs-mini edge ${tone(m.value)}`} aria-hidden="true">
      <span className="rs-half l">
        <i style={{ width: m.value < 0 ? pct(-m.value, 15) : 0 }} />
      </span>
      <span className="rs-half r">
        <i style={{ width: m.value > 0 ? pct(m.value, 15) : 0 }} />
      </span>
    </span>
  );
}
