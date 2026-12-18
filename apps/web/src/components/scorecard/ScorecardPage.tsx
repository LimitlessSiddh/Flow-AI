import {
  addDays,
  MIN_FOR_FIRM_CUT,
  MIN_FOR_VERDICT,
  MIN_SAMPLES_TO_TUNE,
  TRUST_STAGES,
  type Meta,
  type ModelChange,
  type OddsFormat,
  type RecordView,
  type ScorecardReport,
  type ScorecardSegment,
  type ScoreGroup,
  type SegmentScore,
  scorecardCounts,
  type Verdict,
} from "@flow/core";
import {
  CircleCheckBig,
  CircleDashed,
  CircleX,
  Clock,
  Eye,
  Flag,
  GitBranch,
  Lock,
  Rows3,
  SlidersHorizontal,
  Tag,
  Target,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import type { ScorecardParams } from "../../api/client";
import { useScorecard } from "../../hooks/queries";
import { fmtDay, fmtOdds } from "../../lib/format";
import { load, save } from "../../lib/store";
import { PageHead } from "../PageHead";
import { CalibrationChart, CloseChart, RangeBar, TrendChart } from "./charts";

export type Range = "7" | "30" | "all";
export const RANGES: { key: Range; label: string }[] = [
  { key: "7", label: "7 days" },
  { key: "30", label: "30 days" },
  { key: "all", label: "All time" },
];
export const GROUPS: { key: ScoreGroup; label: string }[] = [
  { key: "league", label: "Sport" },
  { key: "kind", label: "Bet type" },
  { key: "stat", label: "Prop stat" },
  { key: "tier", label: "Flow Signal" },
  { key: "value", label: "Bet value" },
];

/** One look per verdict: colour role, icon and plain name. */
export const VERDICT: Record<Verdict, { label: string; cls: string; Icon: LucideIcon }> = {
  working: { label: "Working", cls: "v-work", Icon: CircleCheckBig },
  watch: { label: "Watch", cls: "v-watch", Icon: Eye },
  not_working: { label: "Not working", cls: "v-cut", Icon: CircleX },
  too_few: { label: "Too few", cls: "v-few", Icon: CircleDashed },
  needs_prices: { label: "Needs prices", cls: "v-few", Icon: Tag },
};

export function VerdictPill({ v }: { v: Verdict }) {
  const { label, cls, Icon } = VERDICT[v];
  return (
    <span className={`scr-pill ${cls}`}>
      <Icon className="ico" aria-hidden="true" />
      {label}
    </span>
  );
}

export interface ScorecardView {
  view: RecordView;
  range: Range;
  league: string | null;
  version: string | null;
}

/** Whose plays, which dates, which sport and model, remembered per device (the desktop and phone share it). */
export function useScorecardView(meta: Meta) {
  const [opts, setOpts] = useState(() =>
    load<ScorecardView>("flow-scorecard", { view: "all", range: "all", league: null, version: null }),
  );
  const set = (p: Partial<ScorecardView>) =>
    setOpts((cur) => {
      const next = { ...cur, ...p };
      save("flow-scorecard", next);
      return next;
    });
  const params: ScorecardParams = {
    view: opts.view,
    league: opts.league,
    version: opts.version,
    from: opts.range === "all" ? null : addDays(meta.today, -(Number(opts.range) - 1)),
  };
  return { opts, set, params };
}

export interface SummaryStat {
  label: string;
  big: string;
  /** tone class: pos, neg, mut or none */
  cls: string;
  sub: React.ReactNode;
}

/** The five summary numbers, each with its label, tone and the line under it. Shared with the phone. */
export function summaryStats(r: ScorecardReport): SummaryStat[] {
  const o = r.overall;
  const roi = r.range && o.priced >= MIN_FOR_VERDICT ? r.range : null;
  const cal = r.calibration.n >= MIN_FOR_VERDICT;
  return [
    {
      label: "Record",
      big: o.decided ? `${o.won}–${o.lost}` : "0–0",
      cls: "",
      sub: `${o.push ? `${o.push} pushes · ` : ""}${o.pending ? `${n0(o.pending)} waiting on results` : `${n0(o.decided)} graded`}`,
    },
    {
      label: `ROI at a flat $${r.stake}`,
      big: roi ? signed(roi.roi) : "–",
      cls: roi ? tone(roi.roi) : "mut",
      sub: roi ? (
        <>
          Likely between <span className="tn">{signed(roi.low)}</span> and{" "}
          <span className="tn">{signed(roi.high)}</span>
        </>
      ) : (
        `Shows at ${MIN_FOR_VERDICT} priced results (${n0(o.priced)} so far)`
      ),
    },
    {
      label: `Profit at a flat $${r.stake}`,
      big: o.priced >= MIN_FOR_VERDICT ? money(r.profit) : "–",
      cls: o.priced >= MIN_FOR_VERDICT ? tone(r.profit) : "mut",
      sub: o.priced ? `$${n0(o.priced * r.stake)} staked on paper` : "No priced results yet",
    },
    {
      label: "Beat the close",
      big: o.close.n >= MIN_FOR_VERDICT ? pctText(o.close.beatRate) : "–",
      cls: o.close.n >= MIN_FOR_VERDICT ? tone((o.close.beatRate ?? 0.5) - 0.5) : "mut",
      sub:
        o.close.n >= MIN_FOR_VERDICT
          ? `of ${n0(o.close.n)} plays with a closing price`
          : `${n0(o.close.n)} closing prices saved so far`,
    },
    {
      label: "Chance accuracy",
      big: cal && r.calibration.accuracy != null ? `${r.calibration.accuracy.toFixed(1)} pts` : "–",
      cls: cal ? "" : "mut",
      sub: cal ? "average miss between said and won" : `Shows at ${MIN_FOR_VERDICT} graded`,
    },
  ];
}

/** Which trust stage the graded count has reached, and how full each stage's bar is. */
export function trustLadder(decided: number) {
  const idx = TRUST_STAGES.reduce((a, t, i) => (decided >= t.from ? i : a), 0);
  return {
    idx,
    stages: TRUST_STAGES.map((t, i) => {
      const next = TRUST_STAGES[i + 1]?.from ?? t.from * 2;
      const fill = Math.max(0, Math.min(1, (decided - t.from) / (next - t.from)));
      return { ...t, fill: i < idx ? 1 : i === idx ? fill : 0 };
    }),
  };
}

/** Scorecard: is Flow's model right, and which kinds of plays can be trusted? */
export function ScorecardPage({ meta, fmt }: { meta: Meta; fmt: OddsFormat }) {
  const { opts, set, params } = useScorecardView(meta);
  const { data: r, error } = useScorecard(params);
  const [sel, setSel] = useState<string | null>(null);
  const selected = r?.segments.find((s) => s.id === sel) ?? null;
  const mine = opts.view === "picks";
  const c = r ? scorecardCounts(r) : null;
  const range = opts.range === "all" ? "all time" : `last ${opts.range} days`;

  return (
    <main className="wrap scr">
      <PageHead
        title="Scorecard"
        label="Where the model stands"
        sub={
          <>
            <b>{mine ? "Your bets" : "Every Flow play"}</b>
            {opts.league ? ` in ${opts.league}` : ""}, {range}. Is Flow's model right, and which kinds of
            plays can you trust?
          </>
        }
        tiles={[
          { label: "Waiting", value: c ? c.waiting : "—" },
          { label: "Groups working", value: c ? c.working : "—", tone: c?.working ? "pos" : undefined },
          {
            label: "Groups not working",
            value: c ? c.notWorking : "—",
            tone: c?.notWorking ? "neg" : undefined,
          },
          {
            label: "Changes ready",
            value: c ? c.changesReady : "—",
            tone: c?.changesReady ? "watch" : undefined,
          },
        ]}
      />
      <div className="scr-bar">
        <div className="tabs" role="group" aria-label="Whose plays">
          <button aria-pressed={!mine} onClick={() => set({ view: "all" })}>
            Every Flow play
          </button>
          <button aria-pressed={mine} onClick={() => set({ view: "picks" })}>
            My bets
          </button>
        </div>
        <div className="tabs" role="group" aria-label="Time range">
          {RANGES.map((x) => (
            <button key={x.key} aria-pressed={opts.range === x.key} onClick={() => set({ range: x.key })}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="tabs" role="group" aria-label="Sport">
          <button aria-pressed={opts.league == null} onClick={() => set({ league: null })}>
            All sports
          </button>
          {meta.leagues.map((l) => (
            <button key={l} aria-pressed={opts.league === l} onClick={() => set({ league: l })}>
              {l}
            </button>
          ))}
        </div>
        <span className="spacer" />
        {r && <VersionPicker r={r} onPick={(v) => set({ version: v })} />}
      </div>

      {error && <div className="empty">{error.message}</div>}
      {!r && !error && <div className="empty">Loading the scorecard…</div>}
      {r && <Report r={r} mine={mine} onPick={setSel} sel={sel} />}
      <Pane seg={selected} fmt={fmt} onClose={() => setSel(null)} />
    </main>
  );
}

function VersionPicker({ r, onPick }: { r: ScorecardReport; onPick: (v: string | null) => void }) {
  const label = (v: string) => v.replace("+form", " · form ");
  if (r.versions.length < 2)
    return (
      <span
        className="scr-ver"
        title="Every play is stamped with the model that made it, so versions never mix"
      >
        <GitBranch className="ico" aria-hidden="true" />
        Model {label(r.version)}
      </span>
    );
  return (
    <label className="scr-ver">
      <GitBranch className="ico" aria-hidden="true" />
      <span className="sr-only">Model version</span>
      <select value={r.version} onChange={(e) => onPick(e.target.value)}>
        {r.versions.map((v) => (
          <option key={v.version} value={v.version}>
            Model {label(v.version)} ({v.plays.toLocaleString()} plays)
          </option>
        ))}
      </select>
    </label>
  );
}

export const pctText = (x: number | null, dp = 1) => (x == null ? "–" : `${(x * 100).toFixed(dp)}%`);
export const signed = (x: number, dp = 1) =>
  `${x > 0 ? "+" : x < 0 ? "–" : ""}${Math.abs(x * 100).toFixed(dp)}%`;
export const tone = (x: number | null | undefined) => (x == null ? "" : x > 0 ? "pos" : x < 0 ? "neg" : "");
export const n0 = (n: number) => n.toLocaleString("en-US");

function listJoin(a: string[]) {
  if (a.length < 3) return a.join(" and ");
  return `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
}

export function headline(r: ScorecardReport, mine: boolean): { lead: string; rest: string } {
  const who = mine ? "your bets" : "Flow";
  const o = r.overall;
  if (o.plays === 0)
    return {
      lead: "Nothing saved yet.",
      rest: mine
        ? " Log a bet on My record and it shows up here once it's graded."
        : " Flow saves every play on the board and grades it from box scores after the game.",
    };
  if (o.decided === 0)
    return {
      lead: `Too early to judge ${who}.`,
      rest: ` ${n0(o.plays)} saved, none graded yet. Grading runs at 2, 5 and 8 AM.`,
    };
  if (o.decided < MIN_FOR_VERDICT)
    return {
      lead: `Too early to judge ${who}.`,
      rest: ` ${n0(o.decided)} graded so far. The first honest read comes at ${MIN_FOR_VERDICT}.`,
    };
  const fine = r.segments.filter((s) => s.group !== "league" && s.group !== "kind");
  const working = fine.filter((s) => s.score.verdict === "working").map((s) => s.name);
  const cut = fine.filter((s) => s.score.verdict === "not_working").map((s) => s.name);
  const g = r.range;
  const Who = mine ? "Your bets are" : "Flow is";
  const lead = !g
    ? `${mine ? "Your bets have" : "Flow's plays have"} no prices yet, so there's no ROI to judge.`
    : g.low > 0
      ? `${Who} ahead, and the range says it's probably real.`
      : g.high < 0
        ? `${Who} behind, and the range says it's probably real.`
        : g.roi >= 0
          ? `${Who} slightly ahead, but it isn't proven yet.`
          : `${Who} slightly behind, but it's too close to call.`;
  const parts: string[] = [];
  if (working.length) parts.push(`${listJoin(working)} ${working.length > 1 ? "are" : "is"} working`);
  if (cut.length) parts.push(`${listJoin(cut)} ${cut.length > 1 ? "are" : "is"} not`);
  const rest = parts.length ? ` ${cap(parts.join("; "))}.` : " No group is clearly working or failing yet.";
  return { lead, rest };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Report({
  r,
  mine,
  sel,
  onPick,
}: {
  r: ScorecardReport;
  mine: boolean;
  sel: string | null;
  onPick: (id: string) => void;
}) {
  const o = r.overall;
  const h = headline(r, mine);
  const closeTotal = r.closeWeeks.reduce((a, w) => a + w.n, 0);
  return (
    <>
      <section className="scr-read">
        <p>
          {h.lead}
          <em>{h.rest}</em>
        </p>
        <Trust decided={o.decided} />
      </section>

      <section className="scr-strip" aria-label="Summary">
        {summaryStats(r).map((x) => (
          <Stat key={x.label} label={x.label} big={x.big} cls={x.cls}>
            {x.sub}
          </Stat>
        ))}
      </section>

      <div className="scr-pair">
        <section>
          <h2>
            <Target className="ico" aria-hidden="true" />
            Are {mine ? "the chances on your bets" : "Flow's chances"} honest?
          </h2>
          {r.calibration.n >= MIN_FOR_VERDICT ? (
            <>
              <p className="scr-sub">
                Each dot is a group of plays. On the dashed line, Flow's 60% plays win 60%. Below it, Flow was
                too sure. The bar shows how far off the dot could be by luck. Groups under 20 plays are left
                out.
              </p>
              <CalibrationChart buckets={r.calibration.buckets} />
              <div className="scr-legend">
                <span>
                  <i className="sw" />
                  Perfectly honest
                </span>
                <span>
                  <i className="dot" />
                  What happened (bigger dot, more plays)
                </span>
                <span>
                  <i className="bnd" />
                  Likely range
                </span>
              </div>
            </>
          ) : (
            <Locked
              title={`Unlocks at ${MIN_FOR_VERDICT} graded plays`}
              body={`${n0(r.calibration.n)} so far. A firm answer needs about 1,000.`}
            />
          )}
        </section>
        <section>
          <h2>
            <Flag className="ico" aria-hidden="true" />
            Did {mine ? "your price" : "Flow"} beat the closing price?
          </h2>
          {closeTotal >= MIN_FOR_VERDICT ? (
            <>
              <p className="scr-sub">
                If the price at game start moved toward {mine ? "your" : "Flow's"} side,{" "}
                {mine ? "you" : "Flow"} saw it early. This shows up in weeks. Wins and losses take months.
              </p>
              <div className="scr-clv">
                <div>
                  <span className={`big tn ${tone(o.close.avg)}`}>
                    {o.close.avg == null
                      ? "–"
                      : `${o.close.avg > 0 ? "+" : o.close.avg < 0 ? "–" : ""}${Math.abs(o.close.avg).toFixed(1)}`}
                  </span>
                  <span className="lbl">pts better than the close, on average</span>
                </div>
                <div>
                  <span className="big tn">{n0(closeTotal)}</span>
                  <span className="lbl">plays with a closing price</span>
                </div>
              </div>
              <CloseChart weeks={r.closeWeeks} />
            </>
          ) : (
            <Locked
              title={`Unlocks at ${MIN_FOR_VERDICT} plays with a closing price`}
              body={`${n0(closeTotal)} saved so far. Flow saves the last price before each game starts.`}
            />
          )}
        </section>
      </div>

      <section className="scr-segs">
        <div className="scr-segs-head">
          <div>
            <h2>
              <Rows3 className="ico" aria-hidden="true" />
              Which plays to trust
            </h2>
            <p className="scr-sub">
              The bar is where the true ROI probably sits. If it crosses the middle line, we can't tell yet.
              Click a row for details.
            </p>
          </div>
          <div className="scr-rules">
            <VerdictPill v="working" />
            <span>range above 0, beats the close</span>
            <VerdictPill v="not_working" />
            <span>range below 0, or losing to the close too</span>
            <VerdictPill v="too_few" />
            <span>under {MIN_FOR_VERDICT} priced</span>
          </div>
        </div>
        {r.segments.length === 0 ? (
          <Locked
            title="No plays in this view yet"
            body="Change the dates or sport, or check back after grading."
          />
        ) : (
          <div className="scr-tblwrap">
            <table className="scr-tbl">
              <thead>
                <tr>
                  <th>Group</th>
                  <th className="r">Priced</th>
                  <th className="r">Record</th>
                  <th className="r">ROI</th>
                  <th className="scr-rng-h">
                    Likely ROI range <span className="tn">–20% · 0 · +20%</span>
                  </th>
                  <th className="r">Beat close</th>
                  <th className="r">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {GROUPS.map((g) => {
                  const rows = r.segments.filter((s) => s.group === g.key);
                  if (!rows.length) return null;
                  return (
                    <Fragment key={g.key}>
                      <tr className="scr-grp">
                        <td colSpan={7}>{g.label}</td>
                      </tr>
                      {rows.map((s) => (
                        <SegmentRow key={s.id} s={s} selected={sel === s.id} onPick={() => onPick(s.id)} />
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="scr-changes">
        <h2>
          <Wrench className="ico" aria-hidden="true" />
          What the data says to change in the model
        </h2>
        <p className="scr-sub">
          Worked out from the numbers above by fixed rules, never by AI. Nothing changes on its own.
        </p>
        {r.changes.length ? (
          <div className="scr-chg-list">
            {r.changes.map((c, i) => (
              <ChangeRow key={i} c={c} />
            ))}
          </div>
        ) : (
          <Locked
            icon={Lock}
            title="No changes suggested yet"
            body={`Flow suggests a change only when there are enough plays to be sure. The form-weight check needs ${r.tuning.needed} priced results (${n0(r.tuning.n)} so far).`}
          />
        )}
      </section>
    </>
  );
}

export const money = (x: number) => `${x >= 0 ? "+" : "–"}$${Math.abs(x).toFixed(0)}`;

function Stat({
  label,
  big,
  cls = "",
  children,
}: {
  label: string;
  big: string;
  cls?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <span className="lbl">{label}</span>
      <span className={`big ${cls}`}>{big}</span>
      <span className="sub">{children}</span>
    </div>
  );
}

function Trust({ decided }: { decided: number }) {
  const { idx, stages } = trustLadder(decided);
  return (
    <div className="scr-trust">
      <div className="lbl">
        <span>How much to trust these numbers</span>
        <b className="tn">{n0(decided)} graded</b>
      </div>
      <div className="scr-ladder" aria-hidden="true">
        {stages.map((t) => (
          <span key={t.stage}>
            <i style={{ width: `${t.fill * 100}%` }} />
          </span>
        ))}
      </div>
      <div className="scr-ladder-k">
        {stages.map((t, i) => (
          <span key={t.stage} className={i === idx ? "on" : ""}>
            {t.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Locked({ title, body, icon: Icon = Clock }: { title: string; body: string; icon?: LucideIcon }) {
  return (
    <div className="scr-locked">
      <Icon className="ico" aria-hidden="true" />
      <b>{title}</b>
      <p>{body}</p>
    </div>
  );
}

function SegmentRow({ s, selected, onPick }: { s: ScorecardSegment; selected: boolean; onPick: () => void }) {
  const sc = s.score;
  const g = sc.range;
  const priced = sc.priced >= MIN_FOR_VERDICT;
  return (
    <tr
      className={`scr-row ${priced ? "" : "dim"}`}
      tabIndex={0}
      aria-selected={selected}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
    >
      <td className="name">
        {s.label}
        {s.sub && <small>{s.sub}</small>}
      </td>
      <td className="r tn">{n0(sc.priced)}</td>
      <td className="r tn">
        {sc.won}–{sc.lost}
      </td>
      <td className={`r tn ${g ? tone(g.roi) : "mut"}`}>{g ? signed(g.roi) : "–"}</td>
      <td>{g ? <RangeBar range={g} faint={!priced} /> : <span className="mut">No priced results</span>}</td>
      <td className={`r tn ${sc.close.beatRate != null && sc.close.beatRate < 0.5 ? "neg" : ""}`}>
        {sc.close.n ? `${Math.round((sc.close.beatRate ?? 0) * 100)}%` : "–"}
      </td>
      <td>
        <VerdictPill v={sc.verdict} />
      </td>
    </tr>
  );
}

export function changeText(c: ModelChange): { title: string; body: string; status: string } {
  const f = c.facts as Record<string, number | string | null>;
  const p = (x: unknown) => `${Math.round(Number(x) * 100)}%`;
  if (c.kind === "calibration") {
    const sure = f.direction === "too_sure";
    const span =
      f.to === 1
        ? `above ${p(f.from)}`
        : f.from === 0
          ? `below ${p(f.to)}`
          : `between ${p(f.from)} and ${p(f.to)}`;
    return {
      title: `${sure ? "Lower" : "Raise"} Flow's chances ${span}`,
      body: `Flow said ${pctText(Number(f.said))} and those plays won ${pctText(Number(f.won))}. Flow is too ${sure ? "sure" : "careful"} here, beyond what luck explains. ${sure ? "Leaning more on the price there would fix most of it." : "Leaning more on recent form there would fix most of it."}`,
      status: "Ready to review",
    };
  }
  if (c.kind === "form_weight") {
    const less = Number(f.best) < Number(f.current);
    return {
      title: `Move ${less ? "less" : "more"} toward recent form: ${f.best} instead of ${f.current}`,
      body: `With ${n0(Number(f.n))} priced results, a form weight of ${f.best} would have predicted best. That's past the ${MIN_SAMPLES_TO_TUNE} needed before changing it.`,
      status: "Ready to review",
    };
  }
  const beat = f.beatRate == null ? "" : `, and its price beat the close ${p(f.beatRate)} of the time`;
  return {
    title: `Hide ${f.label} from the board`,
    body: `Losing ${Math.abs(Number(f.roi) * 100).toFixed(1)}% over ${n0(Number(f.priced))} priced plays (likely ${signed(Number(f.low))} to ${signed(Number(f.high))})${beat}.`,
    status: c.ready ? "Ready to review" : `Trial, recheck at ${MIN_FOR_FIRM_CUT} (${c.needed} to go)`,
  };
}

function ChangeRow({ c }: { c: ModelChange }) {
  const t = changeText(c);
  const Icon = c.kind === "hide_group" ? CircleX : SlidersHorizontal;
  return (
    <div className="scr-chg">
      <Icon className="ico" aria-hidden="true" />
      <div>
        <b>{t.title}</b>
        <p>{t.body}</p>
      </div>
      <span className={`st ${c.ready ? "ready" : ""}`}>{t.status}</span>
    </div>
  );
}

export function why(s: SegmentScore): string {
  const g = s.range;
  const rng = g ? `${signed(g.low)} to ${signed(g.high)}` : "";
  switch (s.verdict) {
    case "working":
      return `The whole likely range is above zero (${rng})${s.close.beatRate != null ? ` and the price beat the close ${Math.round(s.close.beatRate * 100)}% of the time` : ""}. Both point the same way.`;
    case "not_working":
      return g && g.high < 0
        ? `The whole likely range is below zero (${rng}).`
        : `Losing ${Math.abs((g?.roi ?? 0) * 100).toFixed(1)}%, and the price lost to the close ${Math.round((1 - (s.close.beatRate ?? 0)) * 100)}% of the time. The market disagreed before the game, and the results agree.`;
    case "watch":
      return `The likely range (${rng}) crosses zero, so this could be luck either way. More plays will settle it.`;
    case "needs_prices":
      return "Most of these plays had an estimated line with no price, so there's no ROI to judge. Their hits still count toward whether Flow's chances are honest.";
    default:
      return `Only ${s.priced} priced results. Under ${MIN_FOR_VERDICT}, one hot or cold week can swing the numbers too much to read.`;
  }
}

function Pane({ seg, fmt, onClose }: { seg: ScorecardSegment | null; fmt: OddsFormat; onClose: () => void }) {
  useEffect(() => {
    if (!seg) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [seg, onClose]);
  const s = seg?.score;
  return (
    <>
      <div className={`scr-scrim ${seg ? "open" : ""}`} onClick={onClose} />
      <aside className={`scr-pane ${seg ? "open" : ""}`} aria-label="Group details" aria-hidden={!seg}>
        {seg && s && (
          <>
            <div className="scr-pane-h">
              <h3>
                {seg.label}
                {seg.sub ? ` · ${seg.sub}` : ""}
              </h3>
              <VerdictPill v={s.verdict} />
              <button className="tb icon" onClick={onClose} aria-label="Close">
                <X className="ico" />
              </button>
            </div>
            <div className="scr-pane-b">
              <p className="why">{why(s)}</p>
              <div className="scr-kv">
                <div>
                  <span className="lbl">Priced</span>
                  <span className="v tn">{n0(s.priced)}</span>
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
              {s.hitRate != null && (
                <p className="scr-sub">
                  Won {pctText(s.hitRate)} of {n0(s.decided)} graded
                  {s.said != null ? `. Flow said ${pctText(s.said)} on average.` : "."}
                </p>
              )}
              {s.trend.length >= 2 && (
                <div>
                  <h4>ROI over time</h4>
                  <TrendChart trend={s.trend} />
                </div>
              )}
              {s.recent.length > 0 && (
                <div>
                  <h4>Latest graded plays</h4>
                  <ul className="scr-plays">
                    {s.recent.map((p, i) => (
                      <li key={i}>
                        <span title={p.market}>{p.market}</span>
                        <span className="tn mut">
                          {p.odds == null ? fmtDay(p.date) : fmtOdds(p.odds, fmt)}
                        </span>
                        <span className={`res ${p.outcome === "win" ? "w" : "l"}`}>
                          {p.outcome === "win" ? "W" : "L"}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </aside>
    </>
  );
}
