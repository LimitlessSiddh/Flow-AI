import {
  betValue,
  chanceAtLine,
  flowEstimate,
  MODEL_VERSION,
  parseOdds,
  type League,
  type PickInput,
} from "@flow/core";
import { findByName, normName, type Game, type LeagueSource, type Player } from "@flow/data";
import {
  and,
  eq,
  games as gamesT,
  isNull,
  picks as picksT,
  plays as playsT,
  userState,
  type Db,
  type GameRow,
  type NewPick,
  type PickRow,
  type PlayRow,
} from "@flow/db";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getPlay, type BoardOptions } from "../board.js";
import { atMyBook } from "../books.js";
import { MANUAL_BOOK, pickMarketId, playId as makePlayId } from "../ids.js";
import { savedPrice, type PriceFrom } from "./pickPrices.js";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const OutcomeSchema = z.enum(["win", "loss", "push", "void"]);

/** What a typed-in pick must look like, from the API or an import file. */
export const PickInputSchema = z.object({
  date: IsoDate,
  league: z.enum(["NBA", "NFL", "NHL"]),
  kind: z.enum(["prop", "moneyline", "spread", "total"]),
  subject: z.string().trim().min(2, "Type the player or team").max(80),
  stat: z.string().max(20).nullish(),
  side: z.enum(["Over", "Under"]).nullish(),
  line: z.number().min(-100).max(1000).nullish(),
  // a number in a file (2.10 or -115) is read the same as typed text
  odds: z
    .union([z.string().max(12), z.number()])
    .nullish()
    .transform((x) => (x == null ? x : String(x))),
  outcome: OutcomeSchema.nullish(),
  note: z.string().max(280).nullish(),
  /** the book the price came from, as Flow names books ("betmgm_ca_on"); Betway when left out */
  book: z.string().trim().min(2).max(40).nullish(),
  /** legs of one parlay share an id, so the record counts the parlay once */
  parlay: z.string().trim().min(1).max(40).nullish(),
});

export const PickPatchSchema = z
  .object({
    odds: z.string().max(12).nullable(),
    line: z.number().min(-100).max(1000).nullable(),
    outcome: OutcomeSchema.nullable(),
    note: z.string().max(280).nullable(),
  })
  .partial();

/** A pick Flow couldn't log, with a reason you can act on. */
export class PickError extends Error {}

/**
 * Log the bet you placed on a play from the board. Snapshots the play, Flow's numbers and the price
 * Flow had (your Betway price if you typed one). Logging the same play again refreshes the snapshot
 * unless it's already graded. A price you typed on the pick stays, and a price is never swapped for a blank.
 */
export function pickFromPlay(db: Db, playId: string, o: BoardOptions, now = new Date()): PickRow {
  const seen = getPlay(db, playId, o);
  if (!seen) throw new PickError("That play isn't on the board anymore.");
  const p = atMyBook(db, seen, o); // log the price the board showed you
  const play = db.select().from(playsT).where(eq(playsT.id, playId)).get()!;
  const game = db.select().from(gamesT).where(eq(gamesT.id, p.gameId)).get();
  const existing = db.select().from(picksT).where(eq(picksT.playId, playId)).get();
  if (existing?.outcome) return existing;
  const at = now.toISOString();
  const shown =
    p.price && p.price.line === p.line
      ? { odds: p.price.odds, book: p.price.book, from: "flow" as const }
      : savedPrice(db, { market: playId, line: p.line, startTime: game?.startTime ?? null }, o.bookOrder);
  const keep =
    existing && (existing.odds != null || existing.priceFrom) && (!isFlowPrice(existing) || !shown);
  const line = keep ? existing.line : p.line;
  const price = keep ? priceOf(existing) : shown;
  const row: NewPick = {
    id: existing?.id ?? randomUUID(),
    playId,
    date: p.date,
    league: p.league,
    gameId: p.gameId,
    startTime: game?.startTime ?? null,
    kind: p.kind,
    subject: p.subject,
    subjectId: play.subjectId,
    team: p.team,
    stat: p.stat,
    side: p.side,
    line,
    ...priceColumns(price),
    ...flowNumbers(play, line, price?.odds ?? null),
    source: existing?.source ?? "board",
    note: existing?.note ?? null,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
  };
  db.insert(picksT).values(row).onConflictDoUpdate({ target: picksT.id, set: row }).run();
  return db.select().from(picksT).where(eq(picksT.id, row.id!)).get()!;
}

/**
 * Log your final list as picks: every play you starred and kept for that day.
 * Plays already logged keep their pick untouched (any price or line you typed in My record stays).
 */
export function logFinalList(db: Db, date: string, o: BoardOptions, now = new Date()) {
  const kept = db
    .select({ id: userState.playId, stagedAt: userState.stagedAt })
    .from(userState)
    .innerJoin(playsT, eq(playsT.id, userState.playId))
    .where(and(eq(playsT.date, date), eq(userState.saved, true), eq(userState.stage, "list")))
    .all()
    .sort((a, b) => (a.stagedAt ?? "").localeCompare(b.stagedAt ?? ""));
  // A play already in My record keeps its pick as is: saving again must not wipe a price or line you typed there.
  const picks = kept.map(
    (k) =>
      db.select({ id: picksT.id }).from(picksT).where(eq(picksT.playId, k.id)).get() ?? {
        id: pickFromPlay(db, k.id, o, now).id,
        added: true,
      },
  );
  const added = picks.filter((p) => "added" in p).length;
  return { logged: added, already: picks.length - added, picks: picks.map((p) => p.id) };
}

/**
 * Log a bet you typed in yourself: one Flow didn't list, or one from a past day.
 * Flow finds the game (and the player, for props). If it had a play on the same market, the pick is linked
 * to it and gets Flow's numbers at your price; on another line, Flow redoes its chance at your line. With an outcome, the pick counts as graded by you.
 */
export async function logPick(
  db: Db,
  sources: Record<League, LeagueSource>,
  input: PickInput,
  o: BoardOptions,
  now = new Date(),
  source: "manual" | "import" = "manual",
): Promise<PickRow> {
  const league = input.league as League;
  const src = sources[league];
  if (!src) throw new PickError(`Flow doesn't cover ${input.league}.`);
  const odds = input.odds ? parseOdds(input.odds) : null;
  if (input.odds && odds == null)
    throw new PickError(`Couldn't read the price "${input.odds}". Type -115, +105 or 1.87.`);
  if (input.kind !== "moneyline" && input.line == null) throw new PickError("Add the line, e.g. 8.5.");

  const games = await gamesOn(db, src, input.date, league);
  if (!games.length) throw new PickError(`No ${league} games found on ${input.date}.`);

  let game: GameRow;
  let subject: string;
  let side: string;
  let team: string | null = null;
  let subjectId: string | null = null;
  let stat: string | null = null;
  if (input.kind === "prop") {
    if (!input.stat) throw new PickError("Pick the stat, e.g. points.");
    const found = await findPlayer(src, games, input.subject);
    if (!found)
      throw new PickError(`Couldn't find ${input.subject} on a ${league} team playing on ${input.date}.`);
    game = found.game;
    subject = found.player.name;
    subjectId = found.player.id;
    team = found.player.team;
    stat = input.stat;
    side = input.side === "Under" ? "Under" : "Over";
  } else {
    const found = findTeam(games, input.subject);
    game = found.game;
    if (input.kind === "total") {
      subject = `${game.away.code} @ ${game.home.code}`;
      side = input.side === "Under" ? "Under" : "Over";
      // a period total ("1Q", "1H") keeps its period; grading leaves it for you (full-game score only)
      stat = input.stat?.trim() || null;
    } else {
      subject = found.code;
      side = found.code;
      team = found.code;
    }
  }
  const line = input.kind === "moneyline" ? null : (input.line ?? null);
  const id = makePlayId({
    date: input.date,
    league,
    kind: input.kind,
    subject: input.kind === "total" ? game.id : subject,
    stat,
    side,
  });
  const play = db.select().from(playsT).where(eq(playsT.id, id)).get();
  // The same bet (market, side and line) logged again updates that pick instead of adding a copy.
  // Another line on the same market is a second pick; only one pick can link to Flow's play.
  const existing = db
    .select()
    .from(picksT)
    .where(and(eq(picksT.date, input.date), eq(picksT.league, league), eq(picksT.kind, input.kind)))
    .all()
    .find((p) => p.subject === subject && p.side === side && p.stat === stat && p.line === line);
  const linked = db.select({ id: picksT.id }).from(picksT).where(eq(picksT.playId, id)).get();
  const linkPlay = play && (!linked || linked.id === existing?.id);
  // No price typed: keep the one already logged, else the price Flow had for the same line.
  let price: PickPrice | null =
    odds != null
      ? { odds, book: input.book ?? MANUAL_BOOK, from: "you" }
      : existing
        ? priceOf(existing)
        : null;
  if (!price && play && play.line === line) {
    const detail = getPlay(db, id, o);
    const p = detail && atMyBook(db, detail, o).price;
    if (p && p.line === line) price = { odds: p.odds, book: p.book, from: "flow" };
  }
  price ??= savedPrice(db, { market: id, line, startTime: game.startTime }, o.bookOrder);
  const at = now.toISOString();
  // Logging the same bet again without a result keeps the grade it already has.
  const graded = input.outcome
    ? { outcome: input.outcome, gradedBy: "you", gradedAt: at, resultValue: null }
    : existing?.outcome
      ? {
          outcome: existing.outcome,
          gradedBy: existing.gradedBy,
          gradedAt: existing.gradedAt,
          resultValue: existing.resultValue,
        }
      : { outcome: null, gradedBy: null, gradedAt: null, resultValue: null };
  const row: NewPick = {
    id: existing?.id ?? randomUUID(),
    playId: linkPlay ? id : null,
    date: input.date,
    league,
    gameId: game.id,
    startTime: game.startTime,
    kind: input.kind,
    subject,
    subjectId,
    team,
    stat,
    side,
    line,
    ...priceColumns(price),
    // a second line on the same market isn't linked, but Flow's numbers still come from that play
    ...flowNumbers(play, line, price?.odds ?? null),
    source: existing?.source ?? source,
    note: input.note?.trim() || null,
    parlay: input.parlay ?? existing?.parlay ?? null,
    ...graded,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
  };
  db.insert(picksT).values(row).onConflictDoUpdate({ target: picksT.id, set: row }).run();
  return db.select().from(picksT).where(eq(picksT.id, row.id!)).get()!;
}

export type PickPatch = z.infer<typeof PickPatchSchema>;

/** Fix a pick: the price you got, the line, or the result. outcome null hands grading back to Flow. */
export function updatePick(db: Db, id: string, patch: PickPatch, now = new Date()): PickRow {
  const cur = db.select().from(picksT).where(eq(picksT.id, id)).get();
  if (!cur) throw new PickError("Pick not found.");
  const at = now.toISOString();
  const next: Partial<NewPick> = { updatedAt: at };
  if (patch.odds !== undefined) {
    const odds = patch.odds ? parseOdds(patch.odds) : null;
    if (patch.odds && odds == null) throw new PickError(`Couldn't read the price "${patch.odds}".`);
    // the edit form sends the price back with every save; only a real change makes it yours
    if (odds !== cur.odds) {
      next.odds = odds;
      next.book = odds != null ? MANUAL_BOOK : null;
      next.priceFrom = "you";
    }
  }
  if (patch.line !== undefined && cur.kind !== "moneyline") next.line = patch.line;
  if (patch.note !== undefined) next.note = patch.note?.trim() || null;
  if (patch.outcome !== undefined) {
    Object.assign(
      next,
      patch.outcome
        ? { outcome: patch.outcome, gradedBy: "you", gradedAt: at }
        : { outcome: null, gradedBy: null, gradedAt: null, resultValue: null },
    );
  }
  if (next.odds !== undefined || next.line !== undefined) {
    const play = boardPlayFor(db, cur);
    const line = next.line !== undefined ? next.line : cur.line;
    const odds = next.odds !== undefined ? next.odds : cur.odds;
    // without the play (it can leave the board), keep the stored model and recompute at the new price
    Object.assign(next, play ? flowNumbers(play, line, odds) : flowNumbersFromModel(cur, line, odds));
  }
  db.update(picksT).set(next).where(eq(picksT.id, id)).run();
  return db.select().from(picksT).where(eq(picksT.id, id)).get()!;
}

export function deletePick(db: Db, id: string): boolean {
  const cur = db.select().from(picksT).where(eq(picksT.id, id)).get();
  if (!cur) return false;
  db.delete(picksT).where(eq(picksT.id, id)).run();
  return true;
}

/** Before picks existed, "Track result" set a flag. Turn each tracked play into a pick, once. */
export function migrateTrackedPlays(db: Db, o: BoardOptions, now = new Date()): number {
  const tracked = db.select().from(userState).where(eq(userState.tracked, true)).all();
  let n = 0;
  for (const t of tracked) {
    const hasPick = db.select({ id: picksT.id }).from(picksT).where(eq(picksT.playId, t.playId)).get();
    const hasPlay = db.select({ id: playsT.id }).from(playsT).where(eq(playsT.id, t.playId)).get();
    if (!hasPick && hasPlay) {
      pickFromPlay(db, t.playId, o, now);
      n++;
    }
    db.update(userState).set({ tracked: false }).where(eq(userState.playId, t.playId)).run();
  }
  return n;
}

/** A pick's price. `odds: null` from `you` = you cleared it, so Flow leaves it blank. */
interface PickPrice {
  odds: number | null;
  book: string | null;
  from: PriceFrom | null;
}

const isFlowPrice = (p: PickRow) => p.priceFrom === "flow" || p.priceFrom === "close";

/** The price already on a pick, or null when it's still waiting for one. */
const priceOf = (p: PickRow): PickPrice | null =>
  p.odds == null && !p.priceFrom ? null : { odds: p.odds, book: p.book, from: p.priceFrom };

const priceColumns = (p: PickPrice | null) => ({
  odds: p?.odds ?? null,
  book: p?.book ?? null,
  priceFrom: p?.from ?? null,
});

/**
 * Flow's numbers for a pick. On the board's line they're the board's; on another line (a safer alt, say)
 * Flow redoes its chance and signal at your line from the play's stored form. All math is in @flow/core.
 */
function flowNumbers(play: PlayRow | undefined, line: number | null, odds: number | null) {
  const empty = {
    signal: null,
    model: null,
    estimate: null,
    value: null,
    modelVersion: null,
    flowLine: null,
  };
  if (!play) return empty;
  let signal = play.signal;
  let model = play.model;
  if (play.kind !== "moneyline" && play.line !== line) {
    const alt = line == null ? null : chanceAtLine(boardForm(play), line, play.signal);
    if (!alt) return empty;
    ({ signal, model } = alt);
  }
  return {
    signal,
    model,
    estimate: flowEstimate(model, odds),
    value: betValue(model, odds),
    modelVersion: MODEL_VERSION,
    flowLine: play.line,
  };
}

function boardForm(play: PlayRow) {
  return {
    league: play.league as League,
    kind: play.kind as "prop" | "moneyline" | "spread" | "total",
    side: play.side,
    line: play.line,
    model: play.model,
    log: play.log,
    seasonGames: play.seasonGames,
    seasonAvg: play.seasonAvg,
    seasonRate: play.seasonRate,
  };
}

/** The board play for a pick's market: the linked one, else the play for the same market that day. */
function boardPlayFor(db: Db, pick: PickRow): PlayRow | undefined {
  return db
    .select()
    .from(playsT)
    .where(eq(playsT.id, pickMarketId(pick)))
    .get();
}

function flowNumbersFromModel(cur: PickRow, line: number | null, odds: number | null) {
  if (cur.model == null || line !== cur.line) return { estimate: null, value: null };
  return { estimate: flowEstimate(cur.model, odds), value: betValue(cur.model, odds) };
}

/**
 * Fill in Flow's numbers on picks that have none, from the board play for the same market (any line).
 * Picks Flow never had a play for stay empty. Returns how many picks got numbers.
 */
export function fillPickChances(db: Db, now = new Date()): { filled: number; missing: number } {
  const blank = db.select().from(picksT).where(isNull(picksT.model)).all();
  let filled = 0;
  for (const p of blank) {
    const play = boardPlayFor(db, p);
    const nums = flowNumbers(play, p.line, p.odds);
    if (nums.model == null && nums.signal == null) continue;
    db.update(picksT)
      // a signal typed in at import (the board's) stays; Flow fills the chance around it
      .set({ ...nums, signal: p.signal ?? nums.signal, updatedAt: now.toISOString() })
      .where(eq(picksT.id, p.id))
      .run();
    filled++;
  }
  return { filled, missing: blank.length - filled };
}

async function gamesOn(db: Db, src: LeagueSource, date: string, league: League): Promise<GameRow[]> {
  const stored = db
    .select()
    .from(gamesT)
    .where(and(eq(gamesT.date, date), eq(gamesT.league, league)))
    .all();
  if (stored.length) return stored;
  let fetched: Game[];
  try {
    fetched = await src.games(date);
  } catch {
    throw new PickError(
      `Couldn't load the ${league} schedule for ${date}. Check your internet and try again.`,
    );
  }
  for (const g of fetched) {
    const row = { ...g, homeScore: g.homeScore ?? null, awayScore: g.awayScore ?? null };
    db.insert(gamesT).values(row).onConflictDoUpdate({ target: gamesT.id, set: row }).run();
  }
  return db
    .select()
    .from(gamesT)
    .where(and(eq(gamesT.date, date), eq(gamesT.league, league)))
    .all();
}

/** "Knicks", "NYK" or "New York Knicks" → that team's game. */
export function findTeam(games: GameRow[], text: string): { game: GameRow; code: string } {
  const q = normName(text);
  const teams = games.flatMap((game) => [
    { game, t: game.home },
    { game, t: game.away },
  ]);
  const exact = teams.filter(({ t }) => t.code.toLowerCase() === q || normName(t.name) === q);
  const words = (s: string) => ` ${normName(s)} `;
  const loose = exact.length ? exact : teams.filter(({ t }) => words(t.name).includes(` ${q} `));
  if (loose.length === 1) return { game: loose[0]!.game, code: loose[0]!.t.code };
  if (loose.length > 1)
    throw new PickError(`"${text}" matches ${loose.map((x) => x.t.name).join(" and ")}. Use the team code.`);
  throw new PickError(`No team called "${text}" played that day.`);
}

async function findPlayer(
  src: LeagueSource,
  games: GameRow[],
  name: string,
): Promise<{ game: GameRow; player: Player } | null> {
  for (const game of games) {
    const roster = [
      ...(await src.roster(game.home).catch(() => [])),
      ...(await src.roster(game.away).catch(() => [])),
    ];
    const player = findByName(roster, name);
    if (player) return { game, player };
  }
  return null;
}

/**
 * Log a batch of picks from a file: `{ "picks": [ ... ] }` or a bare list, each shaped like PickInputSchema.
 * Each pick is logged on its own, so one bad row doesn't stop the rest.
 */
export async function importPicks(
  db: Db,
  sources: Record<League, LeagueSource>,
  raw: unknown,
  o: BoardOptions,
  now = new Date(),
): Promise<{ logged: PickRow[]; errors: string[] }> {
  const list = Array.isArray(raw) ? raw : z.object({ picks: z.array(z.unknown()) }).parse(raw).picks;
  const logged: PickRow[] = [];
  const errors: string[] = [];
  for (const [i, item] of list.entries()) {
    const parsed = PickInputSchema.safeParse(item);
    if (!parsed.success) {
      errors.push(`Pick ${i + 1}: ${parsed.error.issues[0]?.message ?? "not a pick"}`);
      continue;
    }
    try {
      logged.push(await logPick(db, sources, parsed.data, o, now, "import"));
    } catch (e) {
      errors.push(`Pick ${i + 1} (${parsed.data.subject}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { logged, errors };
}
