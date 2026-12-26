import type { Board, BoardGame, PlaySummary } from "@flow/core";

export interface FilterState {
  league: string;
  game: string;
  market: string;
  lines: "all" | "book" | "estimated";
  minSig: number;
  watch: boolean;
  savedOnly: boolean;
  /** only plays whose price is a good price */
  goodPrice: boolean;
  /** only plays your sportsbook has at Flow's line */
  onBook: boolean;
  sort: "rank" | "signal" | "value" | "time";
}

export const DEFAULT_FILTERS: FilterState = {
  league: "All",
  game: "all",
  market: "all",
  lines: "all",
  minSig: 0,
  watch: true,
  savedOnly: false,
  goodPrice: false,
  onBook: false,
  sort: "rank",
};

type SavedFilters = Partial<FilterState> & { sortV?: number; day?: string };

/**
 * Filters as saved last time, ready for `today`:
 *  - Saved filters from before "Best first" existed kept Flow Signal as the default sort. Move them over once,
 *    so the board opens best first; a sort picked after that is kept.
 *  - Starred only, Good price and On my book are about one day's plays, so a new day starts with them off.
 *    Sort, sport and the rest are how you like to read the board, so they stay.
 */
export function upgradeSavedFilters(saved: SavedFilters, today: string): Partial<FilterState> {
  const { sortV, day, ...f } = saved;
  if (sortV !== 2) f.sort = f.sort === "signal" || !f.sort ? "rank" : f.sort;
  if (day !== today) {
    f.savedOnly = false;
    f.goodPrice = false;
    f.onBook = false; // a new day starts before your book has been checked
  }
  return f;
}

/** Saved filters, shared by the desktop board and the phone. */
export function savedFiltersFor(saved: SavedFilters, today: string): FilterState {
  return { ...DEFAULT_FILTERS, ...upgradeSavedFilters(saved, today), game: "all" };
}

/** What to save: everything but the picked game, stamped with the day it was set. */
export const filtersToSave = (f: FilterState, today: string): SavedFilters => ({
  ...f,
  game: "all",
  sortV: 2,
  day: today,
});

/** The person's own calendar day (YYYY-MM-DD), which is when a new board starts for them. */
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const MARKET_LABEL: Record<string, string> = {
  prop: "Player props",
  moneyline: "Moneyline",
  spread: "Spread",
  total: "Game total",
};

/** Plays that belong on the board for this day. Past days keep dismissed plays so results stay complete. */
export const visiblePlays = (board: Board, past: boolean) => board.plays.filter((p) => past || !p.dismissed);

/** Plays for one game, counted the same way the list counts them. */
export const gamePlays = (board: Board, g: BoardGame, past: boolean) =>
  visiblePlays(board, past).filter((p) => p.gameId === g.id);

/** Games for the strip, in a fixed order (start time, then id) so refreshes never swap cards. */
export const railGames = (board: Board, league: string, matches?: Map<string, number>) =>
  board.games
    .filter((g) => matches || league === "All" || g.league === league)
    .sort(
      (a, b) =>
        // while searching, games with matches come first so nobody scrolls for them
        (matches ? Number(!matches.get(a.id)) - Number(!matches.get(b.id)) : 0) ||
        a.startTime.localeCompare(b.startTime) ||
        a.id.localeCompare(b.id),
    );

/** Picking a game keeps the sport the person chose. */
export const pickGame = (id: string): Partial<FilterState> => ({ game: id });

/**
 * `only`: the ids a search matched. A search looks across every sport and has its own bet-type tabs, so the
 * sport tab and Market are skipped while it's on.
 */
export function filterPlays(board: Board, f: FilterState, past: boolean, only?: Set<string>): PlaySummary[] {
  const start = new Map(board.games.map((g) => [g.id, g.startTime]));
  const league = new Map(board.games.map((g) => [g.id, g.league]));
  let r = visiblePlays(board, past);
  if (only) r = r.filter((p) => only.has(p.id));
  else if (f.league !== "All") r = r.filter((p) => (league.get(p.gameId) ?? p.league) === f.league);
  if (f.game !== "all") r = r.filter((p) => p.gameId === f.game);
  if (!only && f.market !== "all") r = r.filter((p) => p.kind === f.market);
  if (f.lines !== "all") r = r.filter((p) => p.lineSource === f.lines);
  r = r.filter((p) => (p.signal ?? 0) >= f.minSig);
  if (!f.watch) r = r.filter((p) => !p.watch.length);
  if (f.savedOnly) r = r.filter((p) => p.saved);
  if (f.goodPrice) r = r.filter((p) => p.valueLabel === "Good price");
  if (f.onBook) r = r.filter((p) => p.at?.state === "on");
  return r.sort(playOrder(f.sort, start));
}

/**
 * The order for each Sort choice. The choice decides first and nothing overrides it: a Watch play keeps its
 * place, since Watch is a label, not a rank. Ties go to Best first, then the earlier game, then the id so
 * the list never shuffles on a refresh.
 */
export function playOrder(sort: FilterState["sort"], start: Map<string, string>) {
  const sig = (p: PlaySummary) => p.signal ?? -1;
  const val = (p: PlaySummary) => p.value ?? -Infinity; // unpriced plays have no value: last
  const time = (p: PlaySummary) => start.get(p.gameId) ?? "";
  const by: Record<FilterState["sort"], (a: PlaySummary, b: PlaySummary) => number> = {
    rank: () => 0,
    signal: (a, b) => sig(b) - sig(a),
    value: (a, b) => val(b) - val(a), // NaN when both are unpriced, which counts as a tie
    time: (a, b) => time(a).localeCompare(time(b)),
  };
  return (a: PlaySummary, b: PlaySummary) =>
    by[sort](a, b) || b.rank - a.rank || time(a).localeCompare(time(b)) || a.id.localeCompare(b.id);
}

/** Plays per game after the narrowing filters, for the game cards. Undefined when no filter narrows the list. */
export function shownByGame(board: Board, f: FilterState, past: boolean): Map<string, number> | undefined {
  if (!activeFilters(f).length) return undefined;
  const m = new Map<string, number>();
  for (const p of filterPlays(board, { ...f, game: "all", league: "All" }, past))
    m.set(p.gameId, (m.get(p.gameId) ?? 0) + 1);
  return m;
}

/** Plain-language names of the filters that are narrowing the list (sport, game and sort don't hide plays by themselves). */
export function activeFilters(f: FilterState): string[] {
  const on: string[] = [];
  if (f.market !== "all") on.push(MARKET_LABEL[f.market] ?? f.market);
  if (f.lines !== "all") on.push(f.lines === "book" ? "Real prices" : "Estimated lines");
  if (f.minSig >= 80) on.push("Hot only");
  else if (f.minSig > 0) on.push("Warm and Hot");
  if (!f.watch) on.push("Watch hidden");
  if (f.savedOnly) on.push("Starred only");
  if (f.goodPrice) on.push("Good price only");
  if (f.onBook) on.push("On your sportsbook");
  return on;
}
