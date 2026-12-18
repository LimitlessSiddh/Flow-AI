import type { PickView, RecordReport } from "@flow/core";
import type { Range } from "../../../components/record/RecordPage";

export interface PickDay {
  date: string;
  picks: PickView[];
  /** that day's totals from the report (core math), when it has any */
  day: RecordReport["byDay"][number] | undefined;
}

/** Your bets grouped by game day, newest day first, each with that day's totals. */
export function pickDays(picks: PickView[], days: RecordReport["byDay"]): PickDay[] {
  const byDate = new Map<string, PickView[]>();
  for (const p of picks) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p]);
  const stats = new Map(days.map((d) => [d.date, d]));
  return [...byDate.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((date) => ({ date, picks: byDate.get(date)!, day: stats.get(date) }));
}

/** "all time" or "last 7 days", for the line under the title. */
export const rangeText = (r: Range) => (r === "all" ? "all time" : `last ${r} days`);

/** Green, red or neither for a day's money, matching the calendar's day tints. */
export const moneyTone = (x: number | null | undefined) => (!x ? "" : x > 0 ? "pos" : "neg");
