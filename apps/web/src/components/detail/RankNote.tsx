import { rankReasons, type PlaySummary } from "@flow/core";
import { ListOrdered } from "lucide-react";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `–${-n}` : "0");

/** Why Best first put this play where it is, in Flow's own points. Hidden when nothing moved it. */
export function RankNote({ p, className = "note" }: { p: PlaySummary; className?: string }) {
  const reasons = rankReasons({
    signal: p.signal,
    odds: p.price?.odds ?? null,
    lineSource: p.lineSource,
    kind: p.kind,
    side: p.side,
  });
  if (!reasons.length) return null;
  const total = reasons.reduce((a, r) => a + r.points, 0);
  return (
    <div className={`${className} rank`}>
      <ListOrdered className="ico" />
      <span>
        <b>Best first {signed(total)}.</b>{" "}
        {reasons.map((r) => `${r.text}${r.points ? ` (${signed(r.points)})` : ""}.`).join(" ")}
      </span>
    </div>
  );
}
