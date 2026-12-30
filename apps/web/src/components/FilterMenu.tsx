import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { PickGroup } from "../lib/filters";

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
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    // on the page, not the menu: Safari doesn't focus a button you click, so the menu never hears the key
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation(); // don't also close the play or end the search behind the menu
      setOpen(false);
      btn.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const keys = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    if (!open) return setOpen(true);
    const items = [...(root.current?.querySelectorAll<HTMLElement>('[role="checkbox"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length]?.focus();
  };

  const names = groups.flatMap((g) =>
    g.options
      .filter((o) => value.includes(o.id))
      .map((o) => (groups.length > 1 ? `${g.league} ${o.label}` : o.label)),
  );
  const said = !names.length ? "Any" : names.length === 1 ? names[0] : `${names.length} picked`;

  return (
    <div
      className="fmenu"
      ref={root}
      onKeyDown={keys}
      onBlur={(e) => {
        if (e.relatedTarget && !root.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={btn}
        type="button"
        className={value.length ? "fbtn on" : "fbtn"}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${title}: ${names.length ? names.join(", ") : "Any"}`}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <b>{said}</b>
        <ChevronDown className="ico" aria-hidden />
      </button>
      {open && (
        <div className="fpop" id={id} role="group" aria-label={title}>
          <div className="fpop-h">
            <span>{title}</span>
            {value.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChange([]);
                  btn.current?.focus();
                }}
              >
                Clear
              </button>
            )}
          </div>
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
        </div>
      )}
    </div>
  );
}
