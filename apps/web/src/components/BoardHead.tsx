import { boardCounts, HOT_SIGNAL, type Board, type BoardBook, type PlaySummary } from "@flow/core";
import { activeFilters, DEFAULT_FILTERS, visiblePlays, type FilterState } from "../lib/filters";
import { fmtDay, fmtTime, pct0 } from "../lib/format";
import { PageHead, type HeadTile } from "./PageHead";

const list = (xs: string[]) =>
  xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

type BoardHeadProps = {
  board: Board;
  /** while searching: the matching plays (before the narrowing filters) and who they are for */
  search?: { plays: PlaySummary[]; who: string };
  f: FilterState;
  past: boolean;
  tz: string;
  scanning: boolean;
  onFilters: (p: Partial<FilterState>) => void;
  /** your sportsbook, once Flow has checked one */
  book?: BoardBook;
};

/** Board header. Counts follow the sport and game picked on the rail, not the narrowing filters, so a tile shows what a click on it will give. */
export function BoardHead(props: BoardHeadProps) {
  const { sub, tiles } = boardHead(props);
  return (
    <div className="wrap">
      <PageHead
        title="Board"
        label={props.past ? "How the day's plays did" : "Quick filters"}
        sub={sub}
        tiles={tiles}
      />
    </div>
  );
}

/** The Board's summary line and its four count tiles (quick filters today, results on a past day). Shared with the phone. */
export function boardHead({ board, f, past, tz, scanning, onFilters, search, book }: BoardHeadProps) {
  const games = board.games.filter((g) => f.league === "All" || g.league === f.league);
  const ids = new Set(games.map((g) => g.id));
  const inView = search
    ? search.plays
    : visiblePlays(board, past).filter((p) => ids.has(p.gameId) && (f.game === "all" || p.gameId === f.game));
  const c = boardCounts(inView);

  const leagues = list([...new Set(games.map((g) => g.league))].sort());
  const nGames = (
    <b>
      {games.length} {games.length === 1 ? "game" : "games"}
    </b>
  );
  const scan = board.scan;

  let sub: React.ReactNode;
  if (search)
    sub = (
      <>
        Searching every sport for <b>{search.who}</b>. Press Esc to go back to the full board.
      </>
    );
  else if (past)
    sub = (
      <>
        {nGames} on {fmtDay(board.date)}.{" "}
        {!c.plays
          ? "Flow didn't save plays for this day."
          : c.pending
            ? `${c.pending} still waiting on results.`
            : "All graded from box scores."}
      </>
    );
  else if (scanning) sub = <>Scanning now. New plays show up as they come in.</>;
  else if (!scan) sub = <>No scan yet for this day. Press Scan to pull games, prices and game logs.</>;
  else
    sub = (
      <>
        {nGames}
        {leagues ? ` across ${leagues}` : ""}.
        {scan.finishedAt && scan.status === "done" && (
          <>
            {" "}
            Scanned <b>{fmtTime(scan.finishedAt, tz)}</b>.
          </>
        )}
      </>
    );

  const narrowing = activeFilters(f).length > 0;
  const tiles: HeadTile[] = past
    ? [
        { label: "Plays", value: c.plays },
        { label: "Hit", value: c.hit, tone: c.hit ? "pos" : undefined },
        { label: "Missed", value: c.missed, tone: c.missed ? "neg" : undefined },
        { label: "Hit rate", value: c.hitRate == null ? "—" : pct0(c.hitRate) },
      ]
    : [
        {
          label: "Plays",
          value: c.plays,
          hint: narrowing ? "Clear the filters and show every play" : "Showing every play",
          onClick: () =>
            onFilters({
              market: DEFAULT_FILTERS.market,
              lines: DEFAULT_FILTERS.lines,
              minSig: DEFAULT_FILTERS.minSig,
              watch: DEFAULT_FILTERS.watch,
              savedOnly: DEFAULT_FILTERS.savedOnly,
              goodPrice: DEFAULT_FILTERS.goodPrice,
              onBook: DEFAULT_FILTERS.onBook,
            }),
        },
        ...(book
          ? [
              {
                label: `On ${book.title}`,
                value: inView.filter((p) => p.at?.state === "on").length,
                pressed: f.onBook,
                hint: f.onBook ? "Show every play again" : `Show only plays ${book.title} has at Flow's line`,
                onClick: () => onFilters({ onBook: !f.onBook }),
              },
            ]
          : []),
        {
          label: "Hot",
          value: c.hot,
          pressed: f.minSig >= HOT_SIGNAL,
          hint: f.minSig >= HOT_SIGNAL ? "Show every signal again" : "Show Hot plays only",
          onClick: () => onFilters({ minSig: f.minSig >= HOT_SIGNAL ? 0 : HOT_SIGNAL }),
        },
        {
          label: "Good price",
          value: c.goodPrice,
          pressed: f.goodPrice,
          hint: f.goodPrice ? "Show every price again" : "Show good prices only",
          onClick: () => onFilters({ goodPrice: !f.goodPrice }),
        },
        {
          label: "Starred",
          value: c.starred,
          tone: "accent",
          pressed: f.savedOnly,
          hint: f.savedOnly ? "Show every play again" : "Show starred plays only",
          onClick: () => onFilters({ savedOnly: !f.savedOnly }),
        },
      ];

  return { sub, tiles };
}
