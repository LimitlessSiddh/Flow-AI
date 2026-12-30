import { Check } from "lucide-react";
import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import {
  ANY_RATING,
  moveEnd,
  RATING_HIGH,
  RATING_LOW,
  RATING_SHORTCUTS,
  ratingOn,
  ratingSentence,
  ratingWords,
  sameRating,
  type RatingCounts,
  type RatingRange,
} from "../lib/ratingRange";
import { FilterPop } from "./FilterPop";

type Props = { value: RatingRange; counts?: RatingCounts; onChange: (r: RatingRange) => void };
type End = "min" | "max";

const STEPS = RATING_HIGH - RATING_LOW + 1;
const TICKS = [60, 70, 80, 90, 99];
/** the middle of a rating's bar, as a share of the width */
const spot = (n: number) => `${((n - RATING_LOW + 0.5) / STEPS) * 100}%`;

/** A typed end of the range. Two digits apply at once; empty takes that limit off. */
function EndInput({ label, end, value, onChange }: { label: string; end: End } & Omit<Props, "counts">) {
  const [draft, setDraft] = useState<string | null>(null);
  const open = end === "min" ? RATING_LOW : RATING_HIGH;
  const apply = (text: string) => onChange(moveEnd(value, end, text ? Number(text) : open));
  return (
    <label>
      {label}
      <input
        type="text"
        inputMode="numeric"
        maxLength={2}
        placeholder="Any"
        value={draft ?? (value[end] === open ? "" : String(value[end]))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const text = e.target.value.replace(/\D/g, "");
          setDraft(text);
          if (text.length !== 1) apply(text);
        }}
        onBlur={() => {
          // one digit isn't an overall, so it goes back to what it was
          setDraft(null);
        }}
        onKeyDown={(e) => {
          const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
          if (e.key === "Enter") setDraft(null);
          if (!step) return;
          e.preventDefault();
          setDraft(null);
          onChange(moveEnd(value, end, value[end] + step));
        }}
      />
    </label>
  );
}

/** Pick any range of player overalls: drag either end, type a number, or tap a shortcut. */
export function RatingPicker({ value, counts, onChange }: Props) {
  const scale = useRef<HTMLDivElement>(null);
  const held = useRef<End | null>(null);
  const top = Math.max(1, ...(counts?.at ?? []));
  const inRange = (n: number) => n >= value.min && n <= value.max;
  const shown =
    (counts?.at.reduce((sum, n, i) => sum + (inRange(RATING_LOW + i) ? n : 0), 0) ?? 0) +
    (value.unrated ? (counts?.unrated ?? 0) : 0);

  const under = (e: PointerEvent) => {
    const box = scale.current!.getBoundingClientRect();
    const i = Math.floor(((e.clientX - box.left) / box.width) * STEPS);
    return RATING_LOW + Math.min(STEPS - 1, Math.max(0, i));
  };
  const drag = (e: PointerEvent) => {
    const end = held.current;
    if (!end) return;
    // an end stops at the other one while dragging, so the handle under your finger never swaps
    const n = end === "min" ? Math.min(under(e), value.max) : Math.max(under(e), value.min);
    if (n !== value[end]) onChange(moveEnd(value, end, n));
  };
  const grab = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    const n = under(e);
    const toMin = Math.abs(n - value.min);
    const toMax = Math.abs(n - value.max);
    held.current =
      toMin === toMax
        ? n > value.max || value.min === RATING_LOW
          ? "max"
          : "min"
        : toMin < toMax
          ? "min"
          : "max";
    e.currentTarget.setPointerCapture(e.pointerId);
    drag(e);
  };
  const drop = () => (held.current = null);

  return (
    <div className="rpick">
      <div
        className="rscale"
        ref={scale}
        onPointerDown={grab}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <div className="rbars" aria-hidden>
          {Array.from({ length: STEPS }, (_, i) => {
            const n = counts?.at[i] ?? 0;
            return (
              <i
                key={i}
                className={inRange(RATING_LOW + i) ? "in" : ""}
                style={{ height: n ? `${Math.max(8, (n / top) * 100)}%` : 0 }}
              />
            );
          })}
        </div>
        <div
          className="rtrack"
          style={{ "--from": spot(value.min), "--to": spot(value.max) } as CSSProperties}
        >
          {(["min", "max"] as const).map((end) => (
            <span key={end} className="rhandle" style={{ left: spot(value[end]) }}>
              <input
                type="range"
                min={RATING_LOW}
                max={RATING_HIGH}
                value={value[end]}
                aria-label={end === "min" ? "Lowest rating" : "Highest rating"}
                onChange={(e) => onChange(moveEnd(value, end, Number(e.target.value)))}
              />
            </span>
          ))}
        </div>
        <div className="rticks" aria-hidden>
          {TICKS.map((n) => (
            <span key={n} style={{ left: spot(n) }}>
              {n}
            </span>
          ))}
        </div>
      </div>
      <div className="rends">
        <EndInput label="From" end="min" value={value} onChange={onChange} />
        <EndInput label="To" end="max" value={value} onChange={onChange} />
        <output>
          <b>{shown}</b> {shown === 1 ? "play" : "plays"}
        </output>
      </div>
      <div className="rcuts" role="group" aria-label="Shortcuts">
        {RATING_SHORTCUTS.map((s) => {
          const on = sameRating(value, s.range);
          return (
            <button
              key={s.name}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? ANY_RATING : s.range)}
            >
              {s.name}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        role="checkbox"
        aria-checked={value.unrated}
        className="fopt"
        onClick={() => onChange({ ...value, unrated: !value.unrated })}
      >
        <span className="box">{value.unrated && <Check className="ico" aria-hidden />}</span>
        <span>Players with no rating</span>
        <span className="n">{counts?.unrated ?? 0}</span>
      </button>
    </div>
  );
}

/** The picker behind a button in the desktop filter row. */
export function RatingMenu(props: Props) {
  return (
    <FilterPop
      label="Rating"
      title="Player rating"
      said={ratingWords(props.value)}
      spoken={ratingSentence(props.value)}
      on={ratingOn(props.value)}
      onClear={() => props.onChange(ANY_RATING)}
      className="fpop rpop"
    >
      <RatingPicker {...props} />
      <p className="rnote">Overall in NBA 2K, Madden or EA NHL. 60 includes anyone lower.</p>
    </FilterPop>
  );
}
