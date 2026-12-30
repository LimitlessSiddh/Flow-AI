import { ChevronDown, Ellipsis, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { AddPlayDialog } from "../../components/AddPlayDialog";
import { boardHead } from "../../components/BoardHead";
import { GameRail } from "../../components/GameRail";
import { SearchBar } from "../../components/SearchBar";
import { SearchResults, type BetTab } from "../../components/SearchResults";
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
} from "../../lib/filters";
import { dayName, fmtDay } from "../../lib/format";
import { buildIndex, EMPTY_SEARCH, runSearch, type SearchQuery } from "../../lib/search";
import { load, save } from "../../lib/store";
import type { PageProps } from "../PhoneApp";
import { Ico, IconButton, LargeTitle, Segmented } from "../phone-ui";
import { CalendarSheet } from "./board/CalendarSheet";
import { FilterSheet, filterCount } from "./board/FilterSheet";
import { MoreSheet } from "./board/MoreSheet";
import { PlayRow } from "./board/PlayRow";

const LEAGUES = ["All", "NBA", "NFL", "NHL"].map((id) => ({ id, name: id }));
const PAGE = 60; // rows drawn at first; more as you reach the end (a full board is 300+ plays)

/** The Board on a phone: day and scan up top, search, the games strip, then one column of plays. */
export function PhoneBoard(p: PageProps) {
  const { board, books, book, setBook, date, today, past, tz, fmt } = p;
  const [f, setF] = useState<FilterState>(() => savedFiltersFor(load("flow-filters", {}), localDay()));
  const setFilters = (x: Partial<FilterState>) =>
    setF((cur) => {
      const next = changeFilters(cur, x);
      save("flow-filters", filtersToSave(next, localDay())); // shared by the desktop and the phone
      return next;
    });
  const [sheet, setSheet] = useState<"filters" | "date" | "more" | null>(null);
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  // search, exactly as the desktop runs it
  const [sq, setSqState] = useState<SearchQuery>(EMPTY_SEARCH);
  const [betTab, setBetTab] = useState<BetTab>("all");
  const setSq = (q: SearchQuery) => {
    setSqState(q);
    setBetTab("all");
    setLimit(PAGE);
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
    () => (searching && betTab !== "all" ? base.filter((x) => x.kind === betTab) : base),
    [base, searching, betTab],
  );
  const matches = useMemo(() => {
    if (!searching) return undefined;
    const m = new Map<string, number>();
    for (const x of found) m.set(x.gameId, (m.get(x.gameId) ?? 0) + 1);
    return m;
  }, [found, searching]);
  const games = useMemo(() => new Map((board?.games ?? []).map((g) => [g.id, g])), [board]);

  const head = board
    ? boardHead({ board, f, past, tz, scanning: !!p.scan, onFilters: setFilters, book })
    : null;
  const nFilters = filterCount(f);
  const narrowing = activeFilters(f);
  const resetNarrowing = () => setFilters(NO_NARROWING);
  const lastStep = p.scan?.steps.at(-1)?.text ?? "Starting scan";

  return (
    <>
      <LargeTitle
        title="Board"
        actions={
          <>
            {!past && (
              <IconButton
                I={RefreshCw}
                label={p.scan ? "Scanning" : "Rescan"}
                busy={!!p.scan}
                onClick={p.runScan}
              />
            )}
            <IconButton I={Ellipsis} label="Board settings" onClick={() => setSheet("more")} />
          </>
        }
        sub={
          <span className="m-daybar">
            <button className="m-date" onClick={() => setSheet("date")} aria-label="Pick a day">
              {dayName(date, today)} · {fmtDay(date)}
              <Ico I={ChevronDown} small />
            </button>
            {date !== today && (
              <button className="m-date quiet" onClick={() => p.setDate(today)}>
                Back to today
              </button>
            )}
          </span>
        }
      />

      {p.boardError && (
        <p className="m-err" role="alert">
          <b>Couldn't load the board.</b>
          {p.boardError.message}
        </p>
      )}

      {p.scan ? (
        <div className="m-scan" role="status" aria-live="polite">
          <span className="m-scan-dot" aria-hidden />
          <span>{lastStep}</span>
        </div>
      ) : head ? (
        <p className="m-board-sub">{head.sub}</p>
      ) : null}

      {past && board && board.record.pending > 0 && (
        <button className="m-big quiet m-grade" disabled={p.settling} onClick={p.settle}>
          {p.settling ? "Grading…" : `Grade ${board.record.pending} results now`}
        </button>
      )}

      {head && !searching && (
        <div className="m-stats" role="group" aria-label={past ? "How the day's plays did" : "Quick filters"}>
          {(book && !past ? head.tiles.slice(1) : head.tiles).map((t) => {
            const body = (
              <>
                <b className={t.tone ? `t-${t.tone}` : undefined}>{t.value}</b>
                <span>{t.label}</span>
              </>
            );
            return t.onClick ? (
              <button key={t.label} aria-pressed={t.pressed} onClick={t.onClick}>
                {body}
              </button>
            ) : (
              <div key={t.label}>{body}</div>
            );
          })}
        </div>
      )}

      {board && board.plays.length > 0 && (
        <div className="m-search">
          <SearchBar board={board} index={index} q={sq} onChange={setSq} />
        </div>
      )}

      {board && (
        <div className="m-rail">
          <GameRail
            board={board}
            league={f.league}
            game={f.game}
            past={past}
            tz={tz}
            onGame={(g) => {
              setLimit(PAGE);
              setFilters(pickGame(searching && g === f.game ? "all" : g));
            }}
            matches={matches}
            shown={searching || !board ? undefined : shownByGame(board, f, past)}
          />
        </div>
      )}

      <div className="m-boardbar">
        <Segmented
          label="Sport"
          options={LEAGUES}
          value={searching ? "All" : f.league}
          disabled={searching}
          onChange={(league) => {
            setLimit(PAGE);
            setFilters({ league, game: "all" });
          }}
        />
        <button
          className={`m-filterbtn${nFilters ? " on" : ""}`}
          onClick={() => setSheet("filters")}
          aria-label={nFilters ? `Filters, ${nFilters} on` : "Filters"}
        >
          <Ico I={SlidersHorizontal} small />
          {nFilters ? <span className="m-filtern">{nFilters}</span> : null}
        </button>
      </div>

      {board && searching && sr && found.length > 0 && (
        <div className="m-sres">
          <SearchResults board={board} sr={sr} base={base} tab={betTab} tz={tz} onTab={setBetTab} />
        </div>
      )}

      {board ? (
        <section aria-label="Plays">
          <div className="m-listhead">
            <span>
              {plays.length} {plays.length === 1 ? "play" : "plays"}
              {narrowing.length ? ` · ${narrowing.join(", ")}` : ""}
            </span>
            <span>{past ? "Result" : "Signal · Value"}</span>
          </div>
          {plays.length ? (
            <div className="m-list">
              {plays.slice(0, limit).map((x) => (
                <PlayRow
                  key={x.id}
                  p={x}
                  game={games.get(x.gameId)}
                  past={past}
                  book={book}
                  fmt={fmt}
                  tz={tz}
                  onOpen={() => p.openPlay(x.id)}
                  onStar={() => p.toggleStar(x)}
                />
              ))}
              {plays.length > limit && (
                <button className="m-more" onClick={() => setLimit((n) => n + PAGE * 2)}>
                  Show {Math.min(PAGE * 2, plays.length - limit)} more of {plays.length - limit}
                </button>
              )}
            </div>
          ) : (
            <div className="m-empty">
              {searching && !matched ? (
                <>
                  <b>No plays for that search.</b>Flow only lists players and teams in this day's games.
                </>
              ) : !board.scan && !board.plays.length && !past ? (
                <>
                  <b>No scan yet for this day.</b>Tap Rescan to pull its games, prices and game logs. It takes
                  a minute or two.
                </>
              ) : past && !board.plays.length ? (
                <>
                  <b>No plays saved for this day.</b>Flow only keeps days it scanned.
                </>
              ) : narrowing.length ? (
                <>
                  <b>Nothing matches these filters.</b>On now: {narrowing.join(", ")}.
                  <button className="m-textbtn" onClick={resetNarrowing}>
                    Reset filters
                  </button>
                </>
              ) : (
                <>
                  <b>No plays for this pick.</b>Try another game or sport.
                </>
              )}
            </div>
          )}
          {board.leftOff.length > 0 && (
            <details className="m-supp">
              <summary>
                {board.leftOff.length} {board.leftOff.length === 1 ? "market" : "markets"} left off the board
              </summary>
              <ul>
                {board.leftOff.map((l, i) => (
                  <li key={i}>
                    <b>{l.market}.</b> {l.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      ) : (
        !p.boardError && (
          <div className="m-skel" aria-busy="true" aria-label="Loading the board">
            <i />
            <i />
            <i />
            <i />
          </div>
        )
      )}

      <p className="m-fine">
        Flow is a research tool. It shows evidence and prices, and you make the call. It never places bets.
      </p>

      <FilterSheet
        open={sheet === "filters"}
        onClose={() => setSheet(null)}
        f={f}
        set={(x) => {
          setLimit(PAGE);
          setFilters(x);
        }}
        shown={plays.length}
        picks={picks}
        books={books}
        book={book}
        onBook={setBook}
      />
      <CalendarSheet
        open={sheet === "date"}
        onClose={() => setSheet(null)}
        date={date}
        today={today}
        onPick={(d) => {
          setSqState(EMPTY_SEARCH);
          setLimit(PAGE);
          setFilters({ game: "all" });
          p.setDate(d);
        }}
      />
      <MoreSheet
        open={sheet === "more"}
        onClose={() => setSheet(null)}
        fmt={fmt}
        setFmt={p.setFmt}
        theme={p.theme}
        toggleTheme={p.toggleTheme}
        canAdd={!past}
        onAdd={() => setAdding(true)}
      />
      {adding && (
        <AddPlayDialog
          meta={p.meta}
          date={date}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            p.openPlay(id);
            p.toast("Added and rated with your price.");
          }}
        />
      )}
    </>
  );
}
