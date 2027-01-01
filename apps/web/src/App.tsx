import type { PlaySummary } from "@flow/core";
import { Star, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddPlayDialog } from "./components/AddPlayDialog";
import { HelpPanel, DayBar, ScanBar } from "./components/Bars";
import { BoardHead } from "./components/BoardHead";
import { PlayDialog } from "./components/detail/PlayDialog";
import { BookPicker } from "./components/BookPicker";
import { Filters } from "./components/Filters";
import { GameRail } from "./components/GameRail";
import { Header, type View } from "./components/Header";
import { RecordPage } from "./components/record/RecordPage";
import { ResearchTab } from "./components/research/ResearchTab";
import { ScorecardPage } from "./components/scorecard/ScorecardPage";
import { StarredPage } from "./components/starred/StarredPage";
import { PlayList } from "./components/PlayList";
import { SearchBar } from "./components/SearchBar";
import { SearchResults, type BetTab } from "./components/SearchResults";
import { Toast, type ToastMsg } from "./components/Toast";
import { useOddsFormat, useTheme } from "./hooks/prefs";
import { useBook } from "./hooks/book";
import { useBoard, useMeta, usePlay, usePlayState } from "./hooks/queries";
import { useScan } from "./hooks/scan";
import { PhoneApp } from "./mobile/PhoneApp";
import { usePhone } from "./mobile/usePhone";
import {
  activeFilters,
  changeFilters,
  DEFAULT_FILTERS,
  filterPlays,
  NO_NARROWING,
  pickOptions,
  pickGame,
  savedFiltersFor,
  filtersToSave,
  localDay,
  shownByGame,
  type FilterState,
} from "./lib/filters";
import { buildIndex, EMPTY_SEARCH, runSearch, type SearchQuery } from "./lib/search";
import { load, save } from "./lib/store";

/** iPhones get the phone app; everything wider keeps the desktop board. */
export function App() {
  return usePhone() ? <PhoneApp /> : <DesktopApp />;
}

function DesktopApp() {
  const { data: meta, error: metaErr } = useMeta();
  const today = meta?.today;
  const tz = meta?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [picked, setDate] = useState<string | undefined>();
  const date = picked ?? today;
  const { data: rawBoard, error: boardErr } = useBoard(date);
  const past = !!date && !!today && date < today;
  const { board, books, book, setBook } = useBook(rawBoard, meta, past);

  const [f, setF] = useState<FilterState>(() => savedFiltersFor(load("flow-filters", {}), localDay()));
  const setFilters = (p: Partial<FilterState>) =>
    setF((cur) => {
      const next = changeFilters(cur, p);
      save("flow-filters", filtersToSave(next, localDay())); // shared by the desktop and the phone
      return next;
    });

  const [sel, setSel] = useState<string | null>(() =>
    location.hash.startsWith("#research-") ? null : decodeURIComponent(location.hash.slice(1)) || null,
  );
  const select = useCallback((id: string | null) => {
    setSel(id);
    history.replaceState(null, "", id ? `#${encodeURIComponent(id)}` : location.pathname + location.search);
  }, []);

  const { theme, toggle: toggleTheme } = useTheme();
  const [fmt, setOddsFormat] = useOddsFormat(meta);

  const [view, setViewState] = useState<View>(() => {
    if (location.hash.startsWith("#research-")) return "research";
    const v = load<string>("flow-view", "board");
    return v === "record" || v === "starred" || v === "research" || v === "scorecard" ? v : "board";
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
  const [toastHost, setToastHost] = useState<HTMLElement | null>(null);
  const tTimer = useRef<number>(undefined);
  const showToast = useCallback((text: string, undo?: () => void) => {
    setToastMsg({ text, undo });
    clearTimeout(tTimer.current);
    tTimer.current = window.setTimeout(() => setToastMsg(null), 4500);
  }, []);

  const { scan, runScan, settle, settling } = useScan(date, showToast);

  const state = usePlayState();
  const dismiss = (id: string) => {
    state.mutate({ id, patch: { dismissed: true } });
    showToast("Dismissed. It won't show on this board again.", () =>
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

  // the play in the pop-up; a link can name one that isn't on this day's board
  const { data: linked } = usePlay(sel);
  const opened = sel ? (board?.plays.find((p) => p.id === sel) ?? linked) : undefined;
  const closeDetails = () => {
    const id = sel;
    select(null);
    // after flipping through plays, land on the last one seen instead of the first one opened
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-play="${CSS.escape(id ?? "")}"] .row`)?.focus(),
    );
  };

  // S stars the open play, the one under the pointer, or the focused one
  const hover = useRef<string | null>(null);
  useEffect(() => {
    if (view !== "board") return;
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "s" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      if (!opened && document.querySelector("dialog[open]")) return;
      const id = (el?.closest("[data-play]") as HTMLElement | null)?.dataset.play ?? hover.current;
      const p = opened ?? (id ? board?.plays.find((x) => x.id === id) : undefined);
      if (!p) return;
      e.preventDefault();
      toggleStar(p);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [view, board, opened, toggleStar]);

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
  const picks = useMemo(
    () => (board ? pickOptions(board, f, past, searching ? sr!.ids : undefined) : undefined),
    [board, f, past, searching, sr],
  );
  // what the search matched before any filter, so an empty list can say a filter is the reason
  const matched = useMemo(
    () => (board && sr?.active ? filterPlays(board, DEFAULT_FILTERS, past, sr.ids).length : 0),
    [board, sr, past],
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
      // Esc anywhere on the Board ends a search (inside the box it clears step by step)
      if (searching && view === "board") {
        setSqState(EMPTY_SEARCH);
        setBetTab("all");
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [searching, view]);

  const changeDate = (d: string) => {
    setDate(d);
    select(null);
    setSqState(EMPTY_SEARCH);
    setFilters({ game: "all" });
  };

  const narrowing = activeFilters(f);
  const resetNarrowing = () => setFilters(NO_NARROWING);

  const err = metaErr ?? boardErr;
  const noScanYet = board && !board.scan && !board.plays.length && !past;
  const emptyHint =
    searching && !matched ? (
      <>
        <b>No plays for {searchWho} on this board.</b>Flow only lists players and teams in this day's games.
        Try a last name or a team, like Lakers.
      </>
    ) : searching ? (
      <>
        <b>None of the {matched} matches fit these filters.</b>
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
          Show all {matched}
        </button>
      </>
    ) : noScanYet ? (
      <>
        <b>No scan yet for this day.</b>Press Scan to pull its games, prices and game logs. It takes a minute
        or two.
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
      {view === "research" && <ResearchTab toast={showToast} />}
      {view === "scorecard" && meta && <ScorecardPage meta={meta} fmt={fmt} />}
      {view === "starred" &&
        (board && meta && date ? (
          <StarredPage
            key={date}
            board={board}
            date={date}
            today={today ?? date}
            fmt={fmt}
            tz={tz}
            goal={Number(meta.settings.listGoal) || 10}
            preferredBook={meta.preferredBook}
            book={book}
            onToastHost={setToastHost}
            toast={showToast}
            onBoard={() => setView("board")}
            onRecord={() => setView("record")}
          />
        ) : (
          !err && <div className="wrap empty">Loading your starred plays…</div>
        ))}
      {view === "board" && (
        <>
          {date && today && date !== today && board && (
            <DayBar
              board={board}
              today={today}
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
              book={book}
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
              shown={searching || !board ? undefined : shownByGame(board, f, past)}
            />
          )}
          <main className="wrap main">
            <section className="listcol" aria-label="Plays">
              <Filters f={f} set={setFilters} picks={picks} searching={searching} />
              {board && searching && sr && found.length > 0 && (
                <SearchResults board={board} sr={sr} base={base} tab={betTab} tz={tz} onTab={setBetTab} />
              )}
              {board ? (
                <PlayList
                  groups={groups}
                  book={book}
                  picker={
                    book && (
                      <BookPicker
                        board={board}
                        books={books}
                        book={book}
                        tz={tz}
                        onBook={setBook}
                        only={f.onBook}
                        onOnly={(onBook) => setFilters({ onBook })}
                      />
                    )
                  }
                  head={!searching}
                  onReset={narrowing.length ? resetNarrowing : undefined}
                  board={board}
                  plays={plays}
                  f={f}
                  sel={sel}
                  past={past}
                  fmt={fmt}
                  tz={tz}
                  onSelect={select}
                  onStar={toggleStar}
                  onHover={(id) => (hover.current = id)}
                  emptyHint={emptyHint}
                />
              ) : (
                !err && <div className="empty">Loading the board…</div>
              )}
            </section>
          </main>
          {opened && meta && (
            <PlayDialog
              play={opened}
              ids={(groups ? groups.flatMap((g) => g.plays) : plays).map((p) => p.id)}
              game={games.get(opened.gameId)}
              past={past}
              fmt={fmt}
              tz={tz}
              preferredBook={meta.preferredBook}
              book={book}
              onOpen={select}
              onClose={closeDetails}
              onToastHost={setToastHost}
              toast={showToast}
              actions={(moveOn) => (
                <>
                  <button
                    className="btn"
                    aria-pressed={opened.saved}
                    aria-keyshortcuts="S"
                    onClick={() => toggleStar(opened)}
                  >
                    <Star className={`ico ${opened.saved ? "filled" : ""}`} />
                    {opened.saved ? "Starred" : "Star"}
                  </button>
                  <button
                    className="btn cut"
                    onClick={() => {
                      dismiss(opened.id);
                      moveOn();
                    }}
                  >
                    <X className="ico" />
                    Dismiss
                  </button>
                </>
              )}
            />
          )}
        </>
      )}
      <footer className="wrap">
        Flow is a research tool. It shows evidence and prices, and you make the call. It never places bets.
        Stats from NHL.com and ESPN. Prices from {meta?.preferredBook ?? "Betway"} when you enter them,
        otherwise from the backup books listed on each play.
      </footer>
      <Toast t={toast} host={toastHost} onDone={() => setToastMsg(null)} />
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
