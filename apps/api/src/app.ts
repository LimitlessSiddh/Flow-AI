import cors from "@fastify/cors";
import { addDays, isIsoDate, localDate, LEAGUES, parseOdds } from "@flow/core";
import { LEAGUE_STATS, STAT_LABEL } from "@flow/data";
import { eq, scans, settings, type Db } from "@flow/db";
import {
  addClaim,
  addClimbBet,
  addManualPlay,
  addResearchNote,
  ClaimSchema,
  ClimbBalanceSchema,
  ClimbBetSchema,
  ClimbError,
  ClimbMoveSchema,
  ClimbSettleSchema,
  correctClimbBalance,
  getClimb,
  moveClimb,
  removeClimbEntry,
  settleClimbBet,
  updateClimbBet,
  listResearch,
  NoteSchema,
  removeClaim,
  removeResearchNote,
  clearManualPrice,
  datesSummary,
  deletePick,
  exportCsv,
  fillPickPrices,
  getBoard,
  getRecord,
  getScorecard,
  logPick,
  logFinalList,
  pickFromPlay,
  PickError,
  PickInputSchema,
  PickPatchSchema,
  getPlay,
  ManualPlayError,
  MANUAL_BOOK,
  refreshFlags,
  rescorePropAtLine,
  restoreScanLine,
  runScan,
  settleDate,
  setManualPrice,
  setPlayState,
  clearStarred,
  moveStarred,
  restoreStarred,
  snapshotDate,
  updatePick,
  type Config,
  type ScanDeps,
} from "@flow/engine";
import Fastify from "fastify";
import { z } from "zod";

export interface AppDeps {
  db: Db;
  cfg: Config;
  deps: ScanDeps;
}

const DateQ = z.object({ date: z.string().refine(isIsoDate, "Use YYYY-MM-DD").optional() });

export function buildApp({ db, cfg, deps }: AppDeps) {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
  app.register(cors, { origin: [/^http:\/\/localhost:\d+$/, /^http:\/\/127\.0\.0\.1:\d+$/] });

  const bookOrder = [MANUAL_BOOK, ...cfg.bookmakers];
  const base = { bookOrder, preferredBook: cfg.preferredBook, ratingRule: cfg.ratingRule };
  /** board options at this moment: price notes like "the price is 4 hours old" are judged now */
  const opts = () => ({
    ...base,
    now: deps.now(),
    myBook: db.select().from(settings).where(eq(settings.key, "book")).get()?.value,
  });
  const today = () => localDate(deps.now(), cfg.timezone);
  let running: Promise<unknown> | null = null;
  /** Keep Flow's history in step with what the board shows (only games that haven't started change). */
  const snapshot = (date: string) => snapshotDate(db, date, base, deps.now());

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError)
      return reply.status(400).send({ error: err.issues[0]?.message ?? "Bad request" });
    if (err instanceof ManualPlayError || err instanceof PickError || err instanceof ClimbError)
      return reply.status(422).send({ error: err.message });
    app.log.error(err);
    return reply.status(500).send({ error: "Something went wrong on the server." });
  });

  app.get("/api/health", async () => ({ ok: true, today: today() }));

  app.get("/api/meta", async () => ({
    today: today(),
    timezone: cfg.timezone,
    preferredBook: cfg.preferredBook,
    leagues: LEAGUES,
    stats: Object.fromEntries(
      LEAGUES.map((l) => [l, LEAGUE_STATS[l].map((k) => ({ key: k, ...STAT_LABEL[k] }))]),
    ),
    oddsApi: !!cfg.oddsApiKey,
    research: cfg.researchProvider,
    settings: Object.fromEntries(
      db
        .select()
        .from(settings)
        .all()
        .map((s) => [s.key, s.value]),
    ),
  }));

  app.put("/api/settings", async (req) => {
    const body = z
      .object({
        oddsFormat: z.enum(["american", "decimal"]).optional(),
        /** the sportsbook picked on the board */
        book: z
          .string()
          .regex(/^[a-z0-9_]{2,40}$/)
          .optional(),
        theme: z.enum(["dark", "light", "system"]).optional(),
        /** how many plays you aim for on your final list */
        listGoal: z.coerce.number().int().min(1).max(30).transform(String).optional(),
      })
      .parse(req.body);
    for (const [key, value] of Object.entries(body)) {
      if (value)
        db.insert(settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: settings.key, set: { value } })
          .run();
    }
    return { ok: true };
  });

  app.get("/api/board", async (req) => {
    const { date = today() } = DateQ.parse(req.query);
    return getBoard(db, date, opts());
  });

  app.get("/api/dates", async (req) => {
    const q = z
      .object({ from: z.string().refine(isIsoDate), to: z.string().refine(isIsoDate) })
      .partial()
      .parse(req.query);
    return datesSummary(db, q.from ?? addDays(today(), -90), q.to ?? today());
  });

  app.get<{ Params: { id: string } }>("/api/plays/:id", async (req, reply) => {
    const p = getPlay(db, req.params.id, opts());
    return p ?? reply.status(404).send({ error: "Play not found" });
  });

  app.patch<{ Params: { id: string } }>("/api/plays/:id/state", async (req) => {
    const body = z
      .object({
        saved: z.boolean(),
        dismissed: z.boolean(),
        stage: z.enum(["review", "list", "cut"]),
        cutReason: z.string().trim().max(40).nullable(),
      })
      .partial()
      .parse(req.body);
    setPlayState(db, req.params.id, body, deps.now());
    return { ok: true };
  });

  app.put<{ Params: { id: string } }>("/api/plays/:id/price", async (req, reply) => {
    const body = z
      .object({ odds: z.string().min(1), line: z.number().nullable().optional() })
      .parse(req.body);
    const odds = parseOdds(body.odds);
    if (odds == null) return reply.status(400).send({ error: "Type odds like -115, +105 or 1.87" });
    if (body.line != null) {
      try {
        // Usually instant (game logs are cached). Don't leave the page waiting if a source is down.
        await Promise.race([
          rescorePropAtLine(db, deps, req.params.id, body.line),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), 12_000).unref()),
        ]);
      } catch (e) {
        req.log.warn({ err: e }, "couldn't re-score at the new line");
        return reply
          .status(503)
          .send({ error: "Couldn't load game logs to re-score at that line. Try again in a minute." });
      }
    }
    if (!setManualPrice(db, req.params.id, odds, body.line ?? null))
      return reply.status(404).send({ error: "Play not found" });
    const p = getPlay(db, req.params.id, opts())!;
    refreshFlags(db, p.date); // a new line can change the streak, and with it the rating rule note
    snapshot(p.date);
    fillPickPrices(db, bookOrder, { date: p.date }, deps.now());
    return getPlay(db, req.params.id, opts());
  });

  app.delete<{ Params: { id: string } }>("/api/plays/:id/price", async (req, reply) => {
    try {
      await Promise.race([
        restoreScanLine(db, deps, req.params.id),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), 12_000).unref()),
      ]);
    } catch (e) {
      req.log.warn({ err: e }, "couldn't restore the scan's line");
      return reply
        .status(503)
        .send({ error: "Couldn't load game logs to restore Flow's line. Try again in a minute." });
    }
    clearManualPrice(db, req.params.id);
    const p = getPlay(db, req.params.id, opts());
    if (p) {
      refreshFlags(db, p.date);
      snapshot(p.date);
    }
    return getPlay(db, req.params.id, opts());
  });

  app.post("/api/plays", async (req, reply) => {
    const body = z
      .object({
        date: z.string().refine(isIsoDate).optional(),
        league: z.enum(["NBA", "NFL", "NHL"]),
        player: z.string().min(2).max(80),
        stat: z.enum(Object.keys(STAT_LABEL) as [string, ...string[]]),
        side: z.enum(["Over", "Under"]),
        line: z.number().min(0).max(1000),
        odds: z.string().min(1),
      })
      .parse(req.body);
    const odds = parseOdds(body.odds);
    if (odds == null) return reply.status(400).send({ error: "Type odds like -115, +105 or 1.87" });
    const id = await addManualPlay(db, cfg, deps, {
      ...body,
      date: body.date ?? today(),
      odds,
      stat: body.stat as never,
    });
    snapshot(body.date ?? today());
    return reply.status(201).send(getPlay(db, id, opts()));
  });

  app.post("/api/scan", async (req, reply) => {
    const body = z
      .object({ date: z.string().refine(isIsoDate).optional(), research: z.boolean().optional() })
      .parse(req.body ?? {});
    if (running) return reply.status(409).send({ error: "A scan is already running." });
    const date = body.date ?? today();
    const job = runScan(db, cfg, date, deps, { research: body.research });
    running = job.finally(() => (running = null));
    job.catch((e) => app.log.error(e, "scan failed"));
    // return as soon as the scan row exists so the UI can poll it
    await new Promise((r) => setTimeout(r, 50));
    const scan = db.select().from(scans).where(eq(scans.date, date)).all().at(-1);
    return reply.status(202).send({ id: scan?.id ?? null, date });
  });

  app.get<{ Params: { id: string } }>("/api/scan/:id", async (req, reply) => {
    const s = db.select().from(scans).where(eq(scans.id, req.params.id)).get();
    return s ?? reply.status(404).send({ error: "Scan not found" });
  });

  app.post("/api/settle", async (req) => {
    const { date = addDays(today(), -1) } = DateQ.parse(req.body ?? {});
    const r = await settleDate(db, deps.sources, date, deps.now());
    return { settled: r.plays, ...r };
  });

  // My Record
  const RecordQ = z.object({
    view: z.enum(["picks", "all"]).default("picks"),
    from: z.string().refine(isIsoDate, "Use YYYY-MM-DD").optional(),
    to: z.string().refine(isIsoDate, "Use YYYY-MM-DD").optional(),
    league: z.enum(["NBA", "NFL", "NHL"]).optional(),
  });
  const recordQuery = (raw: unknown) => {
    const q = RecordQ.parse(raw);
    return {
      view: q.view,
      from: q.from ?? null,
      to: q.to ?? today(),
      league: q.league ?? null,
      now: deps.now(),
    };
  };

  app.get("/api/record", async (req) => getRecord(db, recordQuery(req.query)));

  const ScorecardQ = RecordQ.extend({
    view: z.enum(["picks", "all"]).default("all"),
    version: z.string().min(1).max(80).optional(),
  });
  app.get("/api/scorecard", async (req) => {
    const q = ScorecardQ.parse(req.query);
    return getScorecard(db, {
      view: q.view,
      from: q.from ?? null,
      to: q.to ?? today(),
      league: q.league ?? null,
      version: q.version ?? null,
    });
  });

  app.get("/api/record.csv", async (req, reply) => {
    const q = recordQuery(req.query);
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="flow-${q.view}-${q.to}.csv"`)
      .send(exportCsv(db, q));
  });

  app.post("/api/picks", async (req, reply) => {
    const fromPlay = z.object({ playId: z.string().min(1) }).safeParse(req.body);
    if (fromPlay.success)
      return reply.status(201).send(pickFromPlay(db, fromPlay.data.playId, opts(), deps.now()));
    const pick = await logPick(db, deps.sources, PickInputSchema.parse(req.body), opts(), deps.now());
    return reply.status(201).send(pick);
  });

  // Starred: save the day's final list to My Record in one go.
  app.post("/api/starred/log", async (req) => {
    const { date = today() } = DateQ.parse(req.body ?? {});
    return logFinalList(db, date, opts(), deps.now());
  });

  // Starred: scratch everything left in review ("rest"), or take every play off the page ("all").
  app.post("/api/starred/clear", async (req) => {
    const b = z
      .object({ date: z.string().refine(isIsoDate).optional(), scope: z.enum(["rest", "all"]) })
      .parse(req.body ?? {});
    return { prev: clearStarred(db, b.date ?? today(), b.scope, deps.now()) };
  });

  // Starred: keep or scratch the ticked plays in one go, in the order given.
  app.post("/api/starred/move", async (req) => {
    const b = z
      .object({ ids: z.array(z.string().min(1)).min(1).max(500), stage: z.enum(["review", "list", "cut"]) })
      .parse(req.body);
    return { prev: moveStarred(db, b.ids, b.stage, deps.now()) };
  });

  // Undo for /api/starred/clear.
  app.post("/api/starred/restore", async (req) => {
    const b = z
      .object({
        prev: z
          .array(
            z.object({
              id: z.string().min(1),
              stage: z.enum(["review", "list", "cut"]),
              reason: z.string().trim().max(40).nullable(),
              at: z.string().nullable(),
            }),
          )
          .max(2000),
      })
      .parse(req.body);
    restoreStarred(db, b.prev, deps.now());
    return { ok: true };
  });

  app.patch<{ Params: { id: string } }>("/api/picks/:id", async (req) =>
    updatePick(db, req.params.id, PickPatchSchema.parse(req.body), deps.now()),
  );

  app.delete<{ Params: { id: string } }>("/api/picks/:id", async (req, reply) =>
    deletePick(db, req.params.id) ? { ok: true } : reply.status(404).send({ error: "Pick not found" }),
  );

  app.get("/api/research", async () => listResearch(db));
  app.post("/api/research", async (req, reply) =>
    reply.status(201).send({ id: addClaim(db, ClaimSchema.parse(req.body), today()) }),
  );
  app.delete<{ Params: { id: string } }>("/api/research/:id", async (req, reply) =>
    removeClaim(db, req.params.id)
      ? { ok: true }
      : reply.status(404).send({ error: "Only a claim you added that isn't tested yet can be removed" }),
  );
  app.post<{ Params: { id: string } }>("/api/research/:id/notes", async (req, reply) => {
    const id = addResearchNote(db, req.params.id, NoteSchema.parse(req.body).text, today());
    return id == null
      ? reply.status(404).send({ error: "That claim doesn't exist" })
      : reply.status(201).send({ id });
  });
  app.delete<{ Params: { id: string } }>("/api/research/notes/:id", async (req, reply) =>
    removeResearchNote(db, Number(req.params.id))
      ? { ok: true }
      : reply.status(404).send({ error: "Note not found" }),
  );

  // The climb. Every change answers with the climb worked out again, so the page never shows an old balance.
  const ClimbId = z.object({ id: z.coerce.number().int().positive() });
  const climbGone = { error: "That line isn't in the log anymore" };
  app.get("/api/climb", async () => getClimb(db));
  app.post("/api/climb/bets", async (req, reply) => {
    addClimbBet(db, ClimbBetSchema.parse(req.body), today());
    return reply.status(201).send(getClimb(db));
  });
  app.put("/api/climb/bets/:id", async (req, reply) =>
    updateClimbBet(db, ClimbId.parse(req.params).id, ClimbBetSchema.parse(req.body), today(), deps.now())
      ? getClimb(db)
      : reply.status(404).send(climbGone),
  );
  app.patch("/api/climb/bets/:id", async (req, reply) =>
    settleClimbBet(db, ClimbId.parse(req.params).id, ClimbSettleSchema.parse(req.body), deps.now())
      ? getClimb(db)
      : reply.status(404).send(climbGone),
  );
  app.post("/api/climb/moves", async (req, reply) => {
    moveClimb(db, ClimbMoveSchema.parse(req.body), today());
    return reply.status(201).send(getClimb(db));
  });
  app.put("/api/climb/balance", async (req) => {
    correctClimbBalance(db, ClimbBalanceSchema.parse(req.body), today());
    return getClimb(db);
  });
  app.delete("/api/climb/log/:id", async (req, reply) =>
    removeClimbEntry(db, ClimbId.parse(req.params).id) ? getClimb(db) : reply.status(404).send(climbGone),
  );

  return app;
}
