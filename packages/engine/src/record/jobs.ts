import type { Db } from "@flow/db";
import type { BoardOptions } from "../board.js";
import type { Config } from "../config.js";
import type { ScanDeps } from "../scan.js";
import { closeSoonGames, describeGradeRun, gradeOpenPlays } from "./nightly.js";
import { migrateTrackedPlays } from "./picks.js";

export const CLOSE_EVERY_MIN = 10;
export const SETTLE_EVERY_MIN = 60;

interface Log {
  info: (msg: string) => void;
  warn: (obj: unknown, msg: string) => void;
}

/**
 * Keeps the record up to date while the API runs: grades finished games and captures closing prices.
 * The same jobs run from the Mac's scheduler when the app is closed (`pnpm schedule install`); a lock in the
 * database stops the two from running the same job at once.
 * Returns a function that stops the timers.
 */
export function startRecordJobs(db: Db, cfg: Config, deps: ScanDeps, log: Log): () => void {
  const o: BoardOptions = { bookOrder: ["betway", ...cfg.bookmakers], preferredBook: cfg.preferredBook };
  const migrated = migrateTrackedPlays(db, o, deps.now());
  if (migrated) log.info(`Turned ${migrated} tracked plays into picks`);

  let busy = false;
  const guarded = (name: string, job: () => Promise<void>) => async () => {
    if (busy) return;
    busy = true;
    try {
      await job();
    } catch (e) {
      log.warn({ err: e }, `${name} failed`);
    } finally {
      busy = false;
    }
  };

  const settle = guarded("Grading", async () => {
    const r = await gradeOpenPlays(db, cfg, deps, "app");
    if (r.summary && r.summary.graded.history + r.summary.graded.picks) log.info(describeGradeRun(r.summary));
    if (r.status === "failed") log.warn({ err: r.error }, "Grading failed");
  });
  const close = guarded("Closing prices", async () => {
    const r = await closeSoonGames(db, cfg, deps, "app");
    if (r.updated) log.info(`Captured ${r.updated} closing prices for ${r.games} games`);
  });

  void settle();
  const timers = [
    setInterval(close, CLOSE_EVERY_MIN * 60_000),
    setInterval(settle, SETTLE_EVERY_MIN * 60_000),
  ];
  for (const t of timers) t.unref();
  return () => timers.forEach(clearInterval);
}
