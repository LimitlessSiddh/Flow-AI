import {
  beatsPrice,
  betValue,
  evidenceQuality,
  formatOdds,
  impliedFromAmerican,
  LEAGUES,
  OUT_AFTER_MISSED,
  propCreditBudget,
  tier,
  watchReasons,
  type League,
} from "@flow/core";
import {
  espnInjuries,
  fetchRatings,
  findByName,
  findInjury,
  leagueSources,
  sameTeam,
  mapLimit,
  OddsApi,
  ruledOut,
  setCacheDir,
  STAT_LABEL,
  type Game,
  type Injury,
  type LeagueSource,
  type Player,
  type PlayerGame,
  type Quote,
  type StatKey,
  type TeamGameResult,
  type TeamRef,
} from "@flow/data";
import {
  and,
  eq,
  games as gamesT,
  inArray,
  isNotNull,
  leftOff,
  or,
  picks as picksT,
  plays as playsT,
  prices as pricesT,
  scans,
  sources as sourcesT,
  userState,
  type Db,
  type NewPlay,
} from "@flow/db";
import { randomUUID } from "node:crypto";
import {
  CREDIT_HOLD_TEXT,
  creditHold,
  creditMonth,
  creditsLeft,
  lastSeenCredits,
  LOW_CREDITS,
  markScanBought,
  mayBuyGameLines,
} from "./credits.js";
import {
  marketLabel,
  missedInARow,
  propEvidence,
  score,
  teamEvidence,
  toPlayRow,
  type Evidence,
  type Market,
  type Scored,
} from "./analyze.js";
import { describeChecked, reapplyBookChecks } from "./books.js";
import type { Config } from "./config.js";
import { ratingRuleStatus, refreshRatings, type RatingsFetcher } from "./ratings.js";
import { espnClosingLines, espnGameLines } from "./espnOdds.js";
import { espnProps } from "./espnProps.js";
import { estimatedMarkets, pricedKey } from "./estimate.js";
import { last10, saveDrops, type Drop } from "./drops.js";
import { MANUAL_BOOK } from "./ids.js";
import { minutesOld, pickPrice } from "./prices.js";
import { freePropsForDate } from "./propPrices.js";
import { fillPickPrices } from "./record/pickPrices.js";
import { snapshotDate } from "./record/history.js";
import { makeProvider } from "./research/cli.js";
import type { ResearchProvider } from "./research/types.js";

export interface ScanDeps {
  sources: Record<League, LeagueSource>;
  odds: OddsApi | null;
  espnLines: typeof espnGameLines;
  /** Closing game lines ESPN still has after a game, free. Left out in tests. */
  espnCloses?: typeof espnClosingLines;
  research: ResearchProvider | null;
  now: () => Date;
  /** Video game ratings (2K, Madden, NHL). Left out in tests. */
  ratings?: RatingsFetcher;
  /** ESPN's free injury list. Left out in tests. */
  injuries?: (lg: League) => Promise<Injury[]>;
  /** DraftKings prop prices from ESPN, free. Left out in tests. */
  espnProps?: typeof espnProps;
}

export function defaultDeps(cfg: Config): ScanDeps {
  setCacheDir(cfg.cacheDir);
  return {
    sources: leagueSources(cfg.timezone),
    odds: cfg.oddsApiKey ? new OddsApi(cfg.oddsApiKey, cfg.bookmakers) : null,
    espnLines: espnGameLines,
    espnCloses: espnClosingLines,
    research: makeProvider(cfg.researchProvider),
    now: () => new Date(),
    ratings: (lg) => fetchRatings(lg),
    injuries: espnInjuries,
    espnProps,
  };
}

/** Props asked for per game when spending Odds API credits. One credit each. */
export const DEFAULT_PROP_STATS: Record<League, StatKey[]> = {
  NBA: ["points"],
  NFL: ["recYds", "rushYds", "anytimeTd"],
  NHL: ["shots"],
};

export const MIN_SIGNAL_TO_SHOW = 55;

/** Props judged on price instead of the Signal cutoff when a book prices them (see beatsPrice). */
export const PRICE_SHOW_STATS: StatKey[] = ["anytimeTd"];

type Step = (text: string, level?: "info" | "warn" | "error") => void;

/**
 * Why a scan fails when no league's schedule loads (usually no internet yet, e.g. right after the Mac wakes).
 * Such a scan saves nothing and spends no odds credits, so the catch-up job may safely try again.
 */
export const NO_SCHEDULES = "No schedules loaded (no internet?)";

export async function runScan(
  db: Db,
  cfg: Config,
  date: string,
  deps: ScanDeps = defaultDeps(cfg),
  opts: { research?: boolean; leagues?: League[] } = {},
): Promise<string> {
  const scanId = randomUUID();
  const steps: { at: string; text: string; level: "info" | "warn" | "error" }[] = [];
  db.insert(scans)
    .values({ id: scanId, date, startedAt: deps.now().toISOString(), status: "running", steps })
    .run();
  const step: Step = (text, level = "info") => {
    steps.push({ at: deps.now().toISOString(), text, level });
    db.update(scans)
      .set({ steps: [...steps] })
      .where(eq(scans.id, scanId))
      .run();
  };

  // Every market that doesn't reach the board, and why. Saved with the board (scan_drops).
  const drops: Drop[] = [];
  try {
    const leagues = opts.leagues ?? [...LEAGUES];
    // Video game ratings refresh in the background every few days; they never hold up or fail a scan.
    const ratingsJob = deps.ratings
      ? refreshRatings(db, deps.ratings, { leagues, now: deps.now }).catch(() => [])
      : Promise.resolve([]);
    // 1. Slate
    const slate: Game[] = [];
    let failedLeagues = 0;
    for (const lg of leagues) {
      try {
        const g = await deps.sources[lg].games(date);
        slate.push(...g);
        step(`${lg}: ${g.length} game${g.length === 1 ? "" : "s"}`);
      } catch (e) {
        step(`${lg}: couldn't load the schedule (${msg(e)})`, "warn");
        failedLeagues++;
      }
    }
    // Every schedule failed: stop before anything is saved, so an offline scan can't leave an empty board.
    if (leagues.length && failedLeagues === leagues.length) throw new Error(NO_SCHEDULES);
    for (const g of slate) {
      const row = {
        ...g,
        homeScore: g.homeScore ?? null,
        awayScore: g.awayScore ?? null,
        updatedAt: deps.now().toISOString(),
      };
      db.insert(gamesT).values(row).onConflictDoUpdate({ target: gamesT.id, set: row }).run();
    }
    const upcoming = slate.filter((g) => g.status === "scheduled");
    // Loads while prices do. A league whose list fails is left out, and the scan goes on without it.
    const injuryJob = loadInjuries(deps, [...new Set(upcoming.map((g) => g.league as League))], step);

    // 2. Prices
    const quotes: Quote[] = [];
    const odds = deps.odds;
    const hold = odds ? creditHold(db, cfg, deps.now()) : null;
    const buy =
      !!odds && !hold && mayBuyGameLines(db, cfg, deps.now(), new Set(upcoming.map((g) => g.league)).size);
    // What earlier scans today paid for. A rescan reuses it wherever it doesn't buy a fresh price.
    const earlier = savedQuotes(db, date, upcoming);
    if (hold) step(CREDIT_HOLD_TEXT[hold]);
    else if (odds && !buy)
      step(
        "Kept the remaining Odds API credits for the month's morning scans, so this rescan reuses today's prices",
      );
    for (const lg of leagues) {
      const lgGames = upcoming.filter((g) => g.league === lg);
      if (!lgGames.length) continue;
      let gotLines = false;
      if (odds && buy) {
        try {
          const q = await odds.gameLines(lg, lgGames);
          quotes.push(...q);
          gotLines = q.length > 0;
          step(`${lg}: ${q.length} game-line prices from The Odds API`);
          // A game the Odds API lists under another name gets no prices at all. Say so.
          const priced = new Set(q.map((x) => x.gameId));
          const missing = q.length ? lgGames.filter((g) => !priced.has(g.id)) : [];
          for (const g of missing)
            drops.push({
              stage: "odds",
              code: "no-game-lines",
              reason: "The Odds API had no prices for this game (or listed it under other team names).",
              market: `${g.away.code} @ ${g.home.code} · game lines`,
              league: lg,
              gameId: g.id,
            });
          if (missing.length)
            step(
              `${lg}: no Odds API prices for ${missing.map((g) => `${g.away.code} @ ${g.home.code}`).join(", ")}`,
              "warn",
            );
        } catch (e) {
          step(`${lg}: The Odds API failed (${msg(e)})`, "warn");
        }
      }
      if (!gotLines) {
        try {
          const q = await deps.espnLines(lg, date, lgGames);
          quotes.push(...q);
          step(`${lg}: ${q.length} backup game-line prices from ESPN`);
        } catch (e) {
          step(`${lg}: ESPN odds failed (${msg(e)})`, "warn");
        }
      }
      // after ESPN's, so a fresh price from the same book wins
      if (!buy)
        quotes.push(...earlier.filter((q) => q.kind !== "prop" && lgGames.some((g) => g.id === q.gameId)));
    }
    const repriced = new Set<string>();
    if (odds && !hold) {
      try {
        const left = buy ? creditsLeft(db, odds) : lastSeenCredits(db);
        const budget =
          left == null ? 0 : propCreditBudget({ ...creditMonth(cfg, deps.now()), remaining: left });
        if (left != null)
          quotes.push(...(await propQuotes(odds, upcoming, cfg, { left, budget }, step, drops, repriced)));
      } catch (e) {
        repriced.clear();
        step(`Player props failed (${msg(e)})`, "warn");
      }
    }
    if (buy || repriced.size) markScanBought(db, deps.now());
    quotes.push(...earlier.filter((q) => q.kind === "prop" && !repriced.has(q.gameId)));
    if (!odds)
      step(
        "No ODDS_API_KEY set, so there are no player props. Add a free key, or add plays by hand.",
        "warn",
      );

    // 3. Markets and scoring
    const bookOrder = [MANUAL_BOOK, ...cfg.bookmakers];
    const markets: Option[][] = groupMarkets(quotes, upcoming, date, bookOrder);
    const ctx = new Ctx(deps.sources, date, await injuryJob);
    if (cfg.estimatedLines) {
      const priced = new Set(
        markets
          .map((g) => g[0]!.m)
          .filter((m) => m.kind === "prop" && m.stat)
          .map((m) => pricedKey(m.game.id, m.subject, m.stat!)),
      );
      try {
        const est = await estimatedMarkets(
          { roster: (lg, t) => ctx.roster(lg, t), log: (lg, p) => ctx.log(lg, p) },
          upcoming,
          date,
          priced,
        );
        markets.push(...est.groups);
        drops.push(...est.drops);
        step(`Estimated lines for ${est.groups.length} player props with no real price`);
        const roster = est.drops.filter((d) => d.stage === "roster");
        for (const r of roster) step(r.reason, "warn");
      } catch (e) {
        step(`Estimated lines failed (${msg(e)})`, "warn");
      }
    }
    // Ratings are needed for the rating rule below, so wait for the refresh here (it never fails the scan).
    for (const r of await ratingsJob) {
      if (r.status === "updated") step(`${r.league}: ${r.count} ${r.game ?? "video game"} ratings updated`);
      if (r.status === "failed") step(`${r.league}: video game ratings not updated (${r.error})`, "warn");
    }
    step(`Scoring ${markets.length} markets`);
    const evaluated: { m: Market; ev: Evidence; s: Scored; q: Quote[] }[] = [];
    const skipped: { market: string; reason: string }[] = [];
    const ruled: { market: string; reason: string }[] = [];
    let streakPasses = 0;
    const makesBoard = (e: { m: Market; s: Scored; q: Quote[] }) =>
      e.s.signal! >= MIN_SIGNAL_TO_SHOW || showsOnPrice(e.m, e.s, e.q, bookOrder);
    await mapLimit(markets, 4, async (group) => {
      const options: { m: Market; ev: Evidence; s: Scored; q: Quote[] }[] = [];
      for (const opt of group) {
        try {
          const ev = await ctx.evidence(opt.m);
          if (!ev) {
            skipped.push({ market: describe(opt.m), reason: "Couldn't match this player to a game log." });
            drops.push({
              ...dropBase(opt.m),
              stage: "match",
              code: "no-player",
              reason: "Couldn't match this player to a roster or game log.",
            });
            continue;
          }
          if (opt.m.estimated && (ev.missedGames ?? 0) >= OUT_AFTER_MISSED) {
            if (opt === group[0])
              drops.push({
                ...dropBase(opt.m),
                stage: "out",
                code: "not-playing",
                reason: `Missed the team's last ${ev.missedGames} games and no book has priced the prop.`,
              });
            continue;
          }
          if (opt.m.estimated && ev.injury && ruledOut(ev.injury, date)) {
            if (opt === group[0])
              drops.push({
                ...dropBase(opt.m),
                stage: "out",
                code: "ruled-out",
                reason: `${injuryText(ev.injury)} No book has priced the prop.`,
              });
            continue;
          }
          options.push({ m: opt.m, ev, s: score(ev), q: opt.quotes });
        } catch (e) {
          skipped.push({ market: describe(opt.m), reason: `Data source error: ${msg(e)}` });
          drops.push({
            ...dropBase(opt.m),
            stage: "data",
            code: "source-error",
            reason: `Data source error: ${msg(e)}`,
          });
        }
      }
      const scored = options.filter((o) => o.s.signal != null).sort((a, b) => b.s.signal! - a.s.signal!);
      // Rating rule: a side that breaks it can't be the play; the other side still gets its chance.
      const allowed = cfg.ratingRule
        ? scored.filter((o) => {
            const { broke, pass } = ratingRuleStatus(db, {
              league: o.m.game.league as League,
              kind: o.m.kind,
              side: o.m.side,
              subject: o.m.subject,
              teamName: teamName(o.m.game, o.m.team),
              streak: o.s.form.streak,
            });
            // Hit 4 straight beats the rating rule.
            if (pass) {
              if (makesBoard(o)) streakPasses++;
              return true;
            }
            if (broke && makesBoard(o)) {
              ruled.push({ market: describe(o.m), reason: `Rating rule. ${broke.reason}` });
              drops.push({
                ...dropBase(o.m, o),
                stage: "rating",
                code: o.m.side === "Under" ? "rating-under" : "rating-over",
                reason: `Rating rule. ${broke.reason}`,
              });
            }
            return !broke;
          })
        : scored;
      const best = allowed[0];
      if (best) evaluated.push(best);
      else if (!scored.length && options[0]) {
        skipped.push({ market: describe(options[0].m), reason: "Too few games this season to judge." });
        drops.push({
          ...dropBase(options[0].m),
          stage: "thin",
          code: "few-games",
          reason: "Too few games this season to judge.",
        });
      }
    });

    const shown = evaluated.filter(makesBoard);
    const weak = evaluated.length - shown.length;
    for (const e of evaluated)
      if (!makesBoard(e))
        drops.push({
          ...dropBase(e.m, e),
          stage: "signal",
          code: "under-55",
          reason: `Flow Signal ${e.s.signal} is under ${MIN_SIGNAL_TO_SHOW}.`,
        });
    if (weak)
      skipped.push({
        market: `${weak} more markets`,
        reason: `Flow Signal under ${MIN_SIGNAL_TO_SHOW}, so recent form doesn't point either way.`,
      });
    if (ruled.length) step(`Rating rule kept ${ruled.length} plays off the board`);
    if (streakPasses) step(`${streakPasses} plays hit 4 straight, so the rating rule let them through`);
    step(`${shown.length} plays made the board`);

    // 4. Save (rating-rule plays first, so they're never cut from the left-off list)
    saveBoard(db, date, scanId, shown, [...ruled, ...skipped], new Set(upcoming.map((g) => g.id)), drops);
    const counts = new Map<string, number>();
    for (const d of drops) counts.set(d.stage, (counts.get(d.stage) ?? 0) + 1);
    step(
      `Logged ${drops.length} markets that didn't make the board (${[...counts].map(([k, v]) => `${k} ${v}`).join(", ")})`,
    );

    // 5. Research the top plays
    if (deps.research && opts.research !== false) {
      const top = shown.sort((a, b) => b.s.signal! - a.s.signal!).slice(0, cfg.researchTopN);
      step(`Researching the top ${top.length} plays with ${deps.research.name}`);
      await mapLimit(top, 2, async (e) => {
        const row = toPlayRow(e.m, e.ev, e.s, scanId, "scan");
        const last = db
          .select({ at: sourcesT.retrievedAt })
          .from(sourcesT)
          .where(eq(sourcesT.playId, row.id!))
          .get();
        if (last && minutesOld(last.at, deps.now()) < 180) return; // researched in the last 3 hours
        try {
          await researchPlay(db, deps.research!, row.id!, bookOrder, cfg.preferredBook);
          step(`Researched ${describe(e.m)}`);
        } catch (err) {
          step(`Research failed for ${describe(e.m)} (${msg(err)})`, "warn");
        }
      });
    } else {
      step("AI research is off, so reads use Flow's numbers only.");
    }

    await saveAvailability(db, date, upcoming, ctx);
    refreshFlags(db, date);
    const kept = snapshotDate(db, date, { bookOrder, preferredBook: cfg.preferredBook }, deps.now());
    step(`Saved ${kept} plays to Flow's history`);
    const free = await freePropsForDate(db, deps, date, bookOrder);
    if (free.offers) step(`Read ${free.offers} free DraftKings prop prices from ESPN`);
    const checked = describeChecked(
      reapplyBookChecks(db, cfg.bookCheckDir, date, bookOrder),
      { key: MANUAL_BOOK, title: cfg.preferredBook },
      cfg.timezone,
    );
    if (checked) step(checked);
    else step(`${cfg.preferredBook} hasn't been checked today, so its column says Not checked`, "warn");
    const priced = free.picksPriced + fillPickPrices(db, bookOrder, { date }, deps.now()).length;
    if (priced) step(`Found a price for ${priced} of your saved bets`);
    const creditsNow = deps.odds?.credits.remaining ?? lastSeenCredits(db);
    if (deps.odds && creditsNow != null && creditsNow < LOW_CREDITS)
      step(
        `Only ${creditsNow} Odds API credits left this month. Extra rescans will reuse prices; the 9 AM scans get them first.`,
        "warn",
      );
    db.update(scans)
      .set({
        status: "done",
        finishedAt: deps.now().toISOString(),
        playCount: shown.length,
        oddsCreditsRemaining: deps.odds?.credits.remaining ?? null,
      })
      .where(eq(scans.id, scanId))
      .run();
    step("Done");
    return scanId;
  } catch (e) {
    step(`Scan failed: ${msg(e)}`, "error");
    db.update(scans)
      .set({ status: "failed", finishedAt: deps.now().toISOString() })
      .where(eq(scans.id, scanId))
      .run();
    throw e;
  }
}

/**
 * Real prices for player props, one game at a time, until this scan's share of the month's credits is spent.
 * Games are taken in start order, alternating leagues, so every league gets some.
 */
async function propQuotes(
  odds: OddsApi,
  games: Game[],
  cfg: Config,
  { left, budget }: { left: number; budget: number },
  step: Step,
  drops: Drop[],
  /** filled with the games this call bought prices for */
  repriced: Set<string>,
): Promise<Quote[]> {
  if (budget <= 0) {
    step(`Odds API credits are low (${left} left), so real prop prices were skipped this scan.`, "warn");
    return [];
  }
  const byLeague = new Map<League, Game[]>();
  for (const g of [...games].sort((a, b) => a.startTime.localeCompare(b.startTime))) {
    const lg = g.league as League;
    const list = byLeague.get(lg) ?? [];
    if (list.length < cfg.propEventsPerLeague) list.push(g);
    byLeague.set(lg, list);
  }
  const order: Game[] = [];
  for (let i = 0; [...byLeague.values()].some((l) => i < l.length); i++)
    for (const l of byLeague.values()) if (l[i]) order.push(l[i]!);

  const events = new Map<League, Awaited<ReturnType<OddsApi["events"]>>>();
  const out: Quote[] = [];
  const counts = new Map<League, { games: number; prices: number }>();
  let lastCost = 0;
  for (const g of order) {
    const spent = left - (odds.credits.remaining ?? left);
    if (spent + lastCost > budget) break;
    const lg = g.league as League;
    if (!events.has(lg)) events.set(lg, await odds.events(lg));
    const ev = events.get(lg)!.find((e) => sameTeam(e.home, g.home.name) && sameTeam(e.away, g.away.name));
    if (!ev) {
      drops.push({
        stage: "odds",
        code: "no-event",
        reason: "The Odds API doesn't list this game (or uses other team names), so no real prop prices.",
        market: `${g.away.code} @ ${g.home.code} · player props`,
        league: lg,
        gameId: g.id,
      });
      step(
        `${lg}: no Odds API event for ${g.away.code} @ ${g.home.code}, so its props use Flow's lines`,
        "warn",
      );
      continue;
    }
    const before = odds.credits.remaining ?? left;
    const q = await odds.props(lg, ev.id, g, DEFAULT_PROP_STATS[lg]);
    lastCost = Math.max(lastCost, before - (odds.credits.remaining ?? before));
    out.push(...q);
    repriced.add(g.id);
    const c = counts.get(lg) ?? { games: 0, prices: 0 };
    counts.set(lg, { games: c.games + 1, prices: c.prices + q.length });
  }
  for (const [lg, c] of counts)
    step(`${lg}: ${c.prices} real player-prop prices for ${c.games} game${c.games === 1 ? "" : "s"}`);
  const spent = left - (odds.credits.remaining ?? left);
  step(
    `Spent ${spent} of this scan's ${budget}-credit share on props (${odds.credits.remaining ?? "?"} left this month)`,
  );
  return out;
}

/** Sportsbook prices already saved for these games, as quotes with the time they were read. */
function savedQuotes(db: Db, date: string, games: Game[]): Quote[] {
  if (!games.length) return [];
  return db
    .select({ play: playsT, price: pricesT })
    .from(pricesT)
    .innerJoin(playsT, eq(playsT.id, pricesT.playId))
    .where(
      and(
        eq(playsT.date, date),
        eq(pricesT.origin, "api"),
        inArray(
          playsT.gameId,
          games.map((g) => g.id),
        ),
      ),
    )
    .all()
    .map(({ play, price }) => ({
      book: price.book,
      bookTitle: price.bookTitle,
      gameId: play.gameId,
      kind: play.kind as Quote["kind"],
      side: play.side,
      line: price.line,
      odds: price.odds,
      retrievedAt: price.retrievedAt,
      ...(play.kind === "prop" ? { player: play.subject, stat: play.stat as StatKey } : {}),
    }));
}

/** A priced long-shot prop (anytime TD) whose best price, at your highest-ranked book, is beaten by Flow's chance. */
export function showsOnPrice(m: Market, s: Scored, q: Quote[], bookOrder: string[]): boolean {
  if (m.kind !== "prop" || !m.stat || !PRICE_SHOW_STATS.includes(m.stat) || !q.length) return false;
  const rank = (b: string) => {
    const i = bookOrder.indexOf(b);
    return i >= 0 ? i : 100;
  };
  const best = [...q].sort(
    (a, b) => rank(a.book) - rank(b.book) || impliedFromAmerican(a.odds) - impliedFromAmerican(b.odds),
  )[0]!;
  return beatsPrice(s.model, best.odds);
}

interface Option {
  m: Market;
  quotes: Quote[];
}

/**
 * Turn raw quotes into markets. Each group holds the sides Flow compares (Over vs Under, team A vs team B),
 * and each side is priced at one line: the line your highest-ranked book offers.
 */
export function groupMarkets(quotes: Quote[], games: Game[], date: string, bookOrder: string[]): Option[][] {
  const rank = (b: string) => {
    const i = bookOrder.indexOf(b);
    return i >= 0 ? i : 100;
  };
  const byGame = new Map(games.map((g) => [g.id, g]));
  const groups = new Map<string, Quote[]>();
  for (const q of quotes) {
    const key = q.kind === "prop" ? `${q.gameId}|prop|${q.player}|${q.stat}` : `${q.gameId}|${q.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), q]);
  }
  const out: Option[][] = [];
  for (const qs of groups.values()) {
    const game = byGame.get(qs[0]!.gameId);
    if (!game) continue;
    const sides = [...new Set(qs.map((q) => q.side))];
    const opts: Option[] = [];
    for (const side of sides) {
      const sq = qs.filter((q) => q.side === side).sort((a, b) => rank(a.book) - rank(b.book));
      const line = sq[0]!.line;
      const atLine = sq.filter((q) => q.line === line);
      const first = sq[0]!;
      const isTeam = first.kind === "moneyline" || first.kind === "spread";
      const m: Market = {
        date,
        game,
        kind: first.kind,
        subject:
          first.kind === "prop" ? first.player! : isTeam ? side : `${game.away.code} @ ${game.home.code}`,
        team: isTeam ? side : undefined,
        stat: first.stat,
        side,
        line,
      };
      opts.push({ m, quotes: atLine });
    }
    if (opts.length) out.push(opts);
  }
  return out;
}

async function loadInjuries(deps: ScanDeps, leagues: League[], step: Step): Promise<Map<League, Injury[]>> {
  const out = new Map<League, Injury[]>();
  const load = deps.injuries;
  if (!load) return out;
  await Promise.all(
    leagues.map(async (lg) => {
      try {
        const list = await load(lg);
        out.set(lg, list);
        step(`${lg}: ${list.length} players on ESPN's injury list`);
      } catch (e) {
        step(`${lg}: injury list not loaded (${msg(e)}), so players may be out`, "warn");
      }
    }),
  );
  return out;
}

const injuryText = (i: Injury) => {
  const day =
    i.returnDate &&
    new Date(i.returnDate).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  return `ESPN's injury list: ${i.status}${day ? `, back ${day} at the earliest` : ""}.`;
};

/**
 * Save what the injury list says on every prop in a game that hasn't started, starred and hand-added ones
 * included. A player on the list beats what AI research found; for one who isn't, research keeps its answer.
 */
async function saveAvailability(db: Db, date: string, upcoming: Game[], ctx: Ctx) {
  const games = new Map(upcoming.map((g) => [g.id, g]));
  for (const p of db.select().from(playsT).where(eq(playsT.date, date)).all()) {
    const game = games.get(p.gameId);
    if (!game || p.kind !== "prop") continue;
    const player = await ctx.player(game, p.subject);
    const injury = player && (await ctx.injury(game, player).catch(() => undefined));
    if (injury === undefined) continue;
    const saved = p.availability;
    if (!injury && p.researchedBy && saved?.status !== "unknown" && !saved?.text.startsWith("ESPN's"))
      continue;
    const availability = injury
      ? {
          status: ruledOut(injury, date) ? ("out" as const) : ("questionable" as const),
          text: injuryText(injury),
        }
      : { status: "ok" as const, text: "ESPN's injury list doesn't include this player." };
    db.update(playsT).set({ availability }).where(eq(playsT.id, p.id)).run();
  }
}

/** Fetches and caches the evidence each market needs, so a slate costs as few calls as possible. */
class Ctx {
  private teamRes = new Map<string, Promise<TeamGameResult[]>>();
  private rosters = new Map<string, Promise<Player[]>>();
  private logs = new Map<string, Promise<PlayerGame[]>>();
  constructor(
    private sources: Record<League, LeagueSource>,
    private date: string,
    private injuries: Map<League, Injury[]>,
  ) {}

  /** The player's entry on the injury list. null = the list loaded and they aren't on it; undefined = unknown. */
  async injury(game: Game, p: Player): Promise<Injury | null | undefined> {
    const lg = game.league as League;
    const list = this.injuries.get(lg);
    if (!list) return undefined;
    const team = p.team === game.home.code ? game.home : game.away;
    return findInjury(list, p, team.name, await this.roster(lg, team)) ?? null;
  }

  results(lg: League, t: TeamRef) {
    const k = `${lg}:${t.code}`;
    if (!this.teamRes.has(k)) this.teamRes.set(k, this.sources[lg].teamResults(t, this.date));
    return this.teamRes.get(k)!;
  }
  roster(lg: League, t: TeamRef) {
    const k = `${lg}:${t.code}`;
    // A failed roster used to turn into an empty team without a word; now it fails loudly (see scan_drops).
    if (!this.rosters.has(k)) {
      const p = this.sources[lg].roster(t);
      p.catch(() => undefined); // handled by whoever awaits it
      this.rosters.set(k, p);
    }
    return this.rosters.get(k)!;
  }
  log(lg: League, p: Player) {
    // League in the key: an NHL id and an ESPN id can be the same number.
    const k = `${lg}:${p.id}`;
    if (!this.logs.has(k)) {
      const log = this.sources[lg].playerLog(p, this.date);
      log.catch(() => undefined);
      this.logs.set(k, log);
    }
    return this.logs.get(k)!;
  }

  async player(game: Game, name: string): Promise<Player | undefined> {
    const lg = game.league as League;
    const [h, a] = await Promise.all(
      [game.home, game.away].map((t) => this.roster(lg, t).catch(() => [] as Player[])),
    );
    return findByName([...h!, ...a!], name);
  }

  async evidence(m: Market): Promise<Evidence | null> {
    const lg = m.game.league as League;
    if (m.kind === "prop") {
      const p = await this.player(m.game, m.subject);
      if (!p || !m.stat || m.line == null) return null;
      m.team = p.team;
      const log = await this.log(lg, p);
      const ev = propEvidence(log, m.stat, m.line, m.side);
      const team = p.team === m.game.home.code ? m.game.home : m.game.away;
      const missedGames = await this.results(lg, team).then(
        (r) => missedInARow(log, r),
        () => undefined, // no schedule: keep the play, just without the note
      );
      const injury = (await this.injury(m.game, p)) ?? undefined;
      return { ...ev, missedGames, injury, position: p.position, subjectId: p.id, headshot: p.headshot };
    }
    if (m.kind === "total") {
      const [h, a] = await Promise.all([this.results(lg, m.game.home), this.results(lg, m.game.away)]);
      return teamEvidence(m, h, a);
    }
    const home = m.side === m.game.home.code;
    const [me, opp] = await Promise.all([
      this.results(lg, home ? m.game.home : m.game.away),
      this.results(lg, home ? m.game.away : m.game.home),
    ]);
    return teamEvidence(m, me, opp);
  }
}

function saveBoard(
  db: Db,
  date: string,
  scanId: string,
  shown: { m: Market; ev: Evidence; s: Scored; q: Quote[] }[],
  skipped: { market: string; reason: string }[],
  /** games this scan could score; plays on games that already started stay as they were */
  open: Set<string>,
  drops: Drop[] = [],
) {
  db.transaction((tx) => {
    const rows = shown.map((e) => ({ row: toPlayRow(e.m, e.ev, e.s, scanId, "scan"), q: e.q }));
    const keep = new Set(rows.map((r) => r.row.id!));
    // Drop earlier scan plays for this date that didn't come back, unless you saved them or logged a pick.
    // Plays on games that already started can't come back (the scan skips them), so they always stay.
    // play_history keeps its own copy either way.
    const old = tx
      .select({ id: playsT.id, gameId: playsT.gameId })
      .from(playsT)
      .where(and(eq(playsT.date, date), eq(playsT.origin, "scan")))
      .all();
    const pinned = new Set([
      // starred, scratched or legacy-tracked plays stay; a play you unstarred or dismissed can go
      ...tx
        .select({ id: userState.playId })
        .from(userState)
        .where(or(eq(userState.saved, true), isNotNull(userState.stage), eq(userState.tracked, true)))
        .all()
        .map((r) => r.id),
      ...tx
        .select({ id: picksT.playId })
        .from(picksT)
        .where(eq(picksT.date, date))
        .all()
        .map((r) => r.id),
    ]);
    const drop = old
      .filter((o) => open.has(o.gameId))
      .map((o) => o.id)
      .filter((id) => !keep.has(id) && !pinned.has(id));
    if (drop.length) {
      // Say which plays left the board on this rescan, so nothing vanishes without a reason.
      const gone = tx.select().from(playsT).where(inArray(playsT.id, drop)).all();
      for (const p of gone) {
        const why = drops.find(
          (d) =>
            d.gameId === p.gameId &&
            d.subject === p.subject &&
            (d.stat ?? null) === (p.stat ?? null) &&
            d.stage !== "odds" &&
            d.stage !== "roster",
        );
        drops.push({
          stage: "rescan",
          code: why ? `rescan-${why.code}` : "rescan-changed",
          reason: why
            ? `Was on the board earlier, gone after this rescan: ${why.reason}`
            : "Was on the board earlier, gone after this rescan (the line, price or the better side changed).",
          market: `${p.subject} ${marketLabel({ kind: p.kind as Market["kind"], stat: (p.stat ?? undefined) as StatKey | undefined, side: p.side, line: p.line, subject: p.subject })}`,
          league: p.league,
          gameId: p.gameId,
          subject: p.subject,
          stat: p.stat,
          side: p.side,
          line: p.line,
          signal: p.signal,
        });
      }
      tx.delete(playsT).where(inArray(playsT.id, drop)).run();
    }

    for (const { row, q } of rows) {
      const existing = tx.select().from(playsT).where(eq(playsT.id, row.id!)).get();
      const mine = tx
        .select({ line: pricesT.line })
        .from(pricesT)
        .where(and(eq(pricesT.playId, row.id!), eq(pricesT.book, MANUAL_BOOK)))
        .get();
      if (existing && row.kind === "prop" && mine?.line != null && mine.line !== row.line) {
        // You typed Betway's line and the play was re-scored at it. Keep that; only refresh book prices.
        tx.update(playsT).set({ scanId }).where(eq(playsT.id, row.id!)).run();
        replaceApiPrices(tx, row.id!, q);
        continue;
      }
      const merged: NewPlay = existing?.researchedBy
        ? // keep yesterday's research text and availability; numbers refresh
          {
            ...row,
            read: existing.read,
            counter: existing.counter,
            availability: existing.availability,
            researchedBy: existing.researchedBy,
          }
        : row;
      tx.insert(playsT).values(merged).onConflictDoUpdate({ target: playsT.id, set: merged }).run();
      replaceApiPrices(tx, row.id!, q);
    }
    saveDrops(tx, scanId, date, drops);
    // A scan after every game started has nothing new to say: keep the earlier left-off list.
    if (!open.size) return;
    tx.delete(leftOff).where(eq(leftOff.date, date)).run();
    for (const s of skipped.slice(0, 40))
      tx.insert(leftOff).values({ date, market: s.market, reason: s.reason, scanId }).run();
  });
}

function replaceApiPrices(tx: Pick<Db, "delete" | "insert">, playId: string, q: Quote[]) {
  tx.delete(pricesT)
    .where(and(eq(pricesT.playId, playId), eq(pricesT.origin, "api")))
    .run();
  const seen = new Set<string>();
  for (const quote of q) {
    if (seen.has(quote.book)) continue;
    seen.add(quote.book);
    tx.insert(pricesT)
      .values({
        playId,
        book: quote.book,
        bookTitle: quote.bookTitle,
        odds: quote.odds,
        line: quote.line,
        retrievedAt: quote.retrievedAt || new Date().toISOString(),
        origin: "api",
      })
      .onConflictDoNothing()
      .run();
  }
}

export async function researchPlay(
  db: Db,
  provider: ResearchProvider,
  id: string,
  bookOrder: string[],
  preferredBook: string,
) {
  const play = db.select().from(playsT).where(eq(playsT.id, id)).get();
  if (!play) throw new Error("Play not found");
  const game = db.select().from(gamesT).where(eq(gamesT.id, play.gameId)).get();
  const prices = db.select().from(pricesT).where(eq(pricesT.playId, id)).all();
  const price = pickPrice(prices, bookOrder);
  const value = betValue(play.model, price?.odds ?? null);
  const w = (n: number) => play.windows.find((x) => x.n === n);
  const statLabel = play.stat ? STAT_LABEL[play.stat as StatKey]?.label : play.kind;
  const formParts = [
    w(5) && `cleared the line in ${w(5)!.hits} of the last 5`,
    w(10) && `${w(10)!.hits} of the last 10`,
    play.seasonGames != null &&
      `${Math.round((play.seasonRate ?? 0) * 100)}% of ${play.seasonGames} games this season`,
    w(10) && `last-10 average ${w(10)!.avg} vs season ${play.seasonAvg}`,
  ].filter(Boolean);
  const result = await provider.research({
    league: play.league,
    game: game ? `${game.away.code} @ ${game.home.code}, starts ${game.startTime}` : play.gameId,
    market: `${play.subject}${play.team && play.kind === "prop" ? ` (${play.team})` : ""}, ${marketLabel({ kind: play.kind as Market["kind"], side: play.side, line: play.line, stat: play.stat as StatKey | undefined, subject: play.subject })}`,
    subject: play.subject,
    team: play.team ?? undefined,
    price: price
      ? `${formatOdds(price.odds)} at ${price.book === MANUAL_BOOK ? preferredBook : price.bookTitle}`
      : "no price",
    form: `${statLabel}: ${formParts.join("; ")}.`,
    signal: play.signal,
    value,
  });
  const at = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(playsT)
      .set({
        read: result.read,
        counter: result.counter,
        // research that found nothing doesn't erase what the injury list said
        availability: result.availability.status === "unknown" ? play.availability : result.availability,
        context: [
          ...play.context,
          ...result.context.filter((c) => !play.context.some((x) => x.label === c.label)),
        ].slice(0, 5),
        researchedBy: provider.name,
        updatedAt: at,
      })
      .where(eq(playsT.id, id))
      .run();
    tx.delete(sourcesT).where(eq(sourcesT.playId, id)).run();
    for (const s of result.sources)
      tx.insert(sourcesT)
        .values({ playId: id, ...s, retrievedAt: at })
        .run();
  });
}

/**
 * Recompute the evidence Watch labels and evidence quality from what's stored. Price warnings aren't stored:
 * the board works them out each time it loads (see priceWatchReasons).
 */
export function refreshFlags(db: Db, date: string) {
  const rows = db.select().from(playsT).where(eq(playsT.date, date)).all();
  for (const p of rows) {
    const srcs = db.select().from(sourcesT).where(eq(sourcesT.playId, p.id)).all();
    const form = {
      windows: p.windows.map((w) => ({ ...w, games: w.n, rate: w.hits / w.n })),
      season: { games: p.seasonGames ?? 0, avg: p.seasonAvg ?? 0, rate: p.seasonRate ?? 0, sd: 0 },
      streak: p.streak,
      playedRecent: p.log.filter((g) => g.value != null).length,
    };
    const watch = watchReasons({
      form,
      sourceCount: p.researchedBy ? srcs.length : 1, // don't flag "no sources" when research never ran
      availability: p.availability?.status,
      missedGames: p.missedGames,
    });
    // Plays you added by hand, or kept from an earlier scan, can break the rating rule: say so.
    if (p.kind === "prop") {
      const g = db.select().from(gamesT).where(eq(gamesT.id, p.gameId)).get();
      const { broke, pass } = ratingRuleStatus(db, {
        league: p.league as League,
        kind: p.kind,
        side: p.side,
        subject: p.subject,
        teamName: g ? teamName(g, p.team) : null,
        streak: p.streak,
      });
      if (broke && !pass) watch.push(`Breaks your rating rule. ${broke.reason}`);
    }
    const quality = evidenceQuality(form, srcs.length, srcs.filter((s) => s.corroborated).length);
    db.update(playsT).set({ watch, quality }).where(eq(playsT.id, p.id)).run();
  }
}

/** The full team name ("Boston Celtics") for a team code in this game, used to match video game ratings. */
export const teamName = (
  g: { home: { code: string; name: string }; away: { code: string; name: string } },
  code?: string | null,
) => (!code ? null : g.home.code === code ? g.home.name : g.away.code === code ? g.away.name : null);

/** The fields every drop of a scored market shares. Pass the scored option to include its Signal and form. */
function dropBase(m: Market, o?: { ev: Evidence; s: Scored }): Drop & { stage: Drop["stage"] } {
  const l10 = o && m.kind === "prop" ? last10Side(o.ev) : null;
  return {
    stage: "signal",
    code: "",
    reason: "",
    market: describe(m),
    league: m.game.league,
    gameId: m.game.id,
    subject: m.subject,
    stat: m.stat ?? null,
    side: m.side,
    line: m.line,
    signal: o?.s.signal ?? null,
    last10Hits: l10?.hits ?? null,
    last10Games: l10?.games ?? null,
  };
}

/** Last-10 hits for the side the evidence was built for. */
function last10Side(ev: Evidence) {
  const values = ev.log.map((g) => g.value).filter((v): v is number => v != null);
  const l = last10(values, ev.compareLine);
  const games = Math.min(values.length, 10);
  const recent = values.slice(-10);
  const hits =
    ev.compareSide === "Over"
      ? recent.filter((v) => v > ev.compareLine).length
      : recent.filter((v) => v < ev.compareLine).length;
  return { hits, games, best: l.side };
}

const describe = (m: Market) =>
  `${m.game.away.code} @ ${m.game.home.code} · ${m.kind === "prop" ? m.subject + " " : ""}${marketLabel(m)}`;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export { tier };
