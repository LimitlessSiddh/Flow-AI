import {
  CUT_REASONS,
  type Board,
  type BoardBook,
  type BoardGame,
  type OddsFormat,
  type PlaySummary,
} from "@flow/core";
import {
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Columns2,
  Copy,
  Eraser,
  Link2,
  ListPlus,
  ListX,
  Minus,
  Plus,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api/client";
import {
  useClearStarred,
  useLogFinalList,
  useMoveStarred,
  usePlayState,
  useRestoreStarred,
} from "../../hooks/queries";
import { fmtDay, fmtOdds, fmtTime, fmtValue, hit, marketShort, pct0 } from "../../lib/format";
import { load, save } from "../../lib/store";
import { FormTape } from "../FormTape";
import { TeamLogo, TeamPair } from "../TeamLogo";
import { PageHead } from "../PageHead";
import { PlayDialog } from "../detail/PlayDialog";

type Toast = (text: string, undo?: () => void) => void;
type SortKey = "who" | "odds" | "chance" | "value" | "signal" | "tape";

/** Bigger is better in every numeric column, so "best" is always the max. Odds compare by payout. */
export const payout = (p: PlaySummary) =>
  p.price ? (p.price.odds > 0 ? p.price.odds : -10000 / p.price.odds) : null;
export const hits10 = (p: PlaySummary) => p.log.filter((g) => g.value != null && hit(p, g.value)).length;
export const SORT: Record<Exclude<SortKey, "who">, (p: PlaySummary) => number | null> = {
  odds: payout,
  chance: (p) => p.estimate,
  value: (p) => p.value,
  signal: (p) => p.signal,
  tape: hits10,
};
export const BEST: (keyof typeof SORT)[] = ["odds", "chance", "value", "signal"];

export const byStaged = (a: PlaySummary, b: PlaySummary) =>
  (a.star?.at ?? "").localeCompare(b.star?.at ?? "");

export function PlayLogo({ p, game, size }: { p: PlaySummary; game: BoardGame | undefined; size: number }) {
  const team = game && p.team ? (p.team === game.home.code ? game.home : game.away) : undefined;
  if (team) return <TeamLogo team={team} size={size} />;
  return (
    <span className="pair fixed" style={{ width: size }}>
      <TeamPair away={game?.away} home={game?.home} size={Math.round(size * 0.62)} />
    </span>
  );
}

export function gameLine(p: PlaySummary, g: BoardGame | undefined, tz: string) {
  if (!g) return p.league;
  const t = fmtTime(g.startTime, tz);
  if (!p.team) return t;
  return `${p.team === g.home.code ? `vs ${g.away.code}` : `at ${g.home.code}`} · ${t}`;
}

/** A click anywhere on a play opens its details, except on the controls inside it. */
const opens = (open: () => void) => (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest("button, input, .pick, .why, .chip.same")) open();
};

/** The play's name, as the button that opens its details (the whole row works too). */
function NameButton({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button className="n open" aria-haspopup="dialog" onClick={onOpen}>
      {name}
    </button>
  );
}

export const who = (p: PlaySummary, g: BoardGame | undefined) =>
  p.kind === "total" && g ? `${g.away.code} @ ${g.home.code}` : p.subject;

/** Hit or miss once Flow has graded the play from the box score. Nothing before that. */
export function Outcome({ p }: { p: PlaySummary }) {
  const r = p.result;
  if (!r || (r.won == null && !r.push)) return null;
  const [cls, text] = r.push ? ["push", "Push"] : r.won ? ["hit", "Hit"] : ["miss", "Miss"];
  return <span className={`outcome ${cls}`}>{text}</span>;
}

/** Starred plays for a day, split by stage, and every move between stages with one Undo each. Shared with the phone. */
export function useStarred({
  board,
  date,
  toast,
  onMove,
}: {
  board: Board;
  date: string;
  toast: Toast;
  /** after a move: the ids that left review, or "all" after a bulk change (clears ticks and confirmations) */
  onMove?: (ids: string[] | "all") => void;
}) {
  const games = useMemo(() => new Map(board.games.map((g) => [g.id, g])), [board.games]);
  const onPage = board.plays.filter((p) => p.star);
  const starred = onPage.filter((p) => p.saved);
  const review = onPage.filter((p) => p.star!.stage === "review");
  const list = onPage.filter((p) => p.star!.stage === "list").sort(byStaged);
  const cut = onPage.filter((p) => p.star!.stage === "cut").sort((a, b) => byStaged(b, a));

  const state = usePlayState();
  const logM = useLogFinalList();
  const clearM = useClearStarred();
  const restoreM = useRestoreStarred();
  const moveM = useMoveStarred();
  /** "Clear all" asks once: the first press arms it for a few seconds. */
  const [arming, setArming] = useState(false);
  useEffect(() => {
    if (!arming) return;
    const t = window.setTimeout(() => setArming(false), 4000);
    return () => clearTimeout(t);
  }, [arming]);

  const move = (p: PlaySummary, stage: "review" | "list" | "cut", text: string) => {
    const prev = p.star!;
    state.mutate({ id: p.id, patch: { stage } });
    onMove?.([p.id]);
    // taking a saved play off the final list doesn't remove the pick; say so
    const still =
      prev.stage === "list" && stage !== "list" && p.pick ? " It's still saved in My record." : "";
    toast(text + still, () =>
      restoreM.mutate([{ id: p.id, stage: prev.stage, reason: prev.reason, at: prev.at }]),
    );
  };
  const bulk = (scope: "rest" | "all") => {
    setArming(false);
    onMove?.("all");
    clearM.mutate(
      { date, scope },
      {
        onSuccess: ({ prev }) => {
          if (!prev.length) return;
          const n = `${prev.length} ${prev.length === 1 ? "play" : "plays"}`;
          const saved =
            scope === "all" && list.some((p) => p.pick) ? " Picks you saved stay in My record." : "";
          toast(scope === "rest" ? `Scratched ${n}.` : `Cleared ${n} from Starred.${saved}`, () =>
            restoreM.mutate(prev),
          );
        },
        onError: (e) => toast((e as Error).message),
      },
    );
  };
  /** Keep or scratch several plays at once, in the order given, with one Undo. */
  const moveIds = (ids: string[], stage: "list" | "cut") => {
    const n = `${ids.length} ${ids.length === 1 ? "play" : "plays"}`;
    onMove?.("all");
    moveM.mutate(
      { ids, stage },
      {
        onSuccess: ({ prev }) =>
          toast(stage === "list" ? `Kept ${n}. They're on your final list.` : `Scratched ${n}.`, () =>
            restoreM.mutate(prev),
          ),
        onError: (e) => toast((e as Error).message),
      },
    );
  };
  /** Save the final list to My record. */
  const saveList = (onDone?: () => void) =>
    logM.mutate(date, {
      onSuccess: (r) => {
        onMove?.("all");
        onDone?.();
        const n = (k: number) => `${k} ${k === 1 ? "pick" : "picks"}`;
        toast(
          r.logged
            ? `Saved ${n(r.logged)} to My record.${r.already ? ` ${r.already} already there.` : ""}`
            : `All ${n(r.already)} are already in My record.`,
        );
      },
      onError: (e) => toast((e as Error).message),
    });
  const setReason = (p: PlaySummary, r: string) =>
    state.mutate({ id: p.id, patch: { cutReason: p.star?.reason === r ? null : r } });
  return {
    games,
    onPage,
    starred,
    review,
    list,
    cut,
    state,
    logM,
    clearM,
    moveM,
    arming,
    setArming,
    move,
    bulk,
    moveIds,
    saveList,
    setReason,
  };
}

export function StarredPage({
  board,
  date,
  today,
  fmt,
  tz,
  goal: savedGoal,
  preferredBook,
  book,
  onToastHost,
  toast,
  onBoard,
  onRecord,
}: {
  board: Board;
  date: string;
  today: string;
  fmt: OddsFormat;
  tz: string;
  goal: number;
  preferredBook: string;
  book?: BoardBook;
  /** where toasts render while the details are open */
  onToastHost: (el: HTMLElement | null) => void;
  toast: Toast;
  onBoard: () => void;
  onRecord: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const closeDetails = useCallback(() => setOpenId(null), []);
  const [h2h, setH2h] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const st = useStarred({
    board,
    date,
    toast,
    onMove: (ids) => {
      setConfirming(false);
      if (ids === "all") {
        setPicked([]);
        setH2h(false);
      } else setPicked((x) => x.filter((id) => !ids.includes(id)));
    },
  });
  const {
    games,
    onPage,
    starred,
    review,
    list,
    cut,
    state,
    logM,
    clearM,
    moveM,
    arming,
    setArming,
    move,
    bulk,
  } = st;
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>(() => {
    const s = load("flow-starred-sort", { k: "signal" as SortKey, dir: -1 as const });
    // the Bet type column (sort key "kind") is gone; fall back to Signal
    return s.k === "who" || s.k in SORT ? s : { k: "signal", dir: -1 };
  });
  const [anchor, setAnchor] = useState<string | null>(null);
  const [cutsOpen, setCutsOpen] = useState(() => load("flow-starred-cuts", true));
  const [goal, setGoalState] = useState(savedGoal);

  const setGoal = (g: number) => {
    const n = Math.max(1, Math.min(30, g));
    setGoalState(n);
    api.saveSettings({ listGoal: n }).catch(() => {});
  };
  const sortBy = (k: SortKey) => {
    const next =
      sort.k === k ? { k, dir: (sort.dir * -1) as 1 | -1 } : { k, dir: (k === "who" ? 1 : -1) as 1 | -1 };
    setSort(next);
    save("flow-starred-sort", next);
  };
  const keep = (p: PlaySummary) => move(p, "list", `${p.subject} is on your final list.`);
  const scratch = (p: PlaySummary) => move(p, "cut", `Scratched ${p.subject}.`);
  const toReview = (p: PlaySummary) => move(p, "review", `${p.subject} is back in review.`);

  const rows = [...review].sort((a, b) => {
    if (sort.k === "who") return a.subject.localeCompare(b.subject) * sort.dir;
    const f = SORT[sort.k];
    return ((f(a) ?? -Infinity) - (f(b) ?? -Infinity)) * sort.dir || (b.signal ?? 0) - (a.signal ?? 0);
  });
  const opened = onPage.find((p) => p.id === openId);
  const best: Partial<Record<keyof typeof SORT, number>> = {};
  if (review.length > 1)
    for (const k of BEST) {
      const vals = review.map(SORT[k]).filter((v): v is number => v != null);
      if (vals.length) best[k] = Math.max(...vals);
    }
  const isBest = (k: keyof typeof SORT, p: PlaySummary) => best[k] != null && SORT[k](p) === best[k];
  const mateNo = (p: PlaySummary) => list.findIndex((x) => x.gameId === p.gameId) + 1;

  // ticks only count plays still in review, in the order they show on screen
  const ticked = rows.filter((p) => picked.includes(p.id));
  const canCompare = ticked.length >= 2 && ticked.length <= 3;
  const allTicked = rows.length > 0 && ticked.length === rows.length;
  /** Tick or untick a play. Shift-click ticks (or unticks) every row between it and the last one you clicked. */
  const togglePick = (id: string, range: boolean) => {
    const on = !picked.includes(id);
    const a = rows.findIndex((p) => p.id === anchor);
    const b = rows.findIndex((p) => p.id === id);
    const span =
      range && a >= 0 && b >= 0 ? rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((p) => p.id) : [id];
    const next = on ? [...new Set([...picked, ...span])] : picked.filter((x) => !span.includes(x));
    setPicked(next);
    setAnchor(id);
    if (rows.filter((p) => next.includes(p.id)).length < 2) setH2h(false);
  };
  const tickAll = () => {
    setPicked(allTicked ? [] : rows.map((p) => p.id));
    setH2h(false);
  };
  /** Keep or scratch every ticked play, in on-screen order, with one Undo. */
  const moveTicked = (stage: "list" | "cut") =>
    st.moveIds(
      ticked.map((p) => p.id),
      stage,
    );

  const head = (k: SortKey, label: string, left = false) => {
    const on = sort.k === k;
    return (
      <th
        className={left ? "l" : undefined}
        aria-sort={on ? (sort.dir < 0 ? "descending" : "ascending") : undefined}
      >
        <button onClick={() => sortBy(k)}>
          {label}
          {on && (
            <ChevronDown
              className="ico sort"
              style={{ transform: sort.dir < 0 ? undefined : "rotate(180deg)" }}
            />
          )}
        </button>
      </th>
    );
  };
  /** Hover card for the "#n" chip: which final-list play shares the game. Fixed, so the table can't clip it. */
  const [peek, setPeek] = useState<{ x: number; y: number; mate: number } | null>(null);
  const showPeek = (el: HTMLElement, mate: number) => {
    const r = el.getBoundingClientRect();
    setPeek({ x: r.left + r.width / 2, y: r.top, mate });
  };
  const mark = (on: boolean, text: React.ReactNode) => (on ? <span className="best">{text}</span> : text);

  return (
    <div className="wrap starred">
      <PageHead
        title="Starred"
        label="Starred plays"
        sub={`${date !== today ? `${fmtDay(date)}. ` : ""}Line up the plays you liked, scratch the risky ones, keep your final list.`}
        tiles={[
          { label: "Starred", value: starred.length },
          { label: "To review", value: review.length },
          { label: "Scratched", value: cut.length },
          { label: "Final list", value: list.length, tone: "accent" },
        ]}
      />

      <div className="st-grid">
        <section className="st-main" aria-label="Compare starred plays">
          {h2h && canCompare && (
            <SideBySide
              plays={ticked}
              games={games}
              fmt={fmt}
              tz={tz}
              list={list}
              onClose={() => {
                setH2h(false);
                setPicked([]);
              }}
              onKeep={keep}
              onScratch={scratch}
            />
          )}
          <div className="st-bar">
            <h2>To review</h2>
            {ticked.length ? (
              <>
                <span className="ticked">
                  <b>{ticked.length}</b> ticked
                  <button className="lnk" onClick={() => setPicked([])}>
                    Untick
                  </button>
                </span>
                <span className="sp" />
                <button className="btn keep" disabled={moveM.isPending} onClick={() => moveTicked("list")}>
                  <ListPlus className="ico" />
                  Keep {ticked.length}
                </button>
                <button className="btn cut" disabled={moveM.isPending} onClick={() => moveTicked("cut")}>
                  <X className="ico" />
                  Scratch {ticked.length}
                </button>
                <button className="btn" disabled={!canCompare} onClick={() => setH2h(true)}>
                  <Columns2 className="ico" />
                  {canCompare
                    ? "Compare side by side"
                    : ticked.length > 3
                      ? "Compare 2 or 3"
                      : "Tick 1 more to compare"}
                </button>
              </>
            ) : (
              <>
                <span className="muted">
                  {review.length > 0 &&
                    `${review.length} ${review.length === 1 ? "play" : "plays"} · underline = best in column`}
                </span>
                <span className="sp" />
                {review.length > 0 && (
                  <button className="btn cut" disabled={clearM.isPending} onClick={() => bulk("rest")}>
                    <ListX className="ico" />
                    Scratch the rest
                  </button>
                )}
                {onPage.length > 0 && (
                  <button
                    className={`btn cut ${arming ? "armed" : ""}`}
                    disabled={clearM.isPending}
                    onClick={() => (arming ? bulk("all") : setArming(true))}
                  >
                    <Eraser className="ico" />
                    {arming ? `Clear all ${onPage.length}?` : "Clear all"}
                  </button>
                )}
              </>
            )}
          </div>
          <div className="tbl-wrap">
            <table className="cmp">
              <colgroup>
                <col style={{ width: 32 }} />
                <col />
                <col style={{ width: 72 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 72 }} />
                <col style={{ width: 64 }} />
                <col style={{ width: 88 }} />
                <col style={{ width: 192 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="l pick">
                    {rows.length > 0 && (
                      <input
                        type="checkbox"
                        aria-label={allTicked ? "Untick all" : "Tick all"}
                        checked={allTicked}
                        ref={(el) => {
                          if (el) el.indeterminate = ticked.length > 0 && !allTicked;
                        }}
                        onChange={tickAll}
                      />
                    )}
                  </th>
                  {head("who", "Play", true)}
                  {head("odds", "Odds")}
                  {head("chance", "Flow chance")}
                  {head("value", "Value")}
                  {head("signal", "Signal")}
                  {head("tape", "Last 10")}
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((p) => {
                    const g = games.get(p.gameId);
                    const on = picked.includes(p.id);
                    const mate = mateNo(p);
                    return (
                      <tr
                        key={p.id}
                        className={on ? "picked" : undefined}
                        onClick={opens(() => setOpenId(p.id))}
                      >
                        <td
                          className="l pick"
                          // the whole cell ticks, not just the 15px box
                          onClick={(e) => e.target === e.currentTarget && togglePick(p.id, e.shiftKey)}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Tick ${p.subject}`}
                            checked={on}
                            onClick={(e) => togglePick(p.id, e.shiftKey)}
                            readOnly
                          />
                        </td>
                        <td className="l">
                          <span className="who">
                            <PlayLogo p={p} game={g} size={32} />
                            <span className="wt">
                              <span className="nrow">
                                <NameButton name={who(p, g)} onOpen={() => setOpenId(p.id)} />
                                {p.watch.length > 0 && <span className="chip watch">Watch</span>}
                                {mate > 0 && (
                                  <span
                                    className="chip same"
                                    tabIndex={0}
                                    aria-label={`Same game as number ${mate} on your final list`}
                                    onMouseEnter={(e) => showPeek(e.currentTarget, mate)}
                                    onFocus={(e) => showPeek(e.currentTarget, mate)}
                                    onMouseLeave={() => setPeek(null)}
                                    onBlur={() => setPeek(null)}
                                  >
                                    <Link2 className="ico" />#{mate}
                                  </span>
                                )}
                              </span>
                              <span className="m">{marketShort(p)}</span>
                              <span className="g">{gameLine(p, g, tz)}</span>
                            </span>
                          </span>
                        </td>
                        <td className="num">
                          {p.price ? (
                            mark(isBest("odds", p), fmtOdds(p.price.odds, fmt))
                          ) : (
                            <span className="est">est.</span>
                          )}
                          <span className="sub">
                            {p.price ? `book ${pct0(p.price.implied)}` : "no price"}
                          </span>
                        </td>
                        <td className="num">{mark(isBest("chance", p), pct0(p.estimate))}</td>
                        <td className={`num ${p.value == null ? "" : p.value >= 0 ? "pos" : "neg"}`}>
                          {mark(isBest("value", p), fmtValue(p.value))}
                        </td>
                        <td>
                          <span className={`sig ${p.tier?.toLowerCase() ?? "mild"}`}>
                            {mark(isBest("signal", p), p.signal ?? "—")}
                          </span>
                        </td>
                        <td className="tape-cell">
                          <FormTape p={p} />
                        </td>
                        <td className="acts-cell">
                          <span className="acts">
                            <button className="btn keep" onClick={() => keep(p)}>
                              <ListPlus className="ico" />
                              Keep
                            </button>
                            <button className="btn cut" onClick={() => scratch(p)}>
                              <X className="ico" />
                              Scratch
                            </button>
                          </span>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={8} className="st-empty">
                      {onPage.length ? (
                        <>
                          <b>All reviewed.</b>Every starred play is on your final list or scratched.
                        </>
                      ) : (
                        <>
                          <b>Nothing starred yet.</b>Tap the star on any play on the{" "}
                          <button className="lnk" onClick={onBoard}>
                            Board
                          </button>
                          , or hover over it and press S.
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {peek && list[peek.mate - 1] && (
            <div className="cal-peek st-peek" style={{ left: peek.x, top: peek.y }} aria-hidden="true">
              <div className="cal-peek-day">Same game as #{peek.mate} on your list</div>
              <div className="st-peek-play">
                {who(list[peek.mate - 1]!, games.get(list[peek.mate - 1]!.gameId))} ·{" "}
                {marketShort(list[peek.mate - 1]!)}
              </div>
              <div className="st-peek-note">If that game goes sideways, both can lose together.</div>
            </div>
          )}

          <section className="cuts" aria-label="Scratched plays">
            <button
              className="cuts-head"
              aria-expanded={cutsOpen}
              onClick={() => {
                setCutsOpen(!cutsOpen);
                save("flow-starred-cuts", !cutsOpen);
              }}
            >
              {cutsOpen ? <ChevronDown className="ico" /> : <ChevronRight className="ico" />}
              Scratched <span className="muted">({cut.length})</span>
              <span className="muted end">{cutVerdict(cut)}</span>
            </button>
            {cutsOpen &&
              (cut.length ? (
                cut.map((p) => {
                  const g = games.get(p.gameId);
                  return (
                    <div className="cutrow" key={p.id} onClick={opens(() => setOpenId(p.id))}>
                      <span className="who">
                        <PlayLogo p={p} game={g} size={32} />
                        <span className="wt">
                          <span className="nrow">
                            <NameButton name={who(p, g)} onOpen={() => setOpenId(p.id)} />
                            <Outcome p={p} />
                          </span>
                          <span className="m">
                            {marketShort(p)} · {p.price ? fmtOdds(p.price.odds, fmt) : "est."} ·{" "}
                            {pct0(p.estimate)}
                          </span>
                        </span>
                      </span>
                      <span className="why" role="group" aria-label={`Why you scratched ${p.subject}`}>
                        {CUT_REASONS.map((r) => (
                          <button
                            key={r}
                            aria-pressed={p.star?.reason === r}
                            onClick={() =>
                              state.mutate({
                                id: p.id,
                                patch: { cutReason: p.star?.reason === r ? null : r },
                              })
                            }
                          >
                            {r}
                          </button>
                        ))}
                      </span>
                      <button className="btn" onClick={() => toReview(p)}>
                        <RotateCcw className="ico" />
                        Restore
                      </button>
                    </div>
                  );
                })
              ) : (
                <p className="cuts-empty">
                  Scratched plays land here. Tag why you cut them if you want, and Flow shows how those calls
                  turned out.
                </p>
              ))}
          </section>
        </section>

        <FinalList
          list={list}
          games={games}
          fmt={fmt}
          goal={goal}
          setGoal={setGoal}
          date={date}
          confirming={confirming}
          setConfirming={setConfirming}
          saving={logM.isPending}
          onOpen={setOpenId}
          onUnkeep={(p) => move(p, "review", `${p.subject} moved back to review.`)}
          onSave={st.saveList}
          onRecord={onRecord}
          toast={toast}
        />
      </div>
      {opened && (
        <PlayDialog
          play={opened}
          ids={{ review: rows, list, cut }[opened.star!.stage].map((p) => p.id)}
          game={games.get(opened.gameId)}
          past={date < today}
          fmt={fmt}
          tz={tz}
          preferredBook={preferredBook}
          book={book}
          onOpen={setOpenId}
          onClose={closeDetails}
          actions={(moveOn) => {
            const act = (fn: (p: PlaySummary) => void) => () => {
              fn(opened);
              moveOn();
            };
            const stage = opened.star!.stage;
            return (
              <>
                {stage === "review" ? (
                  <button className="btn keep" onClick={act(keep)}>
                    <ListPlus className="ico" />
                    Keep
                  </button>
                ) : (
                  <button className="btn" onClick={act(toReview)}>
                    <RotateCcw className="ico" />
                    Back to review
                  </button>
                )}
                {stage !== "cut" && (
                  <button className="btn cut" onClick={act(scratch)}>
                    <X className="ico" />
                    Scratch
                  </button>
                )}
              </>
            );
          }}
          onToastHost={onToastHost}
          toast={toast}
        />
      )}
    </div>
  );
}

/** The Scratched header: a promise before games finish, a tally after. */
export function cutVerdict(cut: PlaySummary[]) {
  const graded = cut.filter((p) => p.result && !p.result.push && p.result.won != null);
  if (!graded.length) return "Flow grades these too, so you'll see if your cuts were right.";
  const missed = graded.filter((p) => !p.result!.won).length;
  return `Graded so far: ${missed} of your cuts missed, ${graded.length - missed} hit.`;
}

function SideBySide({
  plays,
  games,
  fmt,
  tz,
  list,
  onClose,
  onKeep,
  onScratch,
}: {
  plays: PlaySummary[];
  games: Map<string, BoardGame>;
  fmt: OddsFormat;
  tz: string;
  list: PlaySummary[];
  onClose: () => void;
  onKeep: (p: PlaySummary) => void;
  onScratch: (p: PlaySummary) => void;
}) {
  const lead = (f: (p: PlaySummary) => number | null) => {
    const vals = plays.map(f).filter((v): v is number => v != null);
    const m = vals.length ? Math.max(...vals) : null;
    return (p: PlaySummary) => m != null && f(p) === m;
  };
  const rows: [string, (p: PlaySummary) => React.ReactNode, (p: PlaySummary) => boolean][] = [
    [
      "",
      (p) => {
        const g = games.get(p.gameId);
        return (
          <span className="who">
            <PlayLogo p={p} game={g} size={32} />
            <span className="wt">
              <span className="n">{who(p, g)}</span>
              <span className="m">{marketShort(p)}</span>
              <span className="g">{gameLine(p, g, tz)}</span>
            </span>
          </span>
        );
      },
      () => false,
    ],
    [
      "Flow Signal",
      (p) => (
        <>
          <span className="big">{p.signal ?? "—"}</span>
          <span className="meter">
            <i style={{ width: `${p.signal ?? 0}%` }} />
          </span>
        </>
      ),
      lead((p) => p.signal),
    ],
    [
      "Flow chance",
      (p) => (
        <>
          <span className="big">{pct0(p.estimate)}</span>
          <span className="meter">
            <i style={{ width: `${(p.estimate ?? 0) * 100}%` }} />
          </span>
        </>
      ),
      lead((p) => p.estimate),
    ],
    [
      "Odds",
      (p) =>
        p.price ? (
          <>
            <b>{fmtOdds(p.price.odds, fmt)}</b>{" "}
            <span className="muted">book says {pct0(p.price.implied)}</span>
          </>
        ) : (
          <span className="muted">Estimated line, no price yet</span>
        ),
      lead(payout),
    ],
    [
      "Value",
      (p) => <b className={p.value == null ? "" : p.value >= 0 ? "pos" : "neg"}>{fmtValue(p.value)}</b>,
      lead((p) => p.value),
    ],
    [
      "Last 10",
      (p) => (
        <span className="tape-line">
          <FormTape p={p} />
          <small className="muted">{hits10(p)} of 10</small>
        </span>
      ),
      lead(hits10),
    ],
    [
      "Heads up",
      (p) => {
        const mate = list.findIndex((x) => x.gameId === p.gameId) + 1;
        const tags = [
          p.watch.length > 0 && (
            <span key="w" className="chip watch">
              Watch
            </span>
          ),
          mate > 0 && (
            <span key="m" className="chip same">
              <Link2 className="ico" />
              Same game as #{mate}
            </span>
          ),
          p.lineSource === "estimated" && (
            <span key="e" className="chip">
              Estimated line
            </span>
          ),
        ].filter(Boolean);
        return tags.length ? <span className="tags">{tags}</span> : <span className="muted">Nothing</span>;
      },
      () => false,
    ],
    [
      "",
      (p) => (
        <span className="acts start">
          <button className="btn keep" onClick={() => onKeep(p)}>
            <ListPlus className="ico" />
            Keep
          </button>
          <button className="btn cut" onClick={() => onScratch(p)}>
            <X className="ico" />
            Scratch
          </button>
        </span>
      ),
      () => false,
    ],
  ];
  return (
    <div className="h2h">
      <div className="h2h-top">
        <h3>Side by side</h3>
        <span className="muted">Cyan marks who leads each row</span>
        <span className="sp" />
        <button className="x" onClick={onClose} aria-label="Close comparison">
          <X className="ico" />
        </button>
      </div>
      <div className="h2h-grid" style={{ ["--n" as string]: plays.length }}>
        {rows.map(([label, cell, win], i) => (
          <div className="h2h-row" key={i}>
            <div className="lab">{label}</div>
            {plays.map((p) => (
              <div key={p.id} className={`col ${win(p) ? "win" : ""}`}>
                {cell(p)}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Everything the final list shows besides the plays: progress to the goal, averages, the mix and the warnings. */
export function finalListSummary(list: PlaySummary[], games: Map<string, BoardGame>, goal: number) {
  const n = list.length;
  const segs = Math.max(goal, n);
  const rated = list.filter((p) => p.estimate != null);
  const expected = rated.reduce((s, p) => s + p.estimate!, 0);
  const avgChance = rated.length ? expected / rated.length : null;
  const signals = list.filter((p) => p.signal != null);
  const avgSignal = signals.length
    ? Math.round(signals.reduce((s, p) => s + p.signal!, 0) / signals.length)
    : null;
  const likely = rated.filter((p) => p.estimate! >= 0.6).length;
  const coin = rated.filter((p) => p.estimate! >= 0.5 && p.estimate! < 0.6).length;
  const long = rated.length - likely - coin;
  const logged = list.filter((p) => p.pick).length;

  const warns: string[] = [];
  const byGame = new Map<string, number>();
  list.forEach((p) => byGame.set(p.gameId, (byGame.get(p.gameId) ?? 0) + 1));
  byGame.forEach((k, id) => {
    if (k < 2) return;
    const g = games.get(id);
    warns.push(
      `${k} plays from ${g ? `${g.away.code} @ ${g.home.code}` : "one game"}. If that game goes sideways, they can lose together.`,
    );
  });
  const watch = list.filter((p) => p.watch.length).length;
  if (watch) warns.push(`${watch} Watch ${watch === 1 ? "play has" : "plays have"} thin evidence.`);
  const est = list.filter((p) => !p.price).length;
  if (est)
    warns.push(
      `${est} ${est === 1 ? "play has" : "plays have"} no price yet. Add your Betway price to see the value.`,
    );

  const note =
    n === 0
      ? "Press Keep on a play to add it here."
      : n < goal
        ? `${goal - n} more to hit your goal.`
        : n === goal
          ? `Locked at ${goal}. Nice and tight.`
          : `${n - goal} over your goal. Scratch the weakest to trim it.`;

  return { n, segs, rated, expected, avgChance, avgSignal, likely, coin, long, logged, warns, note };
}

/** The final list as plain text for the clipboard. */
export function finalListText(
  list: PlaySummary[],
  games: Map<string, BoardGame>,
  fmt: OddsFormat,
  date: string,
) {
  const txt = list
    .map((p, i) => {
      const g = games.get(p.gameId);
      return `${i + 1}. ${who(p, g)} · ${marketShort(p)} · ${p.price ? fmtOdds(p.price.odds, fmt) : "no price"}`;
    })
    .join("\n");
  return `Flow final list, ${fmtDay(date)}\n${txt}`;
}

function FinalList({
  list,
  games,
  fmt,
  goal,
  setGoal,
  date,
  confirming,
  setConfirming,
  saving,
  onOpen,
  onUnkeep,
  onSave,
  onRecord,
  toast,
}: {
  list: PlaySummary[];
  games: Map<string, BoardGame>;
  fmt: OddsFormat;
  goal: number;
  setGoal: (n: number) => void;
  date: string;
  confirming: boolean;
  setConfirming: (b: boolean) => void;
  saving: boolean;
  onOpen: (id: string) => void;
  onUnkeep: (p: PlaySummary) => void;
  onSave: () => void;
  onRecord: () => void;
  toast: Toast;
}) {
  const { n, segs, rated, expected, avgChance, avgSignal, likely, coin, long, logged, warns, note } =
    finalListSummary(list, games, goal);
  const copy = () =>
    navigator.clipboard.writeText(finalListText(list, games, fmt, date)).then(
      () => toast("Final list copied."),
      () => toast("Couldn't copy. Your browser blocked the clipboard."),
    );

  return (
    <aside className="dock" aria-label="Final list">
      <div className="dock-head">
        <h2>Final list</h2>
        <span className="goal">
          Goal
          <button onClick={() => setGoal(goal - 1)} aria-label="Lower goal" disabled={goal <= 1}>
            <Minus className="ico" />
          </button>
          <b>{goal}</b>
          <button onClick={() => setGoal(goal + 1)} aria-label="Raise goal" disabled={goal >= 30}>
            <Plus className="ico" />
          </button>
        </span>
      </div>
      <div className="count">
        <b>{n}</b>
        <span>
          of {goal} {goal === 1 ? "play" : "plays"}
        </span>
      </div>
      <div className="segs" style={{ ["--goal" as string]: segs }} aria-hidden="true">
        {Array.from({ length: segs }, (_, i) => (
          <i key={i} className={i < n ? (i >= goal ? "over" : "on") : undefined} />
        ))}
      </div>
      <p className={`segnote ${n === goal ? "done" : ""}`}>{note}</p>

      <ol className="fl">
        {n ? (
          list.map((p) => {
            const g = games.get(p.gameId);
            return (
              <li key={p.id} onClick={opens(() => onOpen(p.id))}>
                <PlayLogo p={p} game={g} size={24} />
                <span className="wt">
                  <span className="nrow">
                    <NameButton name={who(p, g)} onOpen={() => onOpen(p.id)} />
                    <Outcome p={p} />
                  </span>
                  <span className="m">{marketShort(p)}</span>
                </span>
                <span className="r">
                  <b>{p.price ? fmtOdds(p.price.odds, fmt) : "est."}</b>
                  <span>{p.pick ? "Logged" : pct0(p.estimate)}</span>
                </span>
                <button
                  className="x"
                  onClick={() => onUnkeep(p)}
                  aria-label={`Move ${p.subject} back to review`}
                >
                  <X className="ico" />
                </button>
              </li>
            );
          })
        ) : (
          <li className="none">Your final list is empty.</li>
        )}
      </ol>

      <dl className="stats">
        <div>
          <dd>{avgSignal ?? "—"}</dd>
          <dt>Average signal</dt>
        </div>
        <div>
          <dd>{pct0(avgChance)}</dd>
          <dt>Average Flow chance</dt>
        </div>
        <div>
          <dd>{rated.length ? expected.toFixed(1) : "—"}</dd>
          <dt>Hits Flow expects of {n}</dt>
        </div>
      </dl>
      {rated.length > 0 && (
        <div className="mix">
          <div className="mix-bar" aria-hidden="true">
            {likely > 0 && <i className="a" style={{ flexGrow: likely }} />}
            {coin > 0 && <i className="b" style={{ flexGrow: coin }} />}
            {long > 0 && <i className="c" style={{ flexGrow: long }} />}
          </div>
          <div className="mix-key">
            <span>
              <i className="a" />
              {likely} likely (60%+)
            </span>
            <span>
              <i className="b" />
              {coin} coin flip
            </span>
            <span>
              <i className="c" />
              {long} long shot (under 50%)
            </span>
          </div>
        </div>
      )}
      {warns.length > 0 && (
        <div className="warns">
          {warns.map((w) => (
            <p key={w}>
              <TriangleAlert className="ico" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}
      <div className="dock-acts">
        <button className="tb primary" disabled={!n || saving} onClick={() => setConfirming(true)}>
          <ClipboardCheck className="ico" />
          {n && logged === n ? "Saved to My record" : "Save to My record"}
        </button>
        <button className="tb ghost" disabled={!n} onClick={copy}>
          <Copy className="ico" />
          Copy
        </button>
      </div>
      {confirming && n > 0 && (
        <div className="confirm">
          <span>
            Save{" "}
            <b>
              {n} {n === 1 ? "pick" : "picks"}
            </b>{" "}
            to My record for <b>{fmtDay(date)}</b>? You can add your stake and Betway price there.
          </span>
          <span className="row2">
            <button className="tb primary" disabled={saving} onClick={onSave}>
              {saving ? "Saving" : `Save ${n} ${n === 1 ? "pick" : "picks"}`}
            </button>
            <button className="tb ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </span>
        </div>
      )}
      {logged > 0 && !confirming && (
        <p className="fine">
          {logged} of {n} already in{" "}
          <button className="lnk" onClick={onRecord}>
            My record
          </button>
          .
        </p>
      )}
      <p className="fine">
        Flow never places bets. Saving logs these as your picks so My record can grade them from box scores.
      </p>
    </aside>
  );
}
