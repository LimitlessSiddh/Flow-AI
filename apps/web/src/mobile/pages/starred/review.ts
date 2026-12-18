import type { PlaySummary } from "@flow/core";
import { BEST, SORT } from "../../../components/starred/StarredPage";

export type PhoneSort = keyof typeof SORT | "who";

export const PHONE_SORTS: { id: PhoneSort; name: string }[] = [
  { id: "signal", name: "Signal" },
  { id: "chance", name: "Flow chance" },
  { id: "value", name: "Value" },
  { id: "odds", name: "Payout" },
  { id: "tape", name: "Last 10" },
  { id: "who", name: "Name" },
];

/** Review rows in the picked order: names A to Z, numbers best first; Signal breaks ties. */
export function sortReview(review: PlaySummary[], k: PhoneSort): PlaySummary[] {
  return [...review].sort((a, b) => {
    if (k === "who") return a.subject.localeCompare(b.subject);
    const f = SORT[k];
    return (f(b) ?? -Infinity) - (f(a) ?? -Infinity) || (b.signal ?? 0) - (a.signal ?? 0);
  });
}

/** Which columns each play leads among the plays in review (only when there are 2 or more to compare). */
export function leaders(review: PlaySummary[]): (k: keyof typeof SORT, p: PlaySummary) => boolean {
  const best: Partial<Record<keyof typeof SORT, number>> = {};
  if (review.length > 1)
    for (const k of BEST) {
      const vals = review.map(SORT[k]).filter((v): v is number => v != null);
      if (vals.length) best[k] = Math.max(...vals);
    }
  return (k, p) => best[k] != null && SORT[k](p) === best[k];
}
