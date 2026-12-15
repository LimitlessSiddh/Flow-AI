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
  sort: "rank",
};

/**
 * Saved filters from before "Best first" existed kept Flow Signal as the default sort. Move them over once,
 * so the board opens best first; a sort picked after that is kept.
 */
export function upgradeSavedFilters(saved: Partial<FilterState> & { sortV?: number }): Partial<FilterState> {
  if (saved.sortV === 2) return saved;
  return { ...saved, sort: saved.sort === "signal" || !saved.sort ? "rank" : saved.sort };
}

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

/** `only`: the ids a search matched. A search looks across every sport, so the sport tab is skipped. */
export function filterPlays(board: Board, f: FilterState, past: boolean, only?: Set<string>): PlaySummary[] {
  const start = new Map(board.games.map((g) => [g.id, g.startTime]));
  const league = new Map(board.games.map((g) => [g.id, g.league]));
  let r = visiblePlays(board, past);
  if (only) r = r.filter((p) => only.has(p.id));
  else if (f.league !== "All") r = r.filter((p) => (league.get(p.gameId) ?? p.league) === f.league);
  if (f.game !== "all") r = r.filter((p) => p.gameId === f.game);
  if (f.market !== "all") r = r.filter((p) => p.kind === f.market);
  if (f.lines !== "all") r = r.filter((p) => p.lineSource === f.lines);
  r = r.filter((p) => (p.signal ?? 0) >= f.minSig);
  if (!f.watch) r = r.filter((p) => !p.watch.length);
  if (f.savedOnly) r = r.filter((p) => p.saved);
  if (f.goodPrice) r = r.filter((p) => p.valueLabel === "Good price");
  const sig = (p: PlaySummary) => p.signal ?? -1;
  // id breaks ties so the list keeps the same order on every refresh
  r.sort((a, b) => a.id.localeCompare(b.id));
  if (f.sort === "rank") r.sort((a, b) => b.rank - a.rank);
  if (f.sort === "signal") r.sort((a, b) => sig(b) - sig(a));
  if (f.sort === "value") r.sort((a, b) => (b.value ?? -99) - (a.value ?? -99));
  if (f.sort === "time")
    r.sort((a, b) => (start.get(a.gameId) ?? "").localeCompare(start.get(b.gameId) ?? "") || sig(b) - sig(a));
  // plays with solid evidence rank above Watch plays within the chosen sort
  return r.sort((a, b) => Number(a.watch.length > 0) - Number(b.watch.length > 0));
}

/** Plain-language names of the filters that are narrowing the list (sport, game and sort don't hide plays by themselves). */
export function activeFilters(f: FilterState): string[] {
  const on: string[] = [];
  if (f.market !== "all") on.push(MARKET_LABEL[f.market] ?? f.market);
  if (f.lines !== "all") on.push(f.lines === "book" ? "Real prices" : "Estimated lines");
  if (f.minSig >= 80) on.push("Hot only");
  else if (f.minSig > 0) on.push("Warm and Hot");
  if (!f.watch) on.push("Watch off");
  if (f.savedOnly) on.push("Starred only");
  if (f.goodPrice) on.push("Good price only");
  return on;
}
