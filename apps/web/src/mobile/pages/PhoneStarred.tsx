import type { PlaySummary } from "@flow/core";
import {
  ClipboardCheck,
  Copy,
  Eraser,
  ListPlus,
  ListX,
  Minus,
  Plus,
  Star,
  TriangleAlert,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "../../api/client";
import {
  cutVerdict,
  finalListSummary,
  finalListText,
  useStarred,
} from "../../components/starred/StarredPage";
import { fmtDay, pct0 } from "../../lib/format";
import { load, save } from "../../lib/store";
import type { PageProps } from "../PhoneApp";
import { BigButton, Ico, LargeTitle, Segmented, Sheet } from "../phone-ui";
import { CompareSheet } from "./starred/CompareSheet";
import { PHONE_SORTS, leaders, sortReview, type PhoneSort } from "./starred/review";
import { CutRow, ListRow, ReviewRow } from "./starred/rows";

type Seg = "review" | "list" | "cut";

/**
 * Starred on a phone. The final list's progress stays on top; one segment at a time below it:
 * To review (Keep or Scratch each play, or Select several), Final list (save it), Scratched (tag why).
 */
export function PhoneStarred(p: PageProps) {
  const { board, date, past, fmt, tz, toast } = p;
  if (!board) {
    return (
      <>
        <LargeTitle title="Starred" sub={fmtDay(date)} />
        {p.boardError ? (
          <p className="m-err" role="alert">
            <b>Couldn't load your starred plays.</b>
            {p.boardError.message}
          </p>
        ) : (
          <div className="m-skel" aria-busy="true" aria-label="Loading your starred plays">
            <i />
            <i />
            <i />
          </div>
        )}
      </>
    );
  }
  return <Starred key={date} {...p} board={board} date={date} past={past} fmt={fmt} tz={tz} toast={toast} />;
}

function Starred(p: PageProps & { board: NonNullable<PageProps["board"]> }) {
  const { board, date, past, fmt, tz, toast } = p;
  const [ticks, setTicks] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [compare, setCompare] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const st = useStarred({
    board,
    date,
    toast,
    onMove: (ids) => {
      if (ids === "all") {
        setTicks([]);
        setSelecting(false);
        setCompare(false);
      } else setTicks((x) => x.filter((id) => !ids.includes(id)));
    },
  });
  const { games, onPage, review, list, cut } = st;
  const [seg, setSeg] = useState<Seg>(() => (review.length || !list.length ? "review" : "list"));
  const [sort, setSortState] = useState<PhoneSort>(() => {
    const s = load<{ k?: string }>("flow-starred-sort", {});
    return PHONE_SORTS.some((x) => x.id === s.k) ? (s.k as PhoneSort) : "signal";
  });
  const setSort = (k: PhoneSort) => {
    setSortState(k);
    save("flow-starred-sort", { k, dir: k === "who" ? 1 : -1 }); // same key as the desktop table
  };
  const [goal, setGoalState] = useState(() => Number(p.meta.settings.listGoal) || 10);
  const setGoal = (g: number) => {
    const n = Math.max(1, Math.min(30, g));
    setGoalState(n);
    api.saveSettings({ listGoal: n }).catch(() => {});
  };

  const rows = useMemo(() => sortReview(review, sort), [review, sort]);
  const lead = useMemo(() => leaders(review), [review]);
  const ticked = rows.filter((x) => ticks.includes(x.id));
  const mateNo = (x: PlaySummary) => list.findIndex((y) => y.gameId === x.gameId) + 1;
  const sum = finalListSummary(list, games, goal);
  const keep = (x: PlaySummary) => st.move(x, "list", `${x.subject} is on your final list.`);
  const scratch = (x: PlaySummary) => st.move(x, "cut", `Scratched ${x.subject}.`);
  const tick = (id: string) => setTicks((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const copy = () =>
    navigator.clipboard.writeText(finalListText(list, games, fmt, date)).then(
      () => toast("Final list copied."),
      () => toast("Couldn't copy. Your browser blocked the clipboard."),
    );
  const segOpts: { id: Seg; name: React.ReactNode }[] = [
    {
      id: "review",
      name: (
        <>
          To review <span className="ms-n">{review.length}</span>
        </>
      ),
    },
    {
      id: "list",
      name: (
        <>
          Final list <span className="ms-n">{list.length}</span>
        </>
      ),
    },
    {
      id: "cut",
      name: (
        <>
          Scratched <span className="ms-n">{cut.length}</span>
        </>
      ),
    },
  ];

  return (
    <div className={`ms${selecting ? " is-selecting" : ""}`}>
      <LargeTitle
        title="Starred"
        sub={past ? `${fmtDay(date)} · a past day` : `Today · ${fmtDay(date)}`}
        actions={
          seg === "review" && rows.length > 0 ? (
            <button
              className="m-textbtn ms-select"
              onClick={() => {
                setSelecting((s) => !s);
                setTicks([]);
              }}
            >
              {selecting ? "Done" : "Select"}
            </button>
          ) : undefined
        }
      />

      {onPage.length === 0 ? (
        <div className="ms-empty">
          <span className="ms-empty-ico">
            <Ico I={Star} />
          </span>
          <b>Nothing starred yet.</b>
          <span>
            Tap the star on any play on the Board. Your starred plays line up here so you can compare them.
          </span>
          <BigButton quiet onClick={() => p.go("board")}>
            Go to the Board
          </BigButton>
        </div>
      ) : (
        <>
          <section className="ms-goal" aria-label="Final list progress">
            <div className="ms-goal-top">
              <div className="ms-count">
                <b>{sum.n}</b>
                <span>of {goal} on your final list</span>
              </div>
              <div className="ms-stepper" role="group" aria-label="Goal">
                <button aria-label="Lower goal" disabled={goal <= 1} onClick={() => setGoal(goal - 1)}>
                  <Ico I={Minus} small />
                </button>
                <span>Goal {goal}</span>
                <button aria-label="Raise goal" disabled={goal >= 30} onClick={() => setGoal(goal + 1)}>
                  <Ico I={Plus} small />
                </button>
              </div>
            </div>
            <div className="ms-segs" style={{ ["--goal" as string]: sum.segs }} aria-hidden>
              {Array.from({ length: sum.segs }, (_, i) => (
                <i key={i} className={i < sum.n ? (i >= goal ? "over" : "on") : undefined} />
              ))}
            </div>
            <p className={`ms-goal-note${sum.n === goal ? " done" : ""}`}>{sum.note}</p>
          </section>

          <div className="ms-seg">
            <Segmented
              label="Starred plays"
              options={segOpts}
              value={seg}
              onChange={(s) => {
                setSeg(s);
                setSelecting(false);
                setTicks([]);
              }}
            />
          </div>

          {seg === "review" && (
            <section aria-label="To review">
              {rows.length > 0 && (
                <div className="m-chips ms-sort" role="radiogroup" aria-label="Sort by">
                  {PHONE_SORTS.map((s) => (
                    <button
                      key={s.id}
                      className="m-chip"
                      role="radio"
                      aria-checked={sort === s.id}
                      aria-pressed={sort === s.id}
                      onClick={() => setSort(s.id)}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              {rows.length > 1 && !selecting && (
                <p className="ms-hint">Cyan underline marks the best number among these plays.</p>
              )}
              {selecting && (
                <div className="ms-selbar-top">
                  <span>
                    {ticked.length ? `${ticked.length} ticked` : "Tick the plays to keep or scratch"}
                  </span>
                  <button
                    className="m-textbtn"
                    onClick={() => setTicks(ticked.length === rows.length ? [] : rows.map((x) => x.id))}
                  >
                    {ticked.length === rows.length ? "Untick all" : "Tick all"}
                  </button>
                </div>
              )}
              {rows.length ? (
                <div className="ms-list">
                  {rows.map((x) => (
                    <ReviewRow
                      key={x.id}
                      p={x}
                      game={games.get(x.gameId)}
                      fmt={fmt}
                      tz={tz}
                      mate={mateNo(x)}
                      lead={lead}
                      selecting={selecting}
                      ticked={ticks.includes(x.id)}
                      onOpen={() => p.openPlay(x.id)}
                      onTick={() => tick(x.id)}
                      onKeep={() => keep(x)}
                      onScratch={() => scratch(x)}
                    />
                  ))}
                </div>
              ) : (
                <div className="m-empty">
                  <b>All reviewed.</b>Every starred play is on your final list or scratched.
                </div>
              )}
              {!selecting && (
                <div className="ms-bulk">
                  {review.length > 0 && (
                    <button
                      className="ms-quiet"
                      disabled={st.clearM.isPending}
                      onClick={() => st.bulk("rest")}
                    >
                      <Ico I={ListX} small />
                      Scratch the rest
                    </button>
                  )}
                  <button
                    className={`ms-quiet danger${st.arming ? " armed" : ""}`}
                    disabled={st.clearM.isPending}
                    onClick={() => (st.arming ? st.bulk("all") : st.setArming(true))}
                  >
                    <Ico I={Eraser} small />
                    {st.arming ? `Tap again to clear all ${onPage.length}` : "Clear all"}
                  </button>
                </div>
              )}
            </section>
          )}

          {seg === "list" && (
            <section aria-label="Final list">
              {list.length ? (
                <ol className="ms-fl">
                  {list.map((x, i) => (
                    <ListRow
                      key={x.id}
                      p={x}
                      n={i + 1}
                      game={games.get(x.gameId)}
                      fmt={fmt}
                      onOpen={() => p.openPlay(x.id)}
                      onUnkeep={() => st.move(x, "review", `${x.subject} moved back to review.`)}
                    />
                  ))}
                </ol>
              ) : (
                <div className="m-empty">
                  <b>Your final list is empty.</b>Press Keep on a play in To review to add it here.
                </div>
              )}
              <dl className="ms-stats">
                <div>
                  <dd>{sum.avgSignal ?? "—"}</dd>
                  <dt>Average signal</dt>
                </div>
                <div>
                  <dd>{pct0(sum.avgChance)}</dd>
                  <dt>Average chance</dt>
                </div>
                <div>
                  <dd>{sum.rated.length ? sum.expected.toFixed(1) : "—"}</dd>
                  <dt>Hits expected</dt>
                </div>
              </dl>
              {sum.rated.length > 0 && (
                <div className="ms-mix">
                  <div className="ms-mix-bar" aria-hidden>
                    {sum.likely > 0 && <i className="a" style={{ flexGrow: sum.likely }} />}
                    {sum.coin > 0 && <i className="b" style={{ flexGrow: sum.coin }} />}
                    {sum.long > 0 && <i className="c" style={{ flexGrow: sum.long }} />}
                  </div>
                  <div className="ms-mix-key">
                    <span>
                      <i className="a" />
                      {sum.likely} likely
                    </span>
                    <span>
                      <i className="b" />
                      {sum.coin} coin flip
                    </span>
                    <span>
                      <i className="c" />
                      {sum.long} long shot
                    </span>
                  </div>
                </div>
              )}
              {sum.warns.length > 0 && (
                <div className="ms-warns">
                  {sum.warns.map((w) => (
                    <p key={w}>
                      <Ico I={TriangleAlert} small />
                      <span>{w}</span>
                    </p>
                  ))}
                </div>
              )}
              <div className="ms-save">
                <BigButton disabled={!sum.n || st.logM.isPending} onClick={() => setConfirm(true)}>
                  <Ico I={ClipboardCheck} small />
                  {sum.n && sum.logged === sum.n ? "Saved to My record" : "Save to My record"}
                </BigButton>
                <button
                  className="m-big quiet ms-copy"
                  disabled={!sum.n}
                  onClick={copy}
                  aria-label="Copy the list"
                >
                  <Ico I={Copy} small />
                </button>
              </div>
              {sum.logged > 0 && (
                <p className="m-group-foot">
                  {sum.logged} of {sum.n} already in{" "}
                  <button className="ms-link" onClick={() => p.go("record")}>
                    My record
                  </button>
                  .
                </p>
              )}
              <p className="m-group-foot">
                Flow never places bets. Saving logs these as your picks so My record can grade them from box
                scores.
              </p>
            </section>
          )}

          {seg === "cut" && (
            <section aria-label="Scratched">
              <p className="ms-hint">{cutVerdict(cut)}</p>
              {cut.length ? (
                <div className="ms-cuts">
                  {cut.map((x) => (
                    <CutRow
                      key={x.id}
                      p={x}
                      game={games.get(x.gameId)}
                      fmt={fmt}
                      onOpen={() => p.openPlay(x.id)}
                      onReason={(r) => st.setReason(x, r)}
                      onRestore={() => st.move(x, "review", `${x.subject} is back in review.`)}
                    />
                  ))}
                </div>
              ) : (
                <div className="m-empty">
                  <b>Nothing scratched.</b>Scratched plays land here. Tag why you cut them if you want, and
                  Flow shows how those calls turned out.
                </div>
              )}
            </section>
          )}
        </>
      )}

      {selecting && (
        <div className="ms-actionbar" role="toolbar" aria-label="Ticked plays">
          <button
            disabled={!ticked.length || st.moveM.isPending}
            onClick={() =>
              st.moveIds(
                ticked.map((x) => x.id),
                "list",
              )
            }
          >
            <Ico I={ListPlus} small />
            Keep{ticked.length ? ` ${ticked.length}` : ""}
          </button>
          <button disabled={ticked.length < 2 || ticked.length > 3} onClick={() => setCompare(true)}>
            {ticked.length > 3 ? "Compare 2 or 3" : "Compare"}
          </button>
          <button
            className="cut"
            disabled={!ticked.length || st.moveM.isPending}
            onClick={() =>
              st.moveIds(
                ticked.map((x) => x.id),
                "cut",
              )
            }
          >
            <Ico I={X} small />
            Scratch{ticked.length ? ` ${ticked.length}` : ""}
          </button>
        </div>
      )}

      <CompareSheet
        open={compare && ticked.length >= 2 && ticked.length <= 3}
        onClose={() => setCompare(false)}
        plays={ticked}
        games={games}
        fmt={fmt}
        onKeep={keep}
        onScratch={scratch}
      />
      <Sheet
        open={confirm && sum.n > 0}
        onClose={() => setConfirm(false)}
        title="Save to My record"
        footer={
          <BigButton disabled={st.logM.isPending} onClick={() => st.saveList(() => setConfirm(false))}>
            {st.logM.isPending ? "Saving…" : `Save ${sum.n} ${sum.n === 1 ? "pick" : "picks"}`}
          </BigButton>
        }
      >
        <p className="ms-confirm">
          Save{" "}
          <b>
            {sum.n} {sum.n === 1 ? "pick" : "picks"}
          </b>{" "}
          to My record for <b>{fmtDay(date)}</b>? You can add your stake and Betway price there. Flow grades
          them from box scores.
        </p>
      </Sheet>
    </div>
  );
}
