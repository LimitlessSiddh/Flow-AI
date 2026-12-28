import { climbFrom, CLIMB_LEVELS, isIsoDate, type Climb, type ClimbEntry } from "@flow/core";
import { climbLog, desc, eq, inArray, type ClimbRow, type Db } from "@flow/db";
import { z } from "zod";

/** Something the climb's rules don't allow, with a reason you can act on. */
export class ClimbError extends Error {}

const Cents = z.number().int().min(0).max(1_000_000_000);

const betFields = {
  date: z.string().refine(isIsoDate, "Use YYYY-MM-DD"),
  stake: Cents.min(1, "Type how much you bet"),
  pays: Cents,
  result: z.enum(["open", "won", "lost"]),
  legs: z
    .array(z.string().trim().min(1).max(120, "Keep each leg under 120 characters"))
    .min(1, "Add at least one leg")
    .max(12, "12 legs at most"),
  note: z
    .string()
    .trim()
    .max(280)
    .nullish()
    .transform((x) => x || null),
};
export const ClimbBetSchema = z
  .strictObject(betFields)
  .refine((b) => b.result === "lost" || b.pays > b.stake, "The total it pays has to be more than the bet");
export const ClimbSettleSchema = z.strictObject({ result: betFields.result });
export const ClimbMoveSchema = z.strictObject({ to: z.enum(["up", "down"]) });
export const ClimbBalanceSchema = z.strictObject({ balance: Cents });

export type ClimbBetInput = z.output<typeof ClimbBetSchema>;

function toEntry(r: ClimbRow): ClimbEntry {
  const at = { id: r.id, date: r.date };
  // the table's check constraint guarantees these columns for each type
  switch (r.type) {
    case "bet":
      return {
        ...at,
        type: "bet",
        stake: r.stake!,
        pays: r.pays!,
        result: r.result!,
        legs: r.legs!,
        note: r.note,
      };
    case "cash":
      return { ...at, type: "cash", level: r.level!, amount: r.amount! };
    case "drop":
      return { ...at, type: "drop", level: r.level! };
    case "adjust":
      return { ...at, type: "adjust", amount: r.amount! };
  }
}

export const getClimb = (db: Db): Climb => climbFrom(db.select().from(climbLog).all().map(toEntry));

function checkDay(date: string, today: string) {
  if (date > today) throw new ClimbError("Pick today or an earlier day.");
}

export function addClimbBet(db: Db, bet: ClimbBetInput, today: string): number {
  checkDay(bet.date, today);
  return db
    .insert(climbLog)
    .values({ type: "bet", ...bet })
    .returning()
    .get().id;
}

const row = (db: Db, id: number) => db.select().from(climbLog).where(eq(climbLog.id, id)).get();
const betRow = (db: Db, id: number) => {
  const r = row(db, id);
  return r?.type === "bet" ? r : undefined;
};

/** Replace a bet's details. False when there's no such bet. */
export function updateClimbBet(db: Db, id: number, bet: ClimbBetInput, today: string, now = new Date()) {
  checkDay(bet.date, today);
  if (!betRow(db, id)) return false;
  db.update(climbLog)
    .set({ ...bet, updatedAt: now.toISOString() })
    .where(eq(climbLog.id, id))
    .run();
  return true;
}

/** Mark a bet as hit, missed or open again. False when there's no such bet. */
export function settleClimbBet(
  db: Db,
  id: number,
  { result }: z.output<typeof ClimbSettleSchema>,
  now = new Date(),
) {
  const bet = betRow(db, id);
  if (!bet) return false;
  if (result !== "lost" && bet.pays! <= bet.stake!)
    throw new ClimbError("Edit the bet and type what it pays first.");
  db.update(climbLog).set({ result, updatedAt: now.toISOString() }).where(eq(climbLog.id, id)).run();
  return true;
}

/** Take the level change the climb is asking for. Refused when the balance doesn't call for it. */
export function moveClimb(db: Db, { to }: z.output<typeof ClimbMoveSchema>, today: string): number {
  return db.transaction((tx) => {
    const { state, level } = getClimb(tx);
    if (state !== to)
      throw new ClimbError(
        to === "up" ? "This level isn't finished yet." : "There's no need to drop a level.",
      );
    const move =
      to === "up"
        ? { type: "cash" as const, amount: CLIMB_LEVELS[level - 1]!.cashOut }
        : { type: "drop" as const };
    return tx
      .insert(climbLog)
      .values({ ...move, level, date: today })
      .returning()
      .get().id;
  });
}

/**
 * Match the balance the sportsbook shows. It has already taken the stake of any open bet, and the climb hasn't, so
 * that's added back. The difference is saved, not the balance, so a bet that settles later still counts.
 */
export function correctClimbBalance(
  db: Db,
  { balance }: z.output<typeof ClimbBalanceSchema>,
  today: string,
): number | null {
  return db.transaction((tx) => {
    const now = getClimb(tx);
    const amount = balance + now.riding - now.balance;
    if (!amount) return null;
    return tx.insert(climbLog).values({ type: "adjust", amount, date: today }).returning().get().id;
  });
}

/** Take a line out of the log. Level changes come off newest first, so the levels always connect. */
export function removeClimbEntry(db: Db, id: number): boolean {
  return db.transaction((tx) => {
    const r = row(tx, id);
    if (!r) return false;
    if (r.type === "cash" || r.type === "drop") {
      const last = tx
        .select()
        .from(climbLog)
        .where(inArray(climbLog.type, ["cash", "drop"]))
        .orderBy(desc(climbLog.date), desc(climbLog.id))
        .limit(1)
        .get();
      if (last?.id !== id) throw new ClimbError("Undo the newest level change first.");
    }
    tx.delete(climbLog).where(eq(climbLog.id, id)).run();
    return true;
  });
}
