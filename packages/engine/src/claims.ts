import { paperProgress, type Outcome, type Research } from "@flow/core";
import {
  and,
  asc,
  eq,
  inArray,
  playHistory,
  research,
  researchBets,
  researchUpdates,
  type Db,
  type ResearchBody,
} from "@flow/db";
import { z } from "zod";
import { loadWaiting } from "./waiting.js";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Id = z.string().regex(/^[a-z0-9-]{1,80}$/, "Ids use lowercase letters, numbers and dashes");
const Row = z.strictObject({
  label: z.string(),
  value: z.number(),
  low: z.number().optional(),
  high: z.number().optional(),
  n: z.number().int().optional(),
  main: z.boolean().optional(),
});
const Point = z.strictObject({ label: z.string(), value: z.number() });
const Visual = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("hundred"), base: Point, now: Point }),
  z.strictObject({ kind: z.literal("money"), rows: z.array(Row).min(1) }),
  z.strictObject({ kind: z.literal("signal"), axis: z.string(), rows: z.array(Row).min(1) }),
  z.strictObject({
    kind: z.literal("pairs"),
    unit: z.enum(["win", "error"]),
    a: z.string(),
    b: z.string(),
    gapLabel: z.string(),
    rows: z
      .array(
        z.strictObject({ label: z.string(), a: z.number(), b: z.number(), luck: z.boolean().optional() }),
      )
      .min(1),
  }),
]);

/** One claim as written in a research file. Unknown keys fail, so a typo never drops a number silently. */
const Study = z
  .strictObject({
    id: Id,
    claim: z.string().min(1).max(300),
    sport: z.string().min(1),
    verdict: z.enum(["testing", "works", "promising", "no_edge", "idea"]),
    started: Day,
    project: Id.optional(),
    finding: z.string(),
    answer: z.string(),
    profitable: z.boolean().optional(),
    headline: z
      .strictObject({ value: z.string(), label: z.string(), tone: z.enum(["pos", "neg"]).optional() })
      .optional(),
    mini: z.strictObject({ kind: z.literal("edge"), value: z.number() }).optional(),
    target: z
      .strictObject({ stop: z.number().int().positive(), full: z.number().int().positive() })
      .optional(),
    read: z
      .strictObject({
        sample: z.string(),
        effect: z.string(),
        luck: z.enum(["real", "maybe", "unchecked"]),
      })
      .optional(),
    proof: z
      .strictObject({ title: z.string(), how: z.string(), visual: Visual, note: z.string().optional() })
      .optional(),
    support: z.array(z.string()),
    against: z.array(z.string()),
    table: z
      .strictObject({
        head: z.array(z.string()),
        rows: z.array(z.array(z.string())),
        note: z.string().optional(),
      })
      .optional(),
    changed: z.string(),
    test: z.array(z.strictObject({ label: z.string(), value: z.string() })),
    next: z.string().optional(),
    report: z.strictObject({ label: z.string(), url: z.url({ protocol: /^https$/ }) }).optional(),
    updates: z.array(
      z.strictObject({
        date: Day,
        who: z.enum(["you", "flow"]),
        text: z.string().min(1),
        key: z.boolean().optional(),
      }),
    ),
  })
  .refine((s) => s.headline || s.target, "A claim needs a headline, or a target for a running test");

const Bet = z.strictObject({
  research: Id,
  playId: z.string().min(1),
  odds: z
    .number()
    .int()
    .refine((n) => Math.abs(n) >= 100, "Odds must be American, like -115")
    .nullable(),
  at: z.iso.datetime({ offset: true }),
});

export const ResearchFile = z.strictObject({
  studies: z.array(Study).default([]),
  bets: z.array(Bet).default([]),
});

/**
 * Load claims and paper bets. A claim already saved is replaced by the file's version, but notes typed on the page
 * stay. A bet is saved once: its first price is the one you'd have got, so loading it again changes nothing.
 */
export function importResearch(db: Db, raw: unknown, now = new Date()) {
  const f = ResearchFile.parse(raw);
  const at = now.toISOString();
  let newBets = 0;
  db.transaction((tx) => {
    for (const { id, claim, sport, verdict, started, updates, ...body } of f.studies) {
      const row = { claim, sport, verdict, started, body, updatedAt: at };
      tx.insert(research)
        .values({ id, ...row, origin: "file", createdAt: at })
        .onConflictDoUpdate({ target: research.id, set: { ...row, origin: "file" } })
        .run();
      tx.delete(researchUpdates)
        .where(and(eq(researchUpdates.researchId, id), eq(researchUpdates.origin, "file")))
        .run();
      for (const u of updates)
        tx.insert(researchUpdates)
          .values({ ...u, researchId: id, origin: "file", createdAt: at })
          .run();
    }
    for (const b of f.bets)
      newBets += tx
        .insert(researchBets)
        .values({ researchId: b.research, playId: b.playId, odds: b.odds, loggedAt: b.at })
        .onConflictDoNothing()
        .run().changes;
  });
  return { studies: f.studies.length, newBets };
}

export const describeResearch = (r: ReturnType<typeof importResearch>) =>
  `${r.studies} research claims saved, ${r.newBets} new paper bets`;

/** Load every research file waiting in the folder. */
export const importWaitingResearch = (db: Db, dir: string) =>
  loadWaiting(dir, (raw) => describeResearch(importResearch(db, raw)));

/** Every claim with its discussion. Running tests are counted from graded results on each read. */
export function listResearch(db: Db): Research[] {
  const updates = db
    .select()
    .from(researchUpdates)
    .orderBy(asc(researchUpdates.date), asc(researchUpdates.createdAt), asc(researchUpdates.id))
    .all();
  const bets = db
    .select({
      researchId: researchBets.researchId,
      odds: researchBets.odds,
      outcome: playHistory.outcome,
    })
    .from(researchBets)
    .leftJoin(playHistory, eq(playHistory.playId, researchBets.playId))
    .all();
  return db
    .select()
    .from(research)
    .orderBy(asc(research.createdAt), asc(research.id))
    .all()
    .map(({ id, claim, sport, verdict, started, body }) => {
      const { target, headline, ...rest } = body;
      const progress =
        target &&
        paperProgress(
          bets
            .filter((b) => b.researchId === id)
            .map((b) => ({ odds: b.odds, outcome: b.outcome as Outcome | null })),
          target,
        );
      return {
        id,
        claim,
        sport,
        verdict,
        started,
        ...rest,
        progress,
        headline: headline ?? {
          value: `${progress?.done ?? 0} / ${progress?.full ?? 0}`,
          label: "paper bets graded",
        },
        updates: updates
          .filter((u) => u.researchId === id)
          .map((u) => ({
            ...(u.origin === "app" ? { id: u.id } : {}),
            date: u.date,
            who: u.who,
            text: u.text,
            ...(u.key ? { key: true } : {}),
          })),
      };
    });
}

export const NoteSchema = z.object({ text: z.string().trim().min(1, "Write something first").max(4000) });
export const ClaimSchema = z.object({
  claim: z.string().trim().min(1, "Write the claim first").max(300, "Keep the claim under 300 characters"),
  sport: z.enum(["NHL", "NBA", "NFL", "All sports"]),
});

/** Add a note to a claim's discussion. Returns null when the claim doesn't exist. */
export function addResearchNote(db: Db, id: string, text: string, date: string): number | null {
  if (!db.select().from(research).where(eq(research.id, id)).get()) return null;
  return db
    .insert(researchUpdates)
    .values({ researchId: id, date, who: "you", text, origin: "app" })
    .returning()
    .get().id;
}

/** Take back a note typed on the page. Updates that came from a study stay. */
export const removeResearchNote = (db: Db, noteId: number) =>
  db
    .delete(researchUpdates)
    .where(and(eq(researchUpdates.id, noteId), eq(researchUpdates.origin, "app")))
    .run().changes > 0;

const untested: ResearchBody = {
  finding: "Not tested yet.",
  answer: "Not tested yet. The pass and fail rule comes first, then the numbers.",
  headline: { value: "–", label: "no data yet" },
  support: [],
  against: [],
  changed: "Nothing yet.",
  next: "Set the pass and fail rule.",
  test: [],
};

/** Save a new claim as an Idea and return its id. */
export function addClaim(db: Db, c: z.infer<typeof ClaimSchema>, date: string): string {
  const slug =
    c.claim
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/^-|-$/g, "") || "claim";
  const taken = new Set(
    db
      .select({ id: research.id })
      .from(research)
      .all()
      .map((r) => r.id),
  );
  let id = slug;
  for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
  db.transaction((tx) => {
    tx.insert(research)
      .values({ id, ...c, verdict: "idea", started: date, body: untested, origin: "app" })
      .run();
    tx.insert(researchUpdates)
      .values({ researchId: id, date, who: "you", text: c.claim, origin: "app" })
      .run();
  });
  return id;
}

/** Remove a claim typed on the page that was never worked on. Claims with a study behind them stay. */
export const removeClaim = (db: Db, id: string) =>
  db
    .delete(research)
    .where(and(eq(research.id, id), eq(research.origin, "app"), inArray(research.verdict, ["idea"])))
    .run().changes > 0;
