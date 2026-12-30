import { Check } from "lucide-react";
import type { PickGroup } from "../lib/filters";
import { FilterPop } from "./FilterPop";

const moveFocus = (step: 1 | -1, root: HTMLElement) => {
  const items = [...root.querySelectorAll<HTMLElement>('[role="checkbox"]')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length]?.focus();
};

/**
 * A filter you can pick more than one thing from. The menu stays open while you tick, every option says how many
 * plays it has, and options sit under their sport when more than one is showing.
 */
export function FilterMenu({
  label,
  title,
  groups = [],
  value,
  onChange,
}: {
  label: string;
  /** the menu's heading, e.g. "Prop type" */
  title: string;
  groups?: PickGroup[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const names = groups.flatMap((g) =>
    g.options
      .filter((o) => value.includes(o.id))
      .map((o) => (groups.length > 1 ? `${g.league} ${o.label}` : o.label)),
  );
  return (
    <FilterPop
      label={label}
      title={title}
      said={!names.length ? "Any" : names.length === 1 ? names[0]! : `${names.length} picked`}
      spoken={names.join(", ") || "Any"}
      on={value.length > 0}
      onClear={() => onChange([])}
      onArrow={moveFocus}
    >
      {groups.map((g) => (
        <div key={g.league} role="group" aria-label={g.league}>
          {groups.length > 1 && <p>{g.league}</p>}
          {g.options.map((o) => {
            const on = value.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                className={o.n || on ? "fopt" : "fopt none"}
                onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}
              >
                <span className="box">{on && <Check className="ico" aria-hidden />}</span>
                <span>{o.label}</span>
                <span className="n" aria-label={`${o.n} ${o.n === 1 ? "play" : "plays"}`}>
                  {o.n}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      {!groups.length && <p>No games on this day.</p>}
    </FilterPop>
  );
}
