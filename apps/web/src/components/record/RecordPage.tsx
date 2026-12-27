import {
  addDays,
  type CalibrationBucket,
  type Meta,
  type OddsFormat,
  type PickView,
  type RecordReport,
  type RecordSplit,
  type RecordStats,
  type RecordView,
  recentRecord,
  type SignalBucket,
  STAKE_DOLLARS,
} from "@flow/core";
import { ChevronRight, CircleAlert, Clock3, Download, Eye, Plus } from "lucide-react";
import { Fragment, useState } from "react";
import { api, type RecordParams } from "../../api/client";
import { useRecord } from "../../hooks/queries";
import { load, save } from "../../lib/store";
import { fmtDay, fmtMoney, fmtOdds, pct0, signedPct } from "../../lib/format";
import { PageHead } from "../PageHead";
import { PickDialog } from "./PickDialog";

export type Range = "7" | "30" | "all";
export const RANGES: { key: Range; label: string }[] = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "all", label: "All time" },
];

export interface RecordOptions {
  view: RecordView;
  range: Range;
  league: string | null;
}

/** Whose record, how far back and which league: remembered on this device, shared by desktop and phone. */
export function useRecordOptions(today: string) {
  const [opts, setOpts] = useState(() =>
    load<RecordOptions>("flow-record", { view: "picks", range: "all", league: null }),
  );
  const set = (p: Partial<RecordOptions>) =>
    setOpts((cur) => {
      const next = { ...cur, ...p };
      save("flow-record", next);
      return next;
    });
  const params: RecordParams = {
    view: opts.view,
    league: opts.league,
    from: opts.range === "all" ? null : addDays(today, -(Number(opts.range) - 1)),
  };
  return { opts, set, params };
}

/** My Record: how your bets and Flow's plays actually did, and whether Flow's chances are honest. */
export function RecordPage({
  meta,
  fmt,
  toast,
}: {
  meta: Meta;
  fmt: OddsFormat;
  toast: (msg: string) => void;
}) {
  const { opts, set, params } = useRecordOptions(meta.today);
  const { data: r, error } = useRecord(params);
  const [dialog, setDialog] = useState<{ pick?: PickView } | null>(null);
  const mine = opts.view === "picks";
  const week = r ? recentRecord(r.byDay, meta.today) : null;
  const range = opts.range === "all" ? "all time" : `last ${opts.range} days`;

  return (
    <main className="wrap record">
      <PageHead
        title="My record"
        label="What needs you"
        sub={
          <>
            <b>{mine ? "Your bets" : "Every Flow play"}</b>
            {opts.league ? ` in ${opts.league}` : ""}, {range}. Graded from box scores every night.
          </>
        }
        tiles={[
          { label: mine ? "Logged" : "Plays", value: r ? r.stats.plays : "—" },
          { label: "Waiting", value: r ? r.stats.pending : "—" },
          { label: "Last 7 days", value: week ? `${week.won}–${week.lost}` : "—" },
          {
            label: "Check by hand",
            value: r ? r.ungraded : "—",
            tone: r && r.ungraded > 0 ? "watch" : undefined,
          },
        ]}
      />
      <div className="rec-bar">
        <div className="tabs" role="group" aria-label="Whose record">
          <button aria-pressed={mine} onClick={() => set({ view: "picks" })}>
            Your bets
          </button>
          <button aria-pressed={!mine} onClick={() => set({ view: "all" })}>
            Every Flow play
          </button>
        </div>
        <div className="tabs" role="group" aria-label="Time range">
          {RANGES.map((x) => (
            <button key={x.key} aria-pressed={opts.range === x.key} onClick={() => set({ range: x.key })}>
              {x.label}
            </button>
          ))}
        </div>
        <label className="sel">
          <span>League</span>
          <select value={opts.league ?? ""} onChange={(e) => set({ league: e.target.value || null })}>
            <option value="">All</option>
            {meta.leagues.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <span className="spacer" />
        <a className="tb" href={api.recordCsvUrl(params)} download>
          <Download className="ico" />
          <span>Spreadsheet</span>
        </a>
        <button className="tb primary" onClick={() => setDialog({})}>
          <Plus className="ico" />
          <span>Log a bet</span>
        </button>
      </div>

      {error && <div className="empty">{error.message}</div>}
      {!r && !error && <div className="empty">Loading your record…</div>}
      {r && <Report r={r} mine={mine} fmt={fmt} onEdit={(pick) => setDialog({ pick })} />}

      {dialog && (
        <PickDialog
          meta={meta}
          pick={dialog.pick}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            toast(msg);
          }}
        />
      )}
    </main>
  );
}

function Report({
  r,
  mine,
  fmt,
  onEdit,
}: {
  r: RecordReport;
  mine: boolean;
  fmt: OddsFormat;
  onEdit: (p: PickView) => void;
}) {
  const unit = mine ? "bet" : "play";
  return (
    <>
      <SampleNote r={r} mine={mine} />
      <section className="rec-stats" aria-label="Summary">
        {recordStats(r, mine).map((x) => (
          <Stat key={x.label} {...x} />
        ))}
      </section>

      <div className="rec-pair">
        <section className="rec-panel">
          <HitChart r={r} />
        </section>
        <section className="rec-panel">
          <ProfitByDay days={r.byDay} total={r.profit} unit={unit} />
        </section>
      </div>
      {!mine && <Tuning r={r} />}

      <section className="rec-panel">
        <h3>Where Flow wins</h3>
        <p className="exp">
          The same {unit}s, split four ways. Profit is at ${r.stake} a {unit}.{" "}
          <span className="split-key">
            <Clock3 className="ico" aria-hidden /> = waiting on results
          </span>
        </p>
        <div className="rec-splits">
          <SplitBlock title="Bet type" rows={r.byKind} />
          <SplitBlock title="Sport" rows={r.byLeague} />
          <SplitBlock title="Flow Signal" rows={r.byTier} />
          <SplitBlock title="Bet value" rows={r.byValue} />
        </div>
      </section>

      {mine && r.picks.length > 0 && <PickTable picks={r.picks} days={r.byDay} fmt={fmt} onEdit={onEdit} />}
    </>
  );
}

/** How much the sample can be trusted yet, in one plain line. */
export function sampleText(r: RecordReport, mine: boolean): string {
  const n = r.stats.won + r.stats.lost;
  return r.stage === "none"
    ? mine
      ? 'Nothing graded yet. Press "I bet this" on any play, or Log a bet here. Flow grades results the morning after.'
      : "Nothing graded yet. Every play Flow shows is saved, and graded once its game is final."
    : r.stage === "early"
      ? `${n} graded. Under 100, luck decides most of this. Closing price and the honesty check settle faster than wins and losses.`
      : r.stage === "building"
        ? `${n} graded. Patterns here are starting to mean something.`
        : `${n} graded. A solid sample.`;
}

function SampleNote({ r, mine }: { r: RecordReport; mine: boolean }) {
  const text = sampleText(r, mine);
  return (
    <>
      <div className={`note ${r.stage === "early" || r.stage === "none" ? "watch" : ""}`}>
        <Eye className="ico" />
        <span>{text}</span>
      </div>
      {r.ungraded > 0 && (
        <div className="note watch">
          <CircleAlert className="ico" />
          <span>
            <b>{r.ungraded} couldn't be graded.</b> Their games ended but the stats source had no result.
            Check them by hand{mine ? " with Edit" : ""}.
          </span>
        </div>
      )}
    </>
  );
}

export interface StatLine {
  label: string;
  big: string;
  sub: string;
  tone?: "pos" | "neg";
}

/** The four headline numbers: record, win rate, profit at the flat stake, beat the close. */
export function recordStats(r: RecordReport, mine: boolean): StatLine[] {
  const s = r.stats;
  const decided = s.won + s.lost;
  const unit = mine ? "bet" : "play";
  return [
    {
      label: "Record",
      big: `${s.won}–${s.lost}${s.push ? `–${s.push}` : ""}`,
      sub: s.pending
        ? `${s.pending} waiting on results`
        : s.push
          ? "wins, losses, pushes"
          : "wins and losses",
    },
    {
      label: "Win rate",
      big: pct0(s.winRate),
      sub:
        s.expectedWinRate != null
          ? `Flow expected ${pct0(s.expectedWinRate)}`
          : "Flow had no chance for these",
    },
    {
      label: `Profit at $${r.stake} a ${unit}`,
      big: s.priced ? fmtMoney(r.profit) : "—",
      tone: !s.priced ? undefined : r.profit >= 0 ? "pos" : "neg",
      sub: s.priced
        ? `ROI ${signedPct(s.roi)} on ${s.priced} with a price`
        : decided
          ? "Add your prices to see profit"
          : "No results yet",
    },
    {
      label: "Beat the closing price",
      big: s.clv.n ? `${s.clv.beat} of ${s.clv.n}` : "—",
      tone: s.clv.n ? (s.clv.beat * 2 >= s.clv.n ? "pos" : "neg") : undefined,
      sub: s.clv.n
        ? `Average ${s.clv.avg! >= 0 ? "+" : "–"}${Math.abs(s.clv.avg!).toFixed(1)} pts of chance`
        : "Saved when the app is open before games start",
    },
  ];
}

function Stat({ label, big, sub, tone }: { label: string; big: string; sub: string; tone?: "pos" | "neg" }) {
  return (
    <div className="rec-stat">
      <span className="lbl">{label}</span>
      <span className={`big ${tone ?? ""}`}>{big}</span>
      <span className="sub">{sub}</span>
    </div>
  );
}

export type HitView = "chance" | "signal";

/** One chart, two ways to group the same plays: by Flow's chance, or by Flow Signal. */
function HitChart({ r }: { r: RecordReport }) {
  const [view, setView] = useState<HitView>(() => load<HitView>("flow-record-hits", "chance"));
  const pick = (v: HitView) => {
    setView(v);
    save("flow-record-hits", v);
  };
  return (
    <>
      <div className="hit-h">
        <h3>{view === "chance" ? "Are Flow's chances honest?" : "Does a higher Flow Signal hit more?"}</h3>
        <div className="tabs sm" role="group" aria-label="Group plays by">
          <button aria-pressed={view === "chance"} onClick={() => pick("chance")}>
            Chance
          </button>
          <button aria-pressed={view === "signal"} onClick={() => pick("signal")}>
            Signal
          </button>
        </div>
      </div>
      <p className="exp">
        {view === "chance"
          ? "The bar is how often plays hit. The tick is the chance Flow gave them."
          : "The bar is how often plays hit. The tick is the hit rate needed to make money at their prices."}
      </p>
      {view === "chance" ? (
        <Calibration buckets={r.calibration.buckets} />
      ) : (
        <SignalHits buckets={r.bySignal.buckets} />
      )}
    </>
  );
}

/** "7 of 8 · 88%" */
export const hitText = (hits: number, n: number) => (n ? `${hits} of ${n} · ${pct0(hits / n)}` : "—");

export interface HitRow {
  key: number;
  label: string;
  /** hit rate, 0 to 1 */
  actual: number | null;
  /** where the tick goes: Flow's chance, or the hit rate needed to profit */
  mark: number | null;
  hits: number;
  n: number;
  /** the whole story of the row in one or two sentences */
  tip: string;
}

/** Hit rate by Flow Signal, one row per range. Under 55 is off the board, so that row only shows when it has plays. */
export function signalRows(buckets: SignalBucket[]): HitRow[] {
  return buckets
    .filter((b) => b.from > 0 || b.n > 0)
    .map((b) => ({
      key: b.from,
      label: b.from === 0 ? "Under 55" : b.to > 100 ? `${b.from}+` : `${b.from}–${b.to - 1}`,
      actual: b.n ? (b.actual ?? 0) : null,
      mark: b.breakEven,
      hits: b.hits,
      n: b.n,
      tip: b.n
        ? [
            `${b.hits} of ${b.n} hit (${pct0(b.actual)}).`,
            b.breakEven != null
              ? `At their prices they needed ${pct0(b.breakEven)}${b.priced < b.n ? ` (from ${b.priced} with a price)` : ""}.`
              : "None had a price, so there's no break-even.",
            b.predicted != null ? `Flow's chance was ${pct0(b.predicted)}.` : "",
          ]
            .filter(Boolean)
            .join(" ")
        : "No plays in this range yet.",
    }));
}

/** Hit rate against Flow's own chance, one row per chance range. */
export function calibrationRows(buckets: CalibrationBucket[]): HitRow[] {
  return buckets.map((b) => {
    const hits = Math.round((b.actual ?? 0) * b.n);
    return {
      key: b.from,
      label:
        b.from === 0
          ? "Under 40%"
          : b.to === 1
            ? "70% and up"
            : `${Math.round(b.from * 100)}–${Math.round(b.to * 100)}%`,
      actual: b.n ? (b.actual ?? 0) : null,
      mark: b.predicted,
      hits,
      n: b.n,
      tip: b.n
        ? `Flow said ${pct0(b.predicted)} on average. ${hits} of ${b.n} hit (${pct0(b.actual)}).`
        : "No plays in this range yet.",
    };
  });
}

function HitRows({ rows }: { rows: HitRow[] }) {
  return (
    <ul>
      {rows.map((b) => (
        <li key={b.key} title={b.tip}>
          <span className="c-l">{b.label}</span>
          <span className="c-track" aria-hidden="true">
            {b.actual != null && <i className="c-bar" style={{ width: `${b.actual * 100}%` }} />}
            {b.mark != null && <i className="c-tick" style={{ left: `${b.mark * 100}%` }} />}
          </span>
          <span className="c-n">{hitText(b.hits, b.n)}</span>
        </li>
      ))}
    </ul>
  );
}

function SignalHits({ buckets }: { buckets: SignalBucket[] }) {
  return (
    <div className="calib">
      <div className="legend">
        <span>
          <i style={{ background: "var(--accent)" }} />
          Hit rate
        </span>
        <span>
          <i style={{ background: "var(--fg)", width: 2, height: 10 }} />
          Needed to profit
        </span>
      </div>
      <HitRows rows={signalRows(buckets)} />
    </div>
  );
}

function Calibration({ buckets }: { buckets: CalibrationBucket[] }) {
  return (
    <div className="calib">
      <div className="legend">
        <span>
          <i style={{ background: "var(--accent)" }} />
          Hit rate
        </span>
        <span>
          <i style={{ background: "var(--fg)", width: 2, height: 10 }} />
          Flow's chance
        </span>
      </div>
      <HitRows rows={calibrationRows(buckets)} />
    </div>
  );
}

/** Where the form weight stands, for the Every Flow play view. */
export function tuningText(r: RecordReport): string {
  const t = r.tuning;
  const now = Math.round(t.current * 100);
  return `Flow's chance starts at the price's chance and moves ${now}% of the way toward recent form. ${
    t.best == null
      ? `After ${t.needed} graded plays with a real price (${t.n} so far), this shows whether ${now}% is right.`
      : t.best === t.current
        ? `${t.n} graded plays say ${now}% is right.`
        : `${t.n} graded plays fit ${Math.round(t.best * 100)}% best. ${t.best < t.current ? "Lower means trust the price more." : "Higher means trust recent form more."} We change it only after a review.`
  }`;
}

function Tuning({ r }: { r: RecordReport }) {
  const text = tuningText(r);
  return (
    <div className="note">
      <span>
        <b>Tuning Flow.</b> {text}
      </span>
    </div>
  );
}

function SplitBlock({ title, rows }: { title: string; rows: RecordSplit[] }) {
  return (
    <div className="split" role="table" aria-label={title}>
      <div className="split-h" role="row">
        <span role="columnheader">{title}</span>
        <span role="columnheader">Record</span>
        <span aria-hidden />
        <span role="columnheader">Win</span>
        <span role="columnheader">ROI</span>
        <span role="columnheader">Profit</span>
      </div>
      {rows.length === 0 && <div className="split-r na">Nothing yet</div>}
      {rows.map((x) => (
        <div className="split-r" key={x.key} role="row">
          <span className="split-l" title={x.label}>
            {x.label}
          </span>
          <span className="lead">{wlText(x.stats)}</span>
          <WaitMark n={x.stats.pending} />
          <span>{pct0(x.stats.winRate)}</span>
          {x.stats.priced && x.stats.roi != null ? (
            <span className={tone(x.stats.roi)}>{signedPct(x.stats.roi)}</span>
          ) : (
            <span className="na">—</span>
          )}
          <MoneyText units={x.stats.priced ? x.stats.units : null} />
        </div>
      ))}
    </div>
  );
}

/** Bets still waiting on a result: a small muted clock + count, in its own slot so records stay on one line. */
function WaitMark({ n }: { n: number }) {
  if (!n) return <span aria-hidden />;
  return (
    <span className="split-wait" title={`${n} waiting on results`}>
      <Clock3 className="ico" aria-hidden />
      {n}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

/** Dollars at the flat stake from units, or null when nothing had a price. */
export const unitsMoney = (units: number | null) =>
  units == null ? null : Math.round(units * STAKE_DOLLARS * 100) / 100;

function MoneyText({ units }: { units: number | null }) {
  const d = unitsMoney(units);
  if (d == null) return <span className="na">—</span>;
  return <span className={tone(d)}>{fmtMoney(d)}</span>;
}

export const tone = (x: number | null) => (x == null || x === 0 ? "" : x > 0 ? "pos" : "neg");
export const wlText = (s: RecordStats) => `${s.won}–${s.lost}${s.push ? `–${s.push}` : ""}`;
export const recordText = (s: RecordStats) => `${wlText(s)}${s.pending ? ` (${s.pending} waiting)` : ""}`;

export const RESULT: Record<string, { text: string; cls: string }> = {
  win: { text: "Won", cls: "pos" },
  loss: { text: "Lost", cls: "neg" },
  push: { text: "Push", cls: "na" },
  void: { text: "Void", cls: "na" },
};

const DAYS_LISTED = 10;

/** Your bets, one row per day with that day's totals. Click a day to open its bets; click a bet to edit it. */
function PickTable({
  picks,
  days,
  fmt,
  onEdit,
}: {
  picks: PickView[];
  days: RecordReport["byDay"];
  fmt: OddsFormat;
  onEdit: (p: PickView) => void;
}) {
  const byDate = new Map<string, PickView[]>();
  for (const p of picks) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  const stats = new Map(days.map((d) => [d.date, d]));
  const dates = [...byDate.keys()].sort((a, b) => b.localeCompare(a));
  const [open, setOpen] = useState<Set<string>>(() => new Set(dates.slice(0, 1)));
  const [all, setAll] = useState(false);
  const shown = all ? dates : dates.slice(0, DAYS_LISTED);
  const toggle = (d: string) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(d)) next.delete(d);
      else next.add(d);
      return next;
    });
  return (
    <section className="rec-panel tbl-wrap rec-picks">
      <h3>
        Your bets <span className="aside">Click a day to see its bets</span>
      </h3>
      <table>
        <thead>
          <tr>
            <th>Day</th>
            <th>Bets</th>
            <th>Record</th>
            <th>Win rate</th>
            <th>Flow expected</th>
            <th>Beat the close</th>
            <th>Profit</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((date) => {
            const list = byDate.get(date)!;
            const d = stats.get(date);
            const isOpen = open.has(date);
            return (
              <Fragment key={date}>
                <tr
                  className={`day-row${isOpen ? " open" : ""}`}
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggle(date)}
                  onKeyDown={(e) =>
                    (e.key === "Enter" || e.key === " ") && (e.preventDefault(), toggle(date))
                  }
                >
                  <td className="lead">
                    <span className="day-name">
                      <ChevronRight className="ico day-chev" aria-hidden="true" />
                      {fmtDay(date)}
                    </span>
                  </td>
                  <td>{list.length}</td>
                  <td className="lead">{d ? recordText(d.stats) : "—"}</td>
                  <td>{d ? pct0(d.stats.winRate) : "—"}</td>
                  <td>{d?.stats.expectedWinRate != null ? pct0(d.stats.expectedWinRate) : "—"}</td>
                  <td>
                    {d?.stats.clv.n ? (
                      `${d.stats.clv.beat} of ${d.stats.clv.n}`
                    ) : (
                      <span className="na">—</span>
                    )}
                  </td>
                  <td className={d?.stats.priced ? tone(d.profit) : ""}>
                    {d?.stats.priced ? fmtMoney(d.profit) : <span className="na">—</span>}
                  </td>
                </tr>
                {isOpen && (
                  <tr className="day-bets">
                    <td colSpan={7}>
                      <DayBets picks={list} fmt={fmt} onEdit={onEdit} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {dates.length > DAYS_LISTED && (
        <button className="tb rec-more" onClick={() => setAll((x) => !x)}>
          {all ? `Show the latest ${DAYS_LISTED} days` : `Show all ${dates.length} days`}
        </button>
      )}
    </section>
  );
}

function DayBets({
  picks,
  fmt,
  onEdit,
}: {
  picks: PickView[];
  fmt: OddsFormat;
  onEdit: (p: PickView) => void;
}) {
  return (
    <div className="db">
      <div className="db-h">
        <span>Bet</span>
        <span>Price</span>
        <span>Flow's chance</span>
        <span>Closing price</span>
        <span>Result</span>
        <span>Profit</span>
      </div>
      {picks.map((p) => {
        const res = p.outcome ? RESULT[p.outcome]! : null;
        return (
          <button
            key={p.id}
            className="db-r"
            onClick={() => onEdit(p)}
            title="Fix this bet's price or result"
          >
            <span className="db-bet">
              <b>
                {p.kind === "prop" ? `${p.subject} · ` : ""}
                {p.market}
              </b>
              <small>{p.league}</small>
            </span>
            <span>
              {p.odds != null ? fmtOdds(p.odds, fmt) : <span className="na">Not entered</span>}
              {p.priceLabel && <small>{p.priceLabel}</small>}
            </span>
            <span
              title={
                p.altFrom != null
                  ? `Flow redid its chance at your line. The board had ${p.altFrom}.`
                  : undefined
              }
            >
              {p.estimate != null ? pct0(p.estimate) : <span className="na">—</span>}
              {p.estimate != null && p.altFrom != null && <small>your line</small>}
            </span>
            <span className={p.clv == null ? "" : p.clv > 0 ? "pos" : p.clv < 0 ? "neg" : ""}>
              {p.closeOdds != null ? fmtOdds(p.closeOdds, fmt) : <span className="na">—</span>}
              {p.closeOdds != null && p.clv == null && <small>other line</small>}
            </span>
            <span className={res?.cls ?? "na"}>
              {res ? res.text : "Waiting"}
              {p.gradedBy === "you" && <small>set by you</small>}
            </span>
            <span className={tone(p.profit)}>
              {p.profit != null ? fmtMoney(p.profit) : <span className="na">—</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export const DAYS_SHOWN = 30;

/** The last 30 days for the profit chart, oldest first, with the scale and its best and worst days. */
export function profitWindow(days: RecordReport["byDay"], allTotal: number) {
  const shown = days.slice(0, DAYS_SHOWN).reverse();
  const priced = shown.filter((d) => d.stats.priced > 0);
  // The headline total comes from the report (core math); only a cut-down window sums its own days.
  const total = days.length <= DAYS_SHOWN ? allTotal : priced.reduce((t, d) => t + d.profit, 0);
  const up = Math.max(0, ...priced.map((d) => d.profit));
  const down = Math.max(0, ...priced.map((d) => -d.profit));
  const span = up + down || 1;
  const best = priced.length ? priced.reduce((a, b) => (b.profit > a.profit ? b : a)) : null;
  const worst = priced.length ? priced.reduce((a, b) => (b.profit < a.profit ? b : a)) : null;
  return { shown, priced, total, up, span, best, worst };
}

/** Daily profit as bars around a zero line: mint above, rose below. Hover a bar for that day's record. */
function ProfitByDay({
  days,
  total: allTotal,
  unit,
}: {
  days: RecordReport["byDay"];
  total: number;
  unit: string;
}) {
  const { shown, priced, total, up, span, best, worst } = profitWindow(days, allTotal);
  return (
    <>
      <h3>
        Profit by day
        {priced.length > 0 && <span className={`aside ${tone(total)}`}>{fmtMoney(total)}</span>}
      </h3>
      <p className="exp">
        {best && worst
          ? `Best day ${fmtMoney(best.profit)}. Worst day ${fmtMoney(worst.profit)}.`
          : `Shows up once a ${unit} with a price is graded.`}
      </p>
      <div className="pbd" role="img" aria-label={`Profit by day over ${shown.length} days`}>
        <div className="pbd-plot" style={{ ["--zero" as string]: `${(up / span) * 100}%` }}>
          {shown.map((d) => {
            const h = d.stats.priced ? (Math.abs(d.profit) / span) * 100 : 0;
            return (
              <span
                key={d.date}
                className="pbd-col"
                title={`${fmtDay(d.date)}: ${recordText(d.stats)}${d.stats.priced ? `, ${fmtMoney(d.profit)}` : ""}`}
              >
                <i
                  className={d.profit >= 0 ? "pos" : "neg"}
                  style={{ height: `${Math.max(h, d.stats.priced ? 1.5 : 0)}%` }}
                />
              </span>
            );
          })}
        </div>
        {shown.length > 0 && (
          <div className="pbd-x">
            <span>{fmtDay(shown[0]!.date)}</span>
            <span>{fmtDay(shown[shown.length - 1]!.date)}</span>
          </div>
        )}
      </div>
    </>
  );
}
