import { MIN_FOR_VERDICT, scorecardCounts, type ModelChange, type ScorecardReport } from "@flow/core";
import {
  Check,
  ChevronRight,
  CircleX,
  Clock,
  Flag,
  GitBranch,
  Lock,
  Rows3,
  SlidersHorizontal,
  Target,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import {
  changeText,
  GROUPS,
  headline,
  n0,
  RANGES,
  signed,
  summaryStats,
  tone,
  trustLadder,
  useScorecardView,
  VerdictPill,
} from "../../components/scorecard/ScorecardPage";
import { RangeBar } from "../../components/scorecard/charts";
import { useScorecard } from "../../hooks/queries";
import type { PageProps } from "../PhoneApp";
import { Cell, Ico, LargeTitle, Segmented, Sheet } from "../phone-ui";
import { PhoneCalibration, PhoneCloseChart } from "./scorecard/charts";
import { GroupSheet } from "./scorecard/GroupSheet";
import { closeTotal, groupSegments, versionLabel } from "./scorecard/logic";

/** Scorecard on a phone: the verdict in words first, then the proof, then which kinds of plays to trust. */
export function PhoneScorecard(p: PageProps) {
  const { opts, set, params } = useScorecardView(p.meta);
  const { data: r, error } = useScorecard(params);
  const [sel, setSel] = useState<string | null>(null);
  const [versions, setVersions] = useState(false);
  const mine = opts.view === "picks";
  const c = r ? scorecardCounts(r) : null;
  const range = opts.range === "all" ? "all time" : `last ${opts.range} days`;

  return (
    <div className="msc">
      <LargeTitle
        title="Scorecard"
        actions={
          r ? (
            <button
              className="msc-model"
              onClick={() => setVersions(true)}
              aria-label={`Model ${versionLabel(r.version)}. Change model`}
            >
              <Ico I={GitBranch} small />
              <span>{versionLabel(r.version).split(" · ")[0]}</span>
            </button>
          ) : null
        }
        sub={
          <>
            <b>{mine ? "Your bets" : "Every Flow play"}</b>
            {opts.league ? ` in ${opts.league}` : ""}, {range}
          </>
        }
      />

      <Segmented
        label="Whose plays"
        options={[
          { id: "all", name: "Every Flow play" },
          { id: "picks", name: "My bets" },
        ]}
        value={opts.view}
        onChange={(view) => set({ view })}
      />
      <div className="m-chips msc-chips" role="group" aria-label="Dates and sport">
        {RANGES.map((x) => (
          <button
            key={x.key}
            className="m-chip"
            aria-pressed={opts.range === x.key}
            onClick={() => set({ range: x.key })}
          >
            {x.label}
          </button>
        ))}
        <span className="msc-chipgap" aria-hidden />
        <button className="m-chip" aria-pressed={opts.league == null} onClick={() => set({ league: null })}>
          All sports
        </button>
        {p.meta.leagues.map((l) => (
          <button
            key={l}
            className="m-chip"
            aria-pressed={opts.league === l}
            onClick={() => set({ league: l })}
          >
            {l}
          </button>
        ))}
      </div>

      {error && (
        <p className="m-err" role="alert">
          <b>Couldn't load the scorecard.</b>
          {error.message}
        </p>
      )}
      {!r && !error && (
        <div className="m-skel" aria-busy="true" aria-label="Loading the scorecard">
          <i />
          <i />
          <i />
        </div>
      )}
      {r && c && <Report r={r} mine={mine} counts={c} onPick={setSel} />}

      <GroupSheet
        seg={r?.segments.find((s) => s.id === sel) ?? null}
        fmt={p.fmt}
        onClose={() => setSel(null)}
      />
      {r && (
        <Sheet open={versions} onClose={() => setVersions(false)} title="Model version" cancel="Done">
          <p className="m-note msc-sheetnote">
            Every play is stamped with the model that made it, so versions never mix.
          </p>
          <div className="m-group">
            {(r.versions.length ? r.versions : [{ version: r.version, plays: r.overall.plays }]).map((v) => (
              <Cell
                key={v.version}
                label={`Model ${versionLabel(v.version)}`}
                sub={`${n0(v.plays)} plays`}
                onClick={() => {
                  set({ version: v.version });
                  setVersions(false);
                }}
              >
                {v.version === r.version && <Ico I={Check} small className="msc-check" />}
              </Cell>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Report({
  r,
  mine,
  counts,
  onPick,
}: {
  r: ScorecardReport;
  mine: boolean;
  counts: ReturnType<typeof scorecardCounts>;
  onPick: (id: string) => void;
}) {
  const h = headline(r, mine);
  const stats = summaryStats(r);
  const closeN = closeTotal(r);
  const groups = groupSegments(r.segments, GROUPS);
  return (
    <>
      <section className="msc-hero" aria-label="The verdict">
        <p>
          {h.lead}
          <em>{h.rest}</em>
        </p>
        <Trust decided={r.overall.decided} />
      </section>

      <div className="msc-tiles" role="group" aria-label="Where the model stands">
        <div>
          <b className="tn">{n0(counts.waiting)}</b>
          <span>Waiting</span>
        </div>
        <div>
          <b className={`tn ${counts.working ? "pos" : ""}`}>{counts.working}</b>
          <span>Working</span>
        </div>
        <div>
          <b className={`tn ${counts.notWorking ? "neg" : ""}`}>{counts.notWorking}</b>
          <span>Not working</span>
        </div>
        <div>
          <b className={`tn ${counts.changesReady ? "watch" : ""}`}>{counts.changesReady}</b>
          <span>Changes</span>
        </div>
      </div>

      <section className="msc-stats" aria-label="Summary">
        {stats.map((s, i) => (
          <div key={s.label} className={i === 0 ? "wide" : ""}>
            <span className="lbl">{s.label}</span>
            <span className={`big tn ${s.cls}`}>{s.big}</span>
            <span className="sub">{s.sub}</span>
          </div>
        ))}
      </section>

      <section className="msc-sec">
        <h2 className="msc-h2">
          <Ico I={Target} small />
          Are {mine ? "the chances on your bets" : "Flow's chances"} honest?
        </h2>
        {r.calibration.n >= MIN_FOR_VERDICT ? (
          <>
            <p className="msc-sub">
              Each dot is a group of plays. On the dashed line, Flow's 60% plays win 60%. Below it, Flow was
              too sure. Tap a dot.
            </p>
            <PhoneCalibration buckets={r.calibration.buckets} />
          </>
        ) : (
          <Locked
            title={`Unlocks at ${MIN_FOR_VERDICT} graded plays`}
            body={`${n0(r.calibration.n)} so far. A firm answer needs about 1,000.`}
          />
        )}
      </section>

      <section className="msc-sec">
        <h2 className="msc-h2">
          <Ico I={Flag} small />
          Did {mine ? "your price" : "Flow"} beat the closing price?
        </h2>
        {closeN >= MIN_FOR_VERDICT ? (
          <>
            <p className="msc-sub">
              If the price at game start moved toward {mine ? "your" : "Flow's"} side, {mine ? "you" : "Flow"}{" "}
              saw it early. This shows up in weeks. Wins and losses take months.
            </p>
            <div className="msc-clv">
              <div>
                <span className={`big tn ${tone(r.overall.close.avg)}`}>
                  {r.overall.close.avg == null
                    ? "–"
                    : `${r.overall.close.avg > 0 ? "+" : r.overall.close.avg < 0 ? "–" : ""}${Math.abs(r.overall.close.avg).toFixed(1)}`}
                </span>
                <span className="lbl">pts better than the close</span>
              </div>
              <div>
                <span className="big tn">{n0(closeN)}</span>
                <span className="lbl">with a closing price</span>
              </div>
            </div>
            <PhoneCloseChart weeks={r.closeWeeks} />
          </>
        ) : (
          <Locked
            title={`Unlocks at ${MIN_FOR_VERDICT} plays with a closing price`}
            body={`${n0(closeN)} saved so far. Flow saves the last price before each game starts.`}
          />
        )}
      </section>

      <section className="msc-sec">
        <h2 className="msc-h2">
          <Ico I={Rows3} small />
          Which plays to trust
        </h2>
        <p className="msc-sub">
          The bar is where the true ROI probably sits, from –20% to +20%. If it crosses the middle line, we
          can't tell yet. Tap a group.
        </p>
        <div className="msc-rules">
          <span>
            <VerdictPill v="working" /> range above 0, beats the close
          </span>
          <span>
            <VerdictPill v="not_working" /> range below 0, or losing to the close
          </span>
          <span>
            <VerdictPill v="too_few" /> under {MIN_FOR_VERDICT} priced
          </span>
        </div>
        {groups.length === 0 ? (
          <Locked
            title="No plays in this view yet"
            body="Change the dates or sport, or check back after grading."
          />
        ) : (
          groups.map((g) => (
            <div key={g.key}>
              <p className="m-group-label">{g.label}</p>
              <div className="m-group msc-segs">
                {g.rows.map((s) => {
                  const sc = s.score;
                  const priced = sc.priced >= MIN_FOR_VERDICT;
                  return (
                    <button
                      key={s.id}
                      className={`msc-seg ${priced ? "" : "dim"}`}
                      onClick={() => onPick(s.id)}
                    >
                      <span className="msc-seg-top">
                        <span className="nm">
                          {s.label}
                          {s.sub && <small>{s.sub}</small>}
                        </span>
                        <VerdictPill v={sc.verdict} />
                        <Ico I={ChevronRight} small className="chev" />
                      </span>
                      <span className="msc-seg-mid tn">
                        <span>
                          {sc.won}–{sc.lost}
                        </span>
                        <span className={sc.range ? tone(sc.range.roi) : "mut"}>
                          {sc.range ? `${signed(sc.range.roi)} ROI` : "No priced results"}
                        </span>
                        <span className="mut">
                          {n0(sc.priced)} priced
                          {sc.close.n ? ` · beat close ${Math.round((sc.close.beatRate ?? 0) * 100)}%` : ""}
                        </span>
                      </span>
                      {sc.range && <RangeBar range={sc.range} faint={!priced} />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </section>

      <section className="msc-sec">
        <h2 className="msc-h2">
          <Ico I={Wrench} small />
          What the data says to change
        </h2>
        <p className="msc-sub">
          Worked out from the numbers above by fixed rules, never by AI. Nothing changes on its own.
        </p>
        {r.changes.length ? (
          <div className="m-group">
            {r.changes.map((ch, i) => (
              <Change key={i} c={ch} />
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

function Trust({ decided }: { decided: number }) {
  const { idx, stages } = trustLadder(decided);
  return (
    <div className="msc-trust">
      <div className="msc-trust-l">
        <span>How much to trust these numbers</span>
        <b className="tn">{n0(decided)} graded</b>
      </div>
      <div className="scr-ladder" aria-hidden>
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

function Locked({ title, body, icon = Clock }: { title: string; body: string; icon?: LucideIcon }) {
  return (
    <div className="msc-locked">
      <Ico I={icon} small />
      <div>
        <b>{title}</b>
        <p>{body}</p>
      </div>
    </div>
  );
}

function Change({ c }: { c: ModelChange }) {
  const t = changeText(c);
  return (
    <div className="msc-chg">
      <Ico I={c.kind === "hide_group" ? CircleX : SlidersHorizontal} small />
      <div>
        <b>{t.title}</b>
        <p>{t.body}</p>
        <span className={`st ${c.ready ? "ready" : ""}`}>{t.status}</span>
      </div>
    </div>
  );
}
