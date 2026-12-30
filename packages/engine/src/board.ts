import {
  addDays,
  betValue,
  boardRank,
  flowEstimate,
  impliedFromAmerican,
  isSavedPriceReason,
  priceWatchReasons,
  recordStats,
  STAKE_DOLLARS,
  STAR_STAGES,
  STREAK_OVERRIDE,
  tier,
  valueLabel,
  type Board,
  type BoardGame,
  type DaySummary,
  type League,
  type PlayDetail,
  type PlayPrice,
  type PlaySummary,
  type StarStage,
} from "@flow/core";
import { STAT_LABEL, type StatKey } from "@flow/data";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  leftOff,
  lte,
  games as gamesT,
  picks as picksT,
  plays as playsT,
  prices as pricesT,
  results as resultsT,
  scans,
  sources as sourcesT,
  userState,
  type Db,
  type PlayRow,
  type PickRow,
  type PriceRow,
} from "@flow/db";
import { marketLabel } from "./analyze.js";
import { booksOn, checksFor, offersFor } from "./books.js";
import { MANUAL_BOOK } from "./ids.js";
import { ratingFor, ratingRuleStatus } from "./ratings.js";
import { minutesOld, pickPrice } from "./prices.js";
import { loadPicks, pickEntries, type Entry } from "./record/report.js";

export interface BoardOptions {
  bookOrder: string[];
  preferredBook: string;
  /** key of the sportsbook picked on the board; Betway when not set */
  myBook?: string;
  /** false when RATING_RULE=off, so no play is badged as beating it */
  ratingRule?: boolean;
  /** the time price warnings (old price) are judged at; defaults to now */
  now?: Date;
}

/** The play's saved evidence notes, plus price notes worked out from the price it shows right now. */
function watchFor(p: PlayRow, pr: PriceRow | null, startTime: string | undefined, now: Date): string[] {
  const started = startTime != null && Date.parse(startTime) <= now.getTime();
  return [
    ...p.watch.filter((r) => !isSavedPriceReason(r)),
    ...priceWatchReasons({
      odds: pr?.odds ?? null,
      priceAgeMinutes: pr ? minutesOld(pr.retrievedAt, now) : null,
      started,
      signal: p.signal,
    }),
  ];
}

function unitFor(p: PlayRow): string {
  if (p.kind === "prop" && p.stat) return STAT_LABEL[p.stat as StatKey]?.unit ?? "";
  if (p.kind === "spread") return p.league === "NHL" ? "goal margin" : "point margin";
  if (p.kind === "moneyline") return "wins";
  return p.league === "NHL" ? "goals" : "points";
}

function toPrice(r: PriceRow, preferredBook: string): PlayPrice {
  return {
    book: r.book,
    bookTitle: r.book === MANUAL_BOOK ? preferredBook : r.bookTitle,
    odds: r.odds,
    line: r.line,
    retrievedAt: r.retrievedAt,
    origin: r.origin,
    implied: impliedFromAmerican(r.odds),
  };
}

function summarize(
  p: PlayRow,
  prices: PriceRow[],
  state: StateRow | undefined,
  result: { won: boolean | null; push: boolean; value: number | null } | undefined,
  pick: PickRow | undefined,
  o: BoardOptions,
  startTime: string | undefined,
  streakPass: string | null,
  overall: number | null,
): PlaySummary {
  const pr = pickPrice(prices, o.bookOrder);
  const value = betValue(p.model, pr?.odds ?? null);
  return {
    id: p.id,
    date: p.date,
    league: p.league,
    gameId: p.gameId,
    kind: p.kind,
    subject: p.subject,
    team: p.team,
    position: p.position,
    overall,
    headshot: p.headshot,
    stat: p.stat,
    statLabel: p.stat ? (STAT_LABEL[p.stat as StatKey]?.label ?? p.stat) : p.kind,
    unit: unitFor(p),
    side: p.side,
    line: p.line,
    lineSource: p.lineSource === "estimated" ? "estimated" : "book",
    market: marketLabel({
      kind: p.kind as never,
      stat: p.stat as StatKey | undefined,
      side: p.side,
      line: p.line,
      subject: p.subject,
    }),
    signal: p.signal,
    tier: p.signal == null ? null : tier(p.signal),
    model: p.model,
    estimate: flowEstimate(p.model, pr?.odds ?? null),
    value,
    valueLabel: value == null ? null : valueLabel(value),
    rank: boardRank({
      signal: p.signal,
      odds: pr?.odds ?? null,
      lineSource: p.lineSource === "estimated" ? "estimated" : "book",
      kind: p.kind,
      side: p.side,
    }),
    price: pr ? toPrice(pr, o.preferredBook) : null,
    isPreferredBook: pr?.book === MANUAL_BOOK,
    watch: watchFor(p, pr, startTime, o.now ?? new Date()),
    streak: p.streak,
    streakPass,
    log: p.log,
    windows: p.windows,
    seasonAvg: p.seasonAvg,
    seasonGames: p.seasonGames,
    quality: p.quality,
    origin: p.origin,
    saved: isStarred(state),
    star: onStarredPage(state)
      ? { stage: toStage(state!.stage), reason: state!.cutReason ?? null, at: state!.stagedAt ?? null }
      : null,
    dismissed: state?.dismissed ?? false,
    pick: pick
      ? {
          id: pick.id,
          odds: pick.odds,
          outcome: (pick.outcome as NonNullable<PlaySummary["pick"]>["outcome"]) ?? null,
        }
      : null,
    result: result ?? null,
  };
}

export function getBoard(db: Db, date: string, o: BoardOptions): Board {
  const playRows = db
    .select()
    .from(playsT)
    .where(eq(playsT.date, date))
    .orderBy(desc(playsT.signal), asc(playsT.id))
    .all();
  const ids = playRows.map((p) => p.id);
  const priceRows = ids.length ? db.select().from(pricesT).where(inArray(pricesT.playId, ids)).all() : [];
  const checks = checksFor(db, ids);
  const states = ids.length ? db.select().from(userState).where(inArray(userState.playId, ids)).all() : [];
  const res = ids.length ? db.select().from(resultsT).where(inArray(resultsT.playId, ids)).all() : [];
  const gameRows = db
    .select()
    .from(gamesT)
    .where(eq(gamesT.date, date))
    .orderBy(asc(gamesT.startTime), asc(gamesT.id))
    .all();
  const starts = new Map(gameRows.map((g) => [g.id, g.startTime]));
  const myPicks = db.select().from(picksT).where(eq(picksT.date, date)).all();
  // one lookup per player: most have several props on the board
  const overalls = new Map<string, number | null>();
  const overallOf = (p: PlayRow) => {
    if (p.kind !== "prop") return null;
    const key = `${p.gameId}|${p.team}|${p.subject}`;
    if (!overalls.has(key)) overalls.set(key, playRating(db, p)?.overall ?? null);
    return overalls.get(key)!;
  };
  const plays = playRows.map((p) => ({
    ...summarize(
      p,
      priceRows.filter((r) => r.playId === p.id),
      states.find((s) => s.playId === p.id),
      res.find((r) => r.playId === p.id),
      myPicks.find((k) => k.playId === p.id),
      o,
      starts.get(p.gameId),
      streakPassFor(db, p, o),
      overallOf(p),
    ),
    books: offersFor(
      p.line,
      priceRows.filter((r) => r.playId === p.id),
      checks.filter((c) => c.playId === p.id),
    ),
  }));
  const games: BoardGame[] = gameRows.map((g) => ({
    id: g.id,
    league: g.league,
    startTime: g.startTime,
    status: g.status,
    home: g.home,
    away: g.away,
    homeScore: g.homeScore,
    awayScore: g.awayScore,
    playCount: plays.filter((p) => p.gameId === g.id && !p.dismissed).length,
  }));
  const scan =
    db.select().from(scans).where(eq(scans.date, date)).orderBy(desc(scans.startedAt)).limit(1).get() ?? null;
  const settled = plays.filter((p) => p.result && !p.result.push);
  return {
    date,
    games,
    plays,
    books: booksOn(priceRows, checks, o),
    leftOff: db
      .select({ market: leftOff.market, reason: leftOff.reason })
      .from(leftOff)
      .where(eq(leftOff.date, date))
      .all(),
    scan: scan && {
      id: scan.id,
      status: scan.status,
      startedAt: scan.startedAt,
      finishedAt: scan.finishedAt,
      steps: scan.steps,
      oddsCreditsRemaining: scan.oddsCreditsRemaining,
    },
    record: {
      won: settled.filter((p) => p.result!.won).length,
      lost: settled.filter((p) => p.result!.won === false).length,
      pending: plays.filter((p) => !p.result).length,
    },
    week: picksRecord(db, addDays(date, -6), date),
  };
}

/** Your picks' record between two dates (inclusive), counted the way My Record counts them. */
export function picksRecord(db: Db, from: string, to: string) {
  const { won, lost } = recordStats(pickEntries(loadPicks(db, { from, to })));
  return { won, lost };
}

export function getPlay(db: Db, id: string, o: BoardOptions): PlayDetail | null {
  const p = db.select().from(playsT).where(eq(playsT.id, id)).get();
  if (!p) return null;
  const prices = db.select().from(pricesT).where(eq(pricesT.playId, id)).all();
  const state = db.select().from(userState).where(eq(userState.playId, id)).get();
  const result = db.select().from(resultsT).where(eq(resultsT.playId, id)).get();
  const pick = db.select().from(picksT).where(eq(picksT.playId, id)).get();
  const start = db.select({ t: gamesT.startTime }).from(gamesT).where(eq(gamesT.id, p.gameId)).get()?.t;
  const rating = p.kind === "prop" ? playRating(db, p) : null;
  const base = summarize(
    p,
    prices,
    state,
    result,
    pick,
    o,
    start,
    streakPassFor(db, p, o),
    rating?.overall ?? null,
  );
  const rank = (b: string) =>
    b === MANUAL_BOOK ? -1 : o.bookOrder.indexOf(b) >= 0 ? o.bookOrder.indexOf(b) : 100;
  return {
    ...base,
    books: offersFor(p.line, prices, checksFor(db, [id])),
    rating,
    read: p.read,
    counter: p.counter,
    availability: p.availability,
    context: p.context,
    sources: db
      .select()
      .from(sourcesT)
      .where(eq(sourcesT.playId, id))
      .all()
      .map((s) => ({
        publisher: s.publisher,
        title: s.title,
        url: s.url,
        retrievedAt: s.retrievedAt,
        corroborated: s.corroborated,
      })),
    prices: prices.sort((a, b) => rank(a.book) - rank(b.book)).map((r) => toPrice(r, o.preferredBook)),
    researchedBy: p.researchedBy,
    updatedAt: p.updatedAt,
  };
}

type StateRow = typeof userState.$inferSelect;
const toStage = (s: string | null | undefined): StarStage =>
  STAR_STAGES.includes(s as StarStage) ? (s as StarStage) : "review";

export interface PlayStatePatch {
  saved?: boolean;
  dismissed?: boolean;
  /** Moves a starred play between review, the final list and scratched. Setting it also stars the play. */
  stage?: StarStage;
  cutReason?: string | null;
}

/**
 * A play is starred while it's in review or on your final list. Scratching takes the star off (the Board
 * shows it empty and the badge stops counting it), but the play stays on the Starred page's Scratched
 * group so you can see later whether the cut was right. Older rows saved scratched plays with saved=1;
 * the stage wins.
 */
export const isStarred = (s: Pick<StateRow, "saved" | "stage"> | null | undefined) =>
  !!s?.saved && s.stage !== "cut";
/** In review, on the final list or scratched. */
export const onStarredPage = (s: Pick<StateRow, "saved" | "stage"> | null | undefined) =>
  !!s && (!!s.saved || s.stage === "cut");

/**
 * Star, unstar, dismiss or move a play on the Starred page.
 * Starring puts a play in review, including a scratched one. Unstarring clears its stage and reason.
 * Scratching unstars it but keeps it on the Starred page. A reason only sticks to scratched plays.
 */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function setPlayState(db: Db | Tx, id: string, patch: PlayStatePatch, now = new Date()) {
  const cur = db.select().from(userState).where(eq(userState.playId, id)).get();
  const at = now.toISOString();
  const next: StateRow = {
    saved: false,
    dismissed: false,
    tracked: false,
    stage: null,
    cutReason: null,
    stagedAt: null,
    ...cur,
    playId: id,
    updatedAt: at,
  };
  if (patch.dismissed != null) next.dismissed = patch.dismissed;
  if (patch.saved === false)
    Object.assign(next, { saved: false, stage: null, cutReason: null, stagedAt: null });
  if (patch.saved === true && !isStarred(next))
    Object.assign(next, { saved: true, stage: "review", stagedAt: at, cutReason: null });
  if (patch.stage && patch.stage !== next.stage)
    Object.assign(next, { stage: patch.stage, stagedAt: at, cutReason: null });
  if (patch.cutReason !== undefined && next.stage === "cut") next.cutReason = patch.cutReason;
  if (next.stage !== "cut") next.cutReason = null;
  if (next.stage) next.saved = next.stage !== "cut";
  db.insert(userState).values(next).onConflictDoUpdate({ target: userState.playId, set: next }).run();
}

/** Where a play sat on the Starred page, so a bulk change can be undone exactly. */
export interface StarSnapshot {
  id: string;
  stage: StarStage;
  reason: string | null;
  at: string | null;
}

/**
 * Bulk changes on the Starred page for one day.
 * "rest" scratches every play still in review. "all" takes every play off the Starred page
 * (review, final list and scratched). Picks already saved to My record are never touched.
 * Returns what changed, for Undo.
 */
export function clearStarred(db: Db, date: string, scope: "rest" | "all", now = new Date()): StarSnapshot[] {
  const rows = db
    .select({ s: userState })
    .from(userState)
    .innerJoin(playsT, eq(playsT.id, userState.playId))
    .where(eq(playsT.date, date))
    .all()
    .map((r) => r.s)
    .filter((s) => onStarredPage(s) && (scope === "all" || toStage(s.stage) === "review"));
  const prev = rows.map((s) => ({
    id: s.playId,
    stage: toStage(s.stage),
    reason: s.cutReason ?? null,
    at: s.stagedAt ?? null,
  }));
  db.transaction((tx) => {
    for (const s of rows)
      setPlayState(tx, s.playId, scope === "all" ? { saved: false } : { stage: "cut" }, now);
  });
  return prev;
}

/**
 * Keep or scratch several ticked plays at once. They join the final list in the order given (the order on screen).
 * Returns where each play was, for Undo.
 */
export function moveStarred(db: Db, ids: string[], stage: StarStage, now = new Date()): StarSnapshot[] {
  const prev: StarSnapshot[] = [];
  db.transaction((tx) => {
    ids.forEach((id, i) => {
      const s = tx.select().from(userState).where(eq(userState.playId, id)).get();
      prev.push({
        id,
        stage: toStage(s?.stage),
        reason: s?.cutReason ?? null,
        at: s?.stagedAt ?? null,
      });
      // a millisecond apart, so the final list keeps the on-screen order
      setPlayState(tx, id, { stage }, new Date(now.getTime() + i));
    });
  });
  return prev;
}

/** Undo a bulk change: put each play back exactly where it was, keeping its place on the final list. */
export function restoreStarred(db: Db, prev: StarSnapshot[], now = new Date()) {
  db.transaction((tx) => {
    for (const p of prev) {
      setPlayState(tx, p.id, { stage: p.stage, cutReason: p.reason }, now);
      tx.update(userState).set({ stagedAt: p.at }).where(eq(userState.playId, p.id)).run();
    }
  });
}

/** Save the price you see in your Betway app. Bet value uses it from now on. */
export function setManualPrice(db: Db, id: string, odds: number, line: number | null) {
  const play = db.select({ id: playsT.id, line: playsT.line }).from(playsT).where(eq(playsT.id, id)).get();
  if (!play) return false;
  const row = {
    playId: id,
    book: MANUAL_BOOK,
    bookTitle: "Betway",
    odds,
    line: line ?? play.line,
    retrievedAt: new Date().toISOString(),
    origin: "manual",
  };
  db.insert(pricesT)
    .values(row)
    .onConflictDoUpdate({ target: [pricesT.playId, pricesT.book], set: row })
    .run();
  return true;
}

export function clearManualPrice(db: Db, id: string) {
  db.delete(pricesT)
    .where(and(eq(pricesT.playId, id), eq(pricesT.book, MANUAL_BOOK)))
    .run();
}

/** For the calendar: every date with plays, and how they did. */
export function datesSummary(db: Db, from: string, to: string) {
  const rows = db
    .select({
      date: playsT.date,
      id: playsT.id,
      won: resultsT.won,
      push: resultsT.push,
      settled: resultsT.playId,
    })
    .from(playsT)
    .leftJoin(resultsT, eq(resultsT.playId, playsT.id))
    .where(and(gte(playsT.date, from), lte(playsT.date, to)))
    .all();
  const map = new Map<string, DaySummary>();
  const blank = (date: string): DaySummary => ({
    date,
    plays: 0,
    won: 0,
    lost: 0,
    profit: null,
    picks: null,
  });
  for (const r of rows) {
    const d = map.get(r.date) ?? blank(r.date);
    d.plays++;
    if (r.settled && !r.push) {
      if (r.won) d.won++;
      else d.lost++;
    }
    map.set(r.date, d);
  }
  // your money that day: the same entries, math and stake as My Record, so the two always agree
  const byDay = new Map<string, Entry[]>();
  for (const e of pickEntries(loadPicks(db, { from, to })))
    byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  for (const [date, entries] of byDay) {
    const d = map.get(date) ?? blank(date);
    const s = recordStats(entries);
    d.picks = { won: s.won, lost: s.lost, pending: s.pending };
    if (s.priced) d.profit = Math.round(s.units * STAKE_DOLLARS * 100) / 100;
    map.set(date, d);
  }
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Why a prop that breaks the rating rule still shows (it hit 4 straight), or null. */
function streakPassFor(db: Db, p: PlayRow, o: BoardOptions): string | null {
  if (o.ratingRule === false || p.kind !== "prop" || p.streak < STREAK_OVERRIDE) return null;
  const g = db.select().from(gamesT).where(eq(gamesT.id, p.gameId)).get();
  const team =
    g && p.team ? (g.home.code === p.team ? g.home.name : g.away.code === p.team ? g.away.name : null) : null;
  return ratingRuleStatus(db, {
    league: p.league as League,
    kind: p.kind,
    side: p.side,
    subject: p.subject,
    teamName: team,
    streak: p.streak,
  }).pass;
}

/** The player's video game rating, using the game's full team name to tell apart players who share a name. */
function playRating(db: Db, p: typeof playsT.$inferSelect) {
  const g = db.select().from(gamesT).where(eq(gamesT.id, p.gameId)).get();
  const team =
    g && p.team ? (g.home.code === p.team ? g.home.name : g.away.code === p.team ? g.away.name : null) : null;
  return ratingFor(db, p.league as League, p.subject, team);
}
