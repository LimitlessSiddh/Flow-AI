import type { DaySummary } from "@flow/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useDates } from "../../../hooks/queries";
import { fmtDay, fmtMoney, isoOf, parseIso, shiftDay } from "../../../lib/format";
import { BigButton, IconButton, Sheet } from "../../phone-ui";

const DAY_RANGE = 200; // how far the calendar goes, back and ahead, same as the desktop

/**
 * Pick a day. On a phone there's no hover, so tapping a day shows its card under the month
 * (your picks and Flow's plays that day), and the button opens it.
 */
export function CalendarSheet({
  open,
  onClose,
  date,
  today,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  date: string;
  today: string;
  onPick: (iso: string) => void;
}) {
  const min = shiftDay(today, -DAY_RANGE);
  const max = shiftDay(today, DAY_RANGE);
  const [sel, setSel] = useState(date);
  const [month, setMonth] = useState(() => {
    const d = parseIso(date);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      // every time it opens, start from the day on screen
      const d = parseIso(date);
      setSel(date);
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    }
  }
  const y = month.getFullYear();
  const m = month.getMonth();
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const { data } = useDates(isoOf(new Date(y, m, 1)), isoOf(new Date(y, m, days)), open);
  const byDay = new Map((data ?? []).map((d) => [d.date, d]));
  const yest = shiftDay(today, -1);
  const tom = shiftDay(today, 1);
  const pick = (iso: string) => {
    onPick(iso);
    onClose();
  };

  const cells = [];
  for (let d = 1; d <= days; d++) {
    const iso = isoOf(new Date(y, m, d));
    const off = iso < min || iso > max;
    const s = byDay.get(iso);
    const profit = s?.profit ?? 0;
    cells.push(
      <button
        key={iso}
        disabled={off}
        className={[
          "m-day",
          iso === today ? "today" : "",
          s?.plays ? "has" : "",
          profit > 0 ? "up" : profit < 0 ? "down" : "",
        ].join(" ")}
        aria-pressed={iso === sel}
        aria-label={fmtDay(iso)}
        onClick={() => setSel(iso)}
      >
        {d}
      </button>,
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Pick a day"
      footer={
        <BigButton onClick={() => pick(sel)} disabled={sel === date}>
          {sel === today ? "Show today" : `Show ${fmtDay(sel)}`}
        </BigButton>
      }
    >
      <div className="m-cal-head">
        <IconButton
          I={ChevronLeft}
          label="Previous month"
          disabled={isoOf(new Date(y, m, 1)) <= min}
          onClick={() => setMonth(new Date(y, m - 1, 1))}
        />
        <b>{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
        <IconButton
          I={ChevronRight}
          label="Next month"
          disabled={isoOf(new Date(y, m + 1, 1)) > max}
          onClick={() => setMonth(new Date(y, m + 1, 1))}
        />
      </div>
      <div className="m-cal-grid">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={i} className="m-wd" aria-hidden>
            {d}
          </span>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {cells}
      </div>
      <DayCard iso={sel} s={byDay.get(sel)} />
      <div className="m-chips m-cal-quick">
        <button className="m-chip" aria-pressed={sel === yest} onClick={() => pick(yest)}>
          Yesterday
        </button>
        <button className="m-chip" aria-pressed={sel === today} onClick={() => pick(today)}>
          Today
        </button>
        <button className="m-chip" aria-pressed={sel === tom} onClick={() => pick(tom)}>
          Tomorrow
        </button>
      </div>
      <p className="m-group-foot">
        Bold days have plays. <span className="up">Green</span> and <span className="down">red</span> days are
        when your picks made or lost money.
      </p>
    </Sheet>
  );
}

/** The selected day in two lines: your picks and money, then Flow's plays. Same facts as the desktop hover card. */
function DayCard({ iso, s }: { iso: string; s: DaySummary | undefined }) {
  const p = s?.picks;
  const tone = s?.profit ? (s.profit > 0 ? "up" : "down") : "";
  return (
    <div className="m-daycard" aria-live="polite">
      <div className="m-daycard-day">{fmtDay(iso)}</div>
      {!s || (!p && !s.plays) ? (
        <div className="m-daycard-row">
          <span>No plays or picks saved this day</span>
        </div>
      ) : (
        <>
          {p && (
            <div className="m-daycard-row">
              <span>Your picks</span>
              <span className="rec">{p.won + p.lost ? `${p.won}–${p.lost}` : "—"}</span>
              <b className={tone}>{s.profit == null ? "—" : s.profit === 0 ? "Even" : fmtMoney(s.profit)}</b>
            </div>
          )}
          {s.plays > 0 && (
            <div className="m-daycard-row">
              <span>Flow&apos;s plays</span>
              <span className="rec">{s.won + s.lost ? `${s.won}–${s.lost}` : "—"}</span>
              <span className="n">{s.plays} plays</span>
            </div>
          )}
          {p?.pending ? <div className="m-daycard-sub">{p.pending} still waiting on results</div> : null}
        </>
      )}
    </div>
  );
}
