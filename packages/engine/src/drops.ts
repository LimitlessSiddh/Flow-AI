import type { League } from "@flow/core";
import { scanDrops, type Db } from "@flow/db";

/** Where a market left the scan. */
export type DropStage =
  "odds" | "roster" | "match" | "line" | "data" | "out" | "thin" | "rating" | "signal" | "rescan";

/** A market the scan looked at and didn't put on the board, and why. Saved to scan_drops. */
export interface Drop {
  stage: DropStage;
  code: string;
  reason: string;
  market: string;
  league?: League | string | null;
  gameId?: string | null;
  subject?: string | null;
  stat?: string | null;
  side?: string | null;
  line?: number | null;
  signal?: number | null;
  last10Hits?: number | null;
  last10Games?: number | null;
}

/** How often each side cleared `line` in the last 10 values; returns the better side. */
export function last10(
  values: number[],
  line: number,
): { side: "Over" | "Under"; hits: number; games: number } {
  const l = values.slice(-10);
  const over = l.filter((v) => v > line).length;
  const under = l.filter((v) => v < line).length;
  return over >= under
    ? { side: "Over", hits: over, games: l.length }
    : { side: "Under", hits: under, games: l.length };
}

export function saveDrops(db: Pick<Db, "insert">, scanId: string, date: string, drops: Drop[]) {
  for (let i = 0; i < drops.length; i += 200) {
    const chunk = drops.slice(i, i + 200).map((d) => ({
      scanId,
      date,
      stage: d.stage,
      code: d.code,
      reason: d.reason,
      market: d.market,
      league: d.league ?? null,
      gameId: d.gameId ?? null,
      subject: d.subject ?? null,
      stat: d.stat ?? null,
      side: d.side ?? null,
      line: d.line ?? null,
      signal: d.signal ?? null,
      last10Hits: d.last10Hits ?? null,
      last10Games: d.last10Games ?? null,
    }));
    if (chunk.length) db.insert(scanDrops).values(chunk).run();
  }
}
