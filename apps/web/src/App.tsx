import type { OddsFormat, PlaySummary } from "@flow/core";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api/client";
import { AddPlayDialog } from "./components/AddPlayDialog";
import { HelpPanel, PastBar, ScanBar } from "./components/Bars";
import { BoardHead } from "./components/BoardHead";
import { PlayDetailPanel } from "./components/detail/PlayDetailPanel";
import { Filters } from "./components/Filters";
import { GameRail } from "./components/GameRail";
import { Header, type View } from "./components/Header";
import { RecordPage } from "./components/record/RecordPage";
import { ScorecardPage } from "./components/scorecard/ScorecardPage";
import { StarredPage } from "./components/starred/StarredPage";
import { PlayList } from "./components/PlayList";
import { SearchBar } from "./components/SearchBar";
import { SearchResults, type BetTab } from "./components/SearchResults";
import { Toast, type ToastMsg } from "./components/Toast";
import { useBoard, useInvalidate, useMeta, usePlayState } from "./hooks/queries";
import {
  activeFilters,
  DEFAULT_FILTERS,
  filterPlays,
  pickGame,
  upgradeSavedFilters,
  type FilterState,
} from "./lib/filters";
import { buildIndex, EMPTY_SEARCH, runSearch, type SearchQuery } from "./lib/search";
import { load, save } from "./lib/store";

type Theme = "dark" | "light";
const systemTheme = (): Theme => (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
const mobile = () => matchMedia("(max-width:900px)").matches;

export function App() {
  const { data: meta, error: metaErr } = useMeta();
  const today = meta?.today;
  const tz = meta?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [picked, setDate] = useState<string | undefined>();
  const date = picked ?? today;
  const { data: board, error: boardErr } = useBoard(date);
  const past = !!date && !!today && date !== today;

  const [f, setF] = useState<FilterState>(() => ({
    ...DEFAULT_FILTERS,
    ...upgradeSavedFilters(load("flow-filters", {})),
    game: "all",
  }));
  const setFilters = (p: Partial<FilterState>) =>
    setF((cur) => {
      const next = { ...cur, ...p };
      save("flow-filters", { ...next, game: "all", sortV: 2 });
      return next;
    });

  const [sel, setSel] = useState<string | null>(() => decodeURIComponent(location.hash.slice(1)) || null);
  const select = useCallback((id: string | null) => {
    setSel(id);
    history.replaceState(null, "", id ? `#${encodeURIComponent(id)}` : location.pathname + location.search);
  }, []);

  const [theme, setTheme] = useState<Theme>(
    () => (document.documentElement.dataset.theme as Theme) || systemTheme(),
  );
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    save("flow-theme", next);
    try {
      localStorage.setItem("flow-theme", next);
    } catch {
      /* ignore */
    }
    setTheme(next);
  };

  const [fmtOverride, setFmt] = useState<OddsFormat | null>(null);
  const fmt: OddsFormat = fmtOverride ?? (meta?.settings.oddsFormat === "decimal" ? "decimal" : "american");
  const setOddsFormat = (x: OddsFormat) => {
    setFmt(x);
    api.saveSettings({ oddsFormat: x }).catch(() => {});
  };

  const [view, setViewState] = useState<View>(() => {
    const v = load<string>("flow-view", "board");
    return v === "record" || v === "starred" || v === "scorecard" ? v : "board";
  });
  const setView = (v: View) => {
    setViewState(v);
    save("flow-view", v);
    if (v !== "board") select(null);
    window.scrollTo({ top: 0 });
  };

  const [helpOpen, setHelpOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToastMsg] = useState<ToastMsg | null>(null);
  const tTimer = useRef<number>(undefined);
  const showToast = useCallback((text: string, undo?: () => void) => {
    setToastMsg({ text, undo });
    clearTimeout(tTimer.current);
    tTimer.current = window.setTimeout(() => setToastMsg(null), 4500);
  }, []);

  // scanning
  const qc = useQueryClient();
  const invalidate = useInvalidate();
  const [scan, setScan] = useState<{ id: string; steps: { text: string; level: string }[] } | null>(null);
  const runScan = async () => {
    if (!date) return;
    try {
      const r = await api.scan(date);
      if (r.id) setScan({ id: r.id, steps: [] });
    } catch (e) {
      showToast((e as Error).message);
    }
  };
  useEffect(() => {
    if (!scan) return;
    const t = window.setInterval(async () => {
      try {
        const s = await api.scanStatus(scan.id);
        setScan({ id: scan.id, steps: s.steps });
        if (s.status !== "running") {
          clearInterval(t);
          setScan(null);
          invalidate();
          showToast(
            s.status === "done"
              ? `Scan finished. ${s.playCount ?? 0} plays on the board.`
              : "The scan failed. Check the server log.",
          );
        } else qc.invalidateQueries({ queryKey: ["board"] });
      } catch {
        /* keep polling */
      }
    }, 1200);
    return () => clearInterval(t);
  }, [scan?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [settling, setSettling] = useState(false);
  const settle = async () => {
    if (!date) return;
    setSettling(true);
    try {
      const r = await api.settle(date);
      invalidate();
      showToast(
        r.settled || r.picks
          ? `Graded ${r.settled} plays${r.picks ? ` and ${r.picks} of your bets` : ""}.`
          : "No final games to grade yet.",
      );
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setSettling(false);
    }
  };

  const state = usePlayState();
  const dismiss = (id: string) => {
    state.mutate({ id, patch: { dismissed: true } });
    select(null);
    showToast("Dismissed. It won't show again today.", () =>
      state.mutate({ id, patch: { dismissed: false } }),
    );
  };

  const toggleStar = useCallback(
    (p: PlaySummary) => {
      const prev = p.star;
      const back = prev ? { stage: prev.stage, cutReason: prev.reason } : { saved: false };
      state.mutate({ id: p.id, patch: { saved: !p.saved } });
      if (p.saved)
        showToast(`Unstarred ${p.subject}.${p.pick ? " It's still saved in My record." : ""}`, () =>
          state.mutate({ id: p.id, patch: back }),
        );
      else if (prev?.stage === "cut")
        showToast(`Starred ${p.subject} again. It's back in review.`, () =>
          state.mutate({ id: p.id, patch: back }),
        );
      else showToast(`Starred ${p.subject}. Compare it on the Starred page.`);
    },
    [state, showToast],
  );
  const starredCount = useMemo(() => board?.plays.filter((p) => p.saved).length ?? 0, [board]);

  // S stars the play under the pointer, or the focused one
  const hover = useRef<string | null>(null);
  useEffect(() => {
    if (view !== "board") return;
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (document.querySelector("dialog[open]")) return;
      const id = (el?.closest("[data-play]") as HTMLElement | null)?.dataset.play ?? hover.current;
      const p = id ? board?.plays.find((x) => x.id === id) : undefined;
      if (!p) return;
      e.preventDefault();
      toggleStar(p);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [view, board, toggleStar]);

  // search: the plays it matched, then the usual filters, then the bet-type tab
  const [sq, setSqState] = useState<SearchQuery>(EMPTY_SEARCH);
  const [betTab, setBetTab] = useState<BetTab>("all");
  const setSq = (q: SearchQuery) => {
    setSqState(q);
    setBetTab("all");
    if (q.pick !== sq.pick || (!q.pick && q.text !== sq.text)) setFilters({ game: "all" });
  };
  const index = useMemo(() => (board ? buildIndex(board) : []), [board]);
  const sr = useMemo(() => (board ? runSearch(board, index, sq) : null), [board, index, sq]);
  const searching = !!sr?.active;
  const found = useMemo(
    () => (board && sr?.active ? filterPlays(board, { ...f, game: "all" }, past, sr.ids) : []),
    [board, sr, f, past],
  );
  const base = useMemo(
    () => (board ? filterPlays(board, f, past, searching ? sr!.ids : undefined) : []),
    [board, f, past, searching, sr],
  );
  const plays = useMemo(
    () => (searching && betTab !== "all" ? base.filter((p) => p.kind === betTab) : base),
    [base, searching, betTab],
  );
  const matches = useMemo(() => {
    if (!searching) return undefined;
    const m = new Map<string, number>();
    for (const p of found) m.set(p.gameId, (m.get(p.gameId) ?? 0) + 1);
    return m;
  }, [found, searching]);
  const teamView = searching && betTab === "all" && sr!.who.length === 1 && sr!.who[0]!.type === "team";
  const groups = teamView
    ? [
        { label: "Game lines", plays: plays.filter((p) => p.kind !== "prop") },
        { label: "Player props", plays: plays.filter((p) => p.kind === "prop") },
      ].filter((g) => g.plays.length)
    : undefined;
  const searchWho = sr?.who.length === 1 ? sr.who[0]!.name : `“${sq.text.trim()}”`;
  const games = useMemo(() => new Map((board?.games ?? []).map((g) => [g.id, g])), [board]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (sel) select(null);
      // Esc anywhere on the Board ends a search (inside the box it clears step by step)
      else if (searching && view === "board") {
        setSqState(EMPTY_SEARCH);
        setBetTab("all");
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [sel, select, searching, view]);

  const changeDate = (d: string) => {
    setDate(d);
    select(null);
    setSqState(EMPTY_SEARCH);
    setFilters({ game: "all" });
  };

  const narrowing = activeFilters(f);
  const resetNarrowing = () =>
    setFilters({
      market: DEFAULT_FILTERS.market,
      lines: DEFAULT_FILTERS.lines,
      minSig: DEFAULT_FILTERS.minSig,
      watch: DEFAULT_FILTERS.watch,
      savedOnly: DEFAULT_FILTERS.savedOnly,
      goodPrice: DEFAULT_FILTERS.goodPrice,
    });

  const err = metaErr ?? boardErr;
  const noScanYet = board && !board.scan && !board.plays.length && !past;
  const emptyHint =
    searching && !found.length ? (
      <>
        <b>No plays for {searchWho} today.</b>Flow only lists players and teams in today's games. Try a last
        name or a team, like Lakers.
      </>
    ) : searching ? (
      <>
        <b>None of the {found.length} matches fit these filters.</b>
        {narrowing.length ? <>On now: {narrowing.join(", ")}. </> : null}
        <button
          type="button"
          className="linkbtn"
          onClick={() => {
            resetNarrowing();
            setBetTab("all");
            setFilters({ game: "all" });
          }}
        >
          Show all {found.length}
        </button>
      </>
    ) : noScanYet ? (
      <>
        <b>No scan yet today.</b>Press Scan to pull today's games, prices and game logs. It takes a minute or
        two.
      </>
    ) : past && !board?.plays.length ? (
      <>
        <b>No plays saved for this day.</b>Flow only keeps days it scanned.
      </>
    ) : narrowing.length ? (
      <>
        <b>Nothing matches these filters.</b>
        On now: {narrowing.join(", ")}.{" "}
        <button type="button" className="linkbtn" onClick={resetNarrowing}>
          Reset filters
        </button>
      </>
    ) : (
      <>
        <b>No plays for this pick.</b>Try another game or sport.
      </>
    );

  return (
    <>
      <Header
        view={view}
        onView={setView}
        starred={starredCount}
        date={date ?? today ?? ""}
        today={today ?? ""}
        tz={tz}
        board={board}
        scanning={!!scan}
        oddsFormat={fmt}
        theme={theme}
        helpOpen={helpOpen}
        onDate={changeDate}
        onScan={runScan}
        onHelp={() => setHelpOpen((o) => !o)}
        onTheme={toggleTheme}
        onOddsFormat={setOddsFormat}
        onAdd={() => setAddOpen(true)}
      />
      {err && (
        <div className="errbar" role="alert">
          <div className="wrap">{err.message}</div>
        </div>
      )}
      {view === "record" && meta && <RecordPage meta={meta} fmt={fmt} toast={showToast} />}
      {view === "scorecard" && meta && <ScorecardPage meta={meta} fmt={fmt} />}
      {view === "starred" &&
        (board && meta && date ? (
          <StarredPage
            key={date}
            board={board}
            date={date}
            past={past}
            fmt={fmt}
            tz={tz}
            goal={Number(meta.settings.listGoal) || 10}
            toast={showToast}
            onBoard={() => setView("board")}
            onRecord={() => setView("record")}
          />
        ) : (
          !err && <div className="wrap empty">Loading your starred plays…</div>
        ))}
      {view === "board" && (
        <>
          {past && board && (
            <PastBar
              board={board}
              onToday={() => today && changeDate(today)}
              onSettle={settle}
              settling={settling}
            />
          )}
          {scan && <ScanBar steps={scan.steps} />}
          {helpOpen && <HelpPanel />}
          {board && (
            <BoardHead
              board={board}
              f={f}
              past={past}
              tz={tz}
              scanning={!!scan}
              onFilters={setFilters}
              search={searching ? { plays: found, who: searchWho } : undefined}
            />
          )}
          {board && board.plays.length > 0 && (
            <div className="wrap">
              <SearchBar board={board} index={index} q={sq} onChange={setSq} />
            </div>
          )}
          {board && (
            <GameRail
              board={board}
              league={f.league}
              game={f.game}
              past={past}
              tz={tz}
              onGame={(g) => setFilters(pickGame(searching && g === f.game ? "all" : g))}
              matches={matches}
            />
          )}
          <main className={`wrap main ${sel ? "open" : ""}`}>
            <section className="listcol" aria-label="Plays">
              <Filters f={f} set={setFilters} searching={searching} />
              {board && searching && sr && found.length > 0 && (
                <SearchResults board={board} sr={sr} base={base} tab={betTab} tz={tz} onTab={setBetTab} />
              )}
              {board ? (
                <PlayList
                  groups={groups}
                  head={!searching}
                  board={board}
                  plays={plays}
                  f={f}
                  sel={sel}
                  past={past}
                  fmt={fmt}
                  tz={tz}
                  onSelect={(id) => select(sel === id && !mobile() ? null : id)}
                  onStar={toggleStar}
                  onHover={(id) => (hover.current = id)}
                  emptyHint={emptyHint}
                />
              ) : (
                !err && <div className="empty">Loading the board…</div>
              )}
            </section>
            <PlayDetailPanel
              id={sel}
              game={(id) => games.get(id)}
              past={past}
              fmt={fmt}
              tz={tz}
              preferredBook={meta?.preferredBook ?? "Betway"}
              onClose={() => select(null)}
              onDismiss={dismiss}
              toast={showToast}
            />
          </main>
        </>
      )}
      <footer className="wrap">
        Flow is a research tool. It shows evidence and prices, and you make the call. It never places bets.
        Stats from NHL.com and ESPN. Prices from {meta?.preferredBook ?? "Betway"} when you enter them,
        otherwise from the backup books listed on each play.
      </footer>
      <Toast t={toast} onDone={() => setToastMsg(null)} />
      {addOpen && meta && date && (
        <AddPlayDialog
          meta={meta}
          date={date}
          onClose={() => setAddOpen(false)}
          onAdded={(id) => {
            setAddOpen(false);
            select(id);
            showToast("Added and rated with your price.");
          }}
        />
      )}
    </>
  );
}
