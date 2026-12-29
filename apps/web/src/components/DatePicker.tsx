import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DaySummary } from "@flow/core";
import { useDates } from "../hooks/queries";
import { fmtDay, fmtMoney, isoOf, parseIso, shiftDay } from "../lib/format";

const DAY_RANGE = 200; // how far the calendar goes, back and ahead
const PEEK_W = 228; // hover card width, matches .cal-peek in app.css

export function DatePicker({
  date,
  today,
  anchor,
  onPick,
  onClose,
}: {
  date: string;
  today: string;
  anchor: HTMLElement | null;
  onPick: (iso: string) => void;
  onClose: () => void;
}) {
  const sel = parseIso(date);
  const min = shiftDay(today, -DAY_RANGE);
  const max = shiftDay(today, DAY_RANGE);
  const [month, setMonth] = useState(new Date(sel.getFullYear(), sel.getMonth(), 1));
  const ref = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<{ iso: string; x: number; y: number; below: boolean } | null>(null);
  const y = month.getFullYear();
  const m = month.getMonth();
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const { data: summary } = useDates(isoOf(new Date(y, m, 1)), isoOf(new Date(y, m, days)), true);
  const byDay = new Map((summary ?? []).map((d) => [d.date, d]));
  const rect = anchor?.getBoundingClientRect();

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor?.contains(e.target as Node))
        onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [anchor, onClose]);

  const cells = [];
  for (let d = 1; d <= days; d++) {
    const iso = isoOf(new Date(y, m, d));
    const off = iso < min || iso > max;
    const s = byDay.get(iso);
    const profit = s?.profit ?? 0;
    const money = profit > 0 ? "up" : profit < 0 ? "down" : "";
    const show = (e: { currentTarget: HTMLButtonElement }) => {
      if (!s || !ref.current) return;
      const box = ref.current.getBoundingClientRect();
      const c = e.currentTarget.getBoundingClientRect();
      const below = c.top - box.top < 120; // top rows: open under the day so it stays inside the calendar
      setPeek({
        iso,
        x: c.left - box.left + c.width / 2,
        y: below ? c.bottom - box.top : c.top - box.top,
        below,
      });
    };
    const hide = () => setPeek((p) => (p?.iso === iso ? null : p));
    cells.push(
      <button
        key={iso}
        disabled={off}
        className={[iso === today ? "today" : "", s?.plays ? "has" : "", money].join(" ")}
        aria-pressed={iso === date}
        aria-label={s ? `${fmtDay(iso)}, ${dayLine(s)}` : fmtDay(iso)}
        onMouseEnter={show}
        onFocus={show}
        onMouseLeave={hide}
        onBlur={hide}
        onClick={() => onPick(iso)}
      >
        {d}
      </button>,
    );
  }

  return (
    <div
      ref={ref}
      className="cal"
      role="dialog"
      aria-label="Pick a date"
      style={
        rect ? { left: Math.max(16, Math.min(rect.left, innerWidth - 316)), top: rect.bottom + 8 } : undefined
      }
    >
      <div className="cal-head">
        <button
          className="tb icon"
          disabled={isoOf(new Date(y, m, 1)) <= min}
          aria-label="Previous month"
          onClick={() => setMonth(new Date(y, m - 1, 1))}
        >
          <ChevronLeft className="ico" />
        </button>
        <b>{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
        <button
          className="tb icon"
          disabled={isoOf(new Date(y, m + 1, 1)) > max}
          aria-label="Next month"
          onClick={() => setMonth(new Date(y, m + 1, 1))}
        >
          <ChevronRight className="ico" />
        </button>
      </div>
      <div className="cal-grid">
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
          <span key={i} className="wd">
            {d}
          </span>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {cells}
      </div>
      <div className="cal-quick">
        <button className="tb" onClick={() => onPick(shiftDay(today, -1))}>
          Yesterday
        </button>
        <button className="tb" onClick={() => onPick(today)}>
          Today
        </button>
        <button className="tb" onClick={() => onPick(shiftDay(today, 1))}>
          Tomorrow
        </button>
      </div>
      {peek && byDay.get(peek.iso) && <DayPeek iso={peek.iso} s={byDay.get(peek.iso)!} at={peek} />}
      <div className="cal-note">
        Bold days have plays. <span className="up">Green</span> and <span className="down">red</span> days are
        when your picks made or lost money.
      </div>
    </div>
  );
}

/** One line for screen readers: the same facts as the hover card. */
function dayLine(s: DaySummary): string {
  const parts = [];
  if (s.picks)
    parts.push(`your picks ${s.picks.won}–${s.picks.lost}${s.profit ? `, ${fmtMoney(s.profit)}` : ""}`);
  if (s.plays) parts.push(`${s.plays} Flow plays${s.won + s.lost ? `, went ${s.won}–${s.lost}` : ""}`);
  return parts.join("; ");
}

/** The hover card over a day: how your picks and Flow's plays did. */
function DayPeek({
  iso,
  s,
  at,
}: {
  iso: string;
  s: DaySummary;
  at: { x: number; y: number; below: boolean };
}) {
  const p = s.picks;
  const tone = s.profit ? (s.profit > 0 ? "up" : "down") : "";
  const x = Math.max(PEEK_W / 2 + 6, Math.min(at.x, 300 - PEEK_W / 2 - 6)); // stay inside the calendar
  return (
    <div
      className={`cal-peek${at.below ? " below" : ""}`}
      style={{ left: x, top: at.y, ["--caret" as string]: `${at.x - x + PEEK_W / 2}px` }}
      role="tooltip"
      aria-hidden="true"
    >
      <div className="cal-peek-day">{fmtDay(iso)}</div>
      {p && (
        <div className="cal-peek-row main">
          <span>Your picks</span>
          <span className="peek-rec">{p.won + p.lost ? `${p.won}–${p.lost}` : "—"}</span>
          <b className={`peek-money ${tone}`}>
            {s.profit == null ? "—" : s.profit === 0 ? "Even" : fmtMoney(s.profit)}
          </b>
        </div>
      )}
      {p?.pending ? <div className="cal-peek-sub">{p.pending} still waiting on results</div> : null}
      {s.plays > 0 && (
        <div className="cal-peek-row">
          <span>Flow&apos;s plays</span>
          <span className="peek-rec">{s.won + s.lost ? `${s.won}–${s.lost}` : "—"}</span>
          <span className="peek-n">{s.plays} plays</span>
        </div>
      )}
    </div>
  );
}
