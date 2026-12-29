import type { ClimbEntry, ClimbResult, Research, ResearchVerdict } from "@flow/core";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** Everything on a claim's page that isn't a column. Same shape as `Research` in core. */
export type ResearchBody = Pick<Research, "finding" | "answer" | "support" | "against" | "changed" | "test"> &
  Partial<
    Pick<
      Research,
      "project" | "profitable" | "headline" | "mini" | "read" | "proof" | "table" | "next" | "report"
    >
  > & { target?: { stop: number; full: number } };

const json = <T>(name: string) => text(name, { mode: "json" }).$type<T>();
const now = () => new Date().toISOString();

export const games = sqliteTable(
  "games",
  {
    id: text("id").primaryKey(),
    league: text("league").notNull(),
    date: text("date").notNull(),
    startTime: text("start_time").notNull(),
    status: text("status").notNull(),
    home: json<{ code: string; name: string; logo?: string; color?: string; sourceId: string }>(
      "home",
    ).notNull(),
    away: json<{ code: string; name: string; logo?: string; color?: string; sourceId: string }>(
      "away",
    ).notNull(),
    homeScore: integer("home_score"),
    awayScore: integer("away_score"),
    sourceId: text("source_id").notNull(),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("games_date").on(t.date)],
);

export interface WindowJson {
  n: number;
  avg: number;
  hits: number;
}
export interface ContextRow {
  label: string;
  recent: number;
  season: number;
}

export const plays = sqliteTable(
  "plays",
  {
    id: text("id").primaryKey(), // date + market, stable across rescans
    date: text("date").notNull(),
    gameId: text("game_id").notNull(),
    league: text("league").notNull(),
    kind: text("kind").notNull(), // prop | moneyline | spread | total
    subject: text("subject").notNull(), // player name, or team code for team markets
    subjectId: text("subject_id"),
    team: text("team"),
    position: text("position"),
    headshot: text("headshot"),
    stat: text("stat"), // StatKey for props
    side: text("side").notNull(),
    line: real("line"),
    // book: the line came with a real price. estimated: Flow guessed it; your Betway line replaces it.
    lineSource: text("line_source").notNull().default("book"),
    // the line and source the scan scored, so clearing your Betway price puts the play back
    scanLine: real("scan_line"),
    scanLineSource: text("scan_line_source"),
    signal: integer("signal"),
    model: real("model"), // Flow's chance, 0..1
    /** props: chance from the player's whole season (see propmodel in core). Used when no book priced the play. */
    chance: real("chance"),
    /** props: team games the player has missed in a row, up to today */
    missedGames: integer("missed_games"),
    quality: integer("quality").notNull().default(1),
    watch: json<string[]>("watch")
      .notNull()
      .$defaultFn(() => []),
    log: json<{ date: string; opponent?: string; value: number | null }[]>("log").notNull(),
    windows: json<WindowJson[]>("windows").notNull(),
    seasonAvg: real("season_avg"),
    seasonGames: integer("season_games"),
    seasonRate: real("season_rate"),
    streak: integer("streak").notNull().default(0),
    context: json<ContextRow[]>("context")
      .notNull()
      .$defaultFn(() => []),
    read: text("read"),
    counter: text("counter"),
    availability: json<{ status: "ok" | "questionable" | "out" | "unknown"; text: string }>("availability"),
    origin: text("origin").notNull().default("scan"), // scan | manual
    researchedBy: text("researched_by"),
    scanId: text("scan_id"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("plays_date").on(t.date)],
);

export const prices = sqliteTable(
  "prices",
  {
    playId: text("play_id")
      .notNull()
      .references(() => plays.id, { onDelete: "cascade" }),
    book: text("book").notNull(), // bookmaker key, or "betway" for prices you typed in
    bookTitle: text("book_title").notNull(),
    odds: integer("odds").notNull(), // American
    line: real("line"),
    retrievedAt: text("retrieved_at").notNull(),
    origin: text("origin").notNull(), // api | manual
  },
  (t) => [primaryKey({ columns: [t.playId, t.book] })],
);

/**
 * What a sportsbook listed when Flow last looked, one row per play and book. An empty list means it was checked
 * and isn't there; no row means it hasn't been checked. Whether that matches Flow's line is worked out on read,
 * so it stays right when a line changes. No foreign key: play ids are stable, so checks outlive a rescan.
 */
export const bookChecks = sqliteTable(
  "book_checks",
  {
    playId: text("play_id").notNull(),
    date: text("date").notNull(),
    book: text("book").notNull(),
    bookTitle: text("book_title").notNull(),
    listed: json<{ line: number | null; odds: number }[]>("listed").notNull(),
    checkedAt: text("checked_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.playId, t.book] }), index("book_checks_date").on(t.date)],
);

export const sources = sqliteTable("sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playId: text("play_id")
    .notNull()
    .references(() => plays.id, { onDelete: "cascade" }),
  publisher: text("publisher").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  retrievedAt: text("retrieved_at").notNull(),
  corroborated: integer("corroborated", { mode: "boolean" }).notNull().default(false),
});

export const userState = sqliteTable("user_state", {
  playId: text("play_id").primaryKey(),
  /** Starred. Kept as `saved` so earlier saves carry over as stars. */
  saved: integer("saved", { mode: "boolean" }).notNull().default(false),
  /** Where a starred play sits on the Starred page: review | list | cut. Null when not starred. */
  stage: text("stage"),
  /** Optional tag for a scratched play: why you cut it. */
  cutReason: text("cut_reason"),
  /** When the play last changed stage. Orders the final list. */
  stagedAt: text("staged_at"),
  dismissed: integer("dismissed", { mode: "boolean" }).notNull().default(false),
  /** Legacy: "Track result" before picks existed. Converted to rows in `picks` on startup. */
  tracked: integer("tracked", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

/**
 * Closing price: the last price before the game started. Shared by history and picks.
 * closeSource: live = Flow saw it before the start, recovered = read from ESPN after the game (closeAt is then
 * when it was read). Null on rows saved before Dec 29 2026, which are all live.
 */
const closeColumns = () => ({
  closeOdds: integer("close_odds"),
  closeLine: real("close_line"),
  closeBook: text("close_book"),
  closeAt: text("close_at"),
  closeSource: text("close_source").$type<"live" | "recovered">(),
});

/** Grading. outcome: win | loss | push | void (player didn't play). */
const gradeColumns = () => ({
  outcome: text("outcome"),
  resultValue: real("result_value"),
  gradedAt: text("graded_at"),
});

/**
 * Every play Flow put on the board, frozen as it stood before its game started.
 * The board's `plays` table is rewritten by each scan and loses plays that drop off. This table never does:
 * it is the permanent record used to check Flow's model. Snapshots stop updating once the game starts.
 */
export const playHistory = sqliteTable(
  "play_history",
  {
    playId: text("play_id").primaryKey(),
    date: text("date").notNull(),
    gameId: text("game_id").notNull(),
    league: text("league").notNull(),
    kind: text("kind").notNull(),
    subject: text("subject").notNull(),
    subjectId: text("subject_id"),
    team: text("team"),
    stat: text("stat"),
    side: text("side").notNull(),
    line: real("line"),
    lineSource: text("line_source").notNull(),
    startTime: text("start_time").notNull(),
    signal: integer("signal"),
    model: real("model"), // Flow's form-based rate, 0..1
    chance: real("chance"), // props: chance from the player's whole season; null on plays saved before Dec 21 2026
    estimate: real("estimate"), // Flow's chance at the price, 0..1
    value: real("value"), // bet value, percentage points
    odds: integer("odds"), // the price Flow judged, American
    book: text("book"),
    bookTitle: text("book_title"),
    priceOrigin: text("price_origin"), // api | manual
    // the same line at every book the scan saw, to test whether shopping for price pays (null before Dec 22 2026)
    bestOdds: integer("best_odds"),
    bestBook: text("best_book"),
    othersImplied: real("others_implied"), // average implied chance at the other books, 0..1
    bookCount: integer("book_count"),
    quality: integer("quality").notNull(),
    watchCount: integer("watch_count").notNull().default(0),
    origin: text("origin").notNull(), // scan | manual
    modelVersion: text("model_version").notNull(),
    // false when a later pre-game scan dropped it from the board; the record counts on-board plays only
    onBoard: integer("on_board", { mode: "boolean" }).notNull().default(true),
    firstSeenAt: text("first_seen_at").notNull(),
    snapshotAt: text("snapshot_at").notNull(),
    ...closeColumns(),
    ...gradeColumns(),
  },
  (t) => [index("play_history_date").on(t.date), index("play_history_game").on(t.gameId)],
);

/**
 * Bets you placed. Snapshot of the play and Flow's numbers when you logged it, plus the price you got.
 * A pick can exist without a Flow play (a bet you found yourself), so it doesn't depend on `plays`.
 */
export const picks = sqliteTable(
  "picks",
  {
    id: text("id").primaryKey(),
    playId: text("play_id"), // the Flow play this came from, if any
    date: text("date").notNull(),
    league: text("league").notNull(),
    gameId: text("game_id"),
    startTime: text("start_time"),
    kind: text("kind").notNull(),
    subject: text("subject").notNull(),
    subjectId: text("subject_id"),
    team: text("team"),
    stat: text("stat"),
    side: text("side").notNull(),
    line: real("line"),
    odds: integer("odds"), // the price you got, American. null = you didn't record it
    book: text("book"),
    // you | flow | close (see record/pickPrices). null with no odds = still waiting for a price
    priceFrom: text("price_from").$type<"you" | "flow" | "close">(),
    // Flow's numbers when you logged it (null when Flow had no play for this market)
    signal: integer("signal"),
    model: real("model"),
    estimate: real("estimate"),
    value: real("value"),
    modelVersion: text("model_version"),
    // the board line Flow's numbers came from; differs from `line` when Flow redid the math at your alt line
    flowLine: real("flow_line"),
    source: text("source").notNull(), // board | manual | import
    note: text("note"),
    /** legs of one parlay share this id; the record counts them as one bet */
    parlay: text("parlay"),
    ...closeColumns(),
    ...gradeColumns(),
    gradedBy: text("graded_by"), // flow | you
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [index("picks_date").on(t.date), uniqueIndex("picks_play").on(t.playId)],
);

export const results = sqliteTable("results", {
  playId: text("play_id").primaryKey(),
  value: real("value"),
  won: integer("won", { mode: "boolean" }),
  push: integer("push", { mode: "boolean" }).notNull().default(false),
  settledAt: text("settled_at").notNull().$defaultFn(now),
});

export const scans = sqliteTable("scans", {
  id: text("id").primaryKey(),
  date: text("date").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  status: text("status").notNull(), // running | done | failed
  steps: json<{ at: string; text: string; level: "info" | "warn" | "error" }[]>("steps")
    .notNull()
    .$defaultFn(() => []),
  oddsCreditsRemaining: integer("odds_credits_remaining"),
  playCount: integer("play_count"),
});

export const leftOff = sqliteTable("left_off", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  market: text("market").notNull(),
  reason: text("reason").notNull(),
  scanId: text("scan_id"),
});

/**
 * Every market a scan looked at and didn't put on the board, with the step that removed it and why.
 * Nothing leaves the board silently: the daily check reads this to flag good plays that got cut.
 */
export const scanDrops = sqliteTable(
  "scan_drops",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    scanId: text("scan_id").notNull(),
    date: text("date").notNull(),
    /** where it was removed: odds | roster | match | line | data | out | thin | rating | signal | rescan */
    stage: text("stage").notNull(),
    /** short machine code, e.g. lumpy, below-min, few-games, small-role, no-player, under-55 */
    code: text("code").notNull(),
    reason: text("reason").notNull(),
    market: text("market").notNull(),
    league: text("league"),
    gameId: text("game_id"),
    subject: text("subject"),
    stat: text("stat"),
    side: text("side"),
    line: real("line"),
    signal: integer("signal"),
    /** times the market's side cleared its line in the player's last 10 games, when known */
    last10Hits: integer("last10_hits"),
    last10Games: integer("last10_games"),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("scan_drops_date").on(t.date, t.stage), index("scan_drops_scan").on(t.scanId)],
);

/**
 * One row per background job run (nightly grading, closing prices run from the Mac's scheduler).
 * A `running` row doubles as a lock so two runs never grade at the same time.
 */
export const jobRuns = sqliteTable(
  "job_runs",
  {
    id: text("id").primaryKey(),
    job: text("job").notNull(), // grade | close
    trigger: text("trigger").notNull(), // schedule | manual | app
    startedAt: text("started_at").notNull(),
    finishedAt: text("finished_at"),
    status: text("status").notNull(), // running | ok | partial | failed | skipped
    summary: json<Record<string, unknown>>("summary"),
    error: text("error"),
  },
  (t) => [index("job_runs_job_started").on(t.job, t.startedAt)],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type GameRow = typeof games.$inferSelect;
export type PlayRow = typeof plays.$inferSelect;
export type NewPlay = typeof plays.$inferInsert;
export type PriceRow = typeof prices.$inferSelect;
export type SourceRow = typeof sources.$inferSelect;
export type ScanRow = typeof scans.$inferSelect;
export type HistoryRow = typeof playHistory.$inferSelect;
export type NewHistory = typeof playHistory.$inferInsert;
export type PickRow = typeof picks.$inferSelect;
export type JobRunRow = typeof jobRuns.$inferSelect;
export type DropRow = typeof scanDrops.$inferSelect;
export type NewDrop = typeof scanDrops.$inferInsert;
export type NewPick = typeof picks.$inferInsert;

/**
 * Video game overall ratings (NBA 2K, Madden, EA NHL), refreshed from free public pages a few times a week.
 * Shown next to a player's name for reference only; never used in Flow's numbers.
 */
export const gameRatings = sqliteTable(
  "game_ratings",
  {
    league: text("league").notNull(),
    /** name with spaces and punctuation removed, for matching (see nameKey in @flow/data) */
    nameKey: text("name_key").notNull(),
    name: text("name").notNull(),
    team: text("team").notNull().default(""),
    position: text("position"),
    overall: integer("overall").notNull(),
    game: text("game").notNull(),
    source: text("source").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.league, t.source, t.nameKey, t.team] })],
);
export type GameRatingRow = typeof gameRatings.$inferSelect;

/** Betting claims Flow has tested or wants to test. `body` holds what the page shows: verdict line, proof, evidence. */
export const research = sqliteTable("research", {
  id: text("id").primaryKey(),
  claim: text("claim").notNull(),
  sport: text("sport").notNull(),
  verdict: text("verdict").$type<ResearchVerdict>().notNull(),
  started: text("started").notNull(),
  body: json<ResearchBody>("body").notNull(),
  // file = loaded from a research file, app = a claim typed on the page
  origin: text("origin").$type<"file" | "app">().notNull(),
  createdAt: text("created_at").notNull().$defaultFn(now),
  updatedAt: text("updated_at").notNull().$defaultFn(now),
});

export const researchUpdates = sqliteTable(
  "research_updates",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    researchId: text("research_id")
      .notNull()
      .references(() => research.id, { onDelete: "cascade" }),
    date: text("date").notNull(),
    who: text("who").$type<"you" | "flow">().notNull(),
    text: text("text").notNull(),
    key: integer("key", { mode: "boolean" }).notNull().default(false),
    // reloading a research file replaces its own updates and leaves notes typed on the page alone
    origin: text("origin").$type<"file" | "app">().notNull(),
    createdAt: text("created_at").notNull().$defaultFn(now),
  },
  (t) => [index("research_updates_research").on(t.researchId)],
);

/** Paper bets that count toward a running test. Results come from `play_history`, so nightly grading moves the test. */
export const researchBets = sqliteTable(
  "research_bets",
  {
    researchId: text("research_id")
      .notNull()
      .references(() => research.id, { onDelete: "cascade" }),
    playId: text("play_id").notNull(),
    odds: integer("odds"), // American, frozen when the bet was logged
    loggedAt: text("logged_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.researchId, t.playId] })],
);

/**
 * The climb's log: parlays, level changes and balance corrections, in one table because their order matters.
 * The balance and level are never stored; `climbFrom` in core works them out. Money is in whole cents.
 */
export const climbLog = sqliteTable(
  "climb_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    type: text("type").$type<ClimbEntry["type"]>().notNull(),
    date: text("date").notNull(),
    // bets
    stake: integer("stake"),
    pays: integer("pays"),
    result: text("result").$type<ClimbResult>(),
    legs: json<string[]>("legs"),
    note: text("note"),
    // level changes: the level being left
    level: integer("level"),
    // cash = money taken out, adjust = the correction, up or down
    amount: integer("amount"),
    createdAt: text("created_at").notNull().$defaultFn(now),
    updatedAt: text("updated_at").notNull().$defaultFn(now),
  },
  (t) => [
    index("climb_log_date").on(t.date),
    check(
      "climb_log_shape",
      sql`case ${t.type}
        when 'bet' then ${t.stake} > 0 and ${t.pays} is not null and ${t.result} in ('open', 'won', 'lost') and ${t.legs} is not null
        when 'cash' then ${t.level} is not null and ${t.amount} is not null
        when 'drop' then ${t.level} is not null
        when 'adjust' then ${t.amount} is not null
        else 0 end`,
    ),
  ],
);
export type ClimbRow = typeof climbLog.$inferSelect;
