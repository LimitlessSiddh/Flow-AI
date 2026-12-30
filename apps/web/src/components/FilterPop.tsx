import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as Key, type ReactNode } from "react";

/** The button and floating panel every filter menu shares. Escape or a click away closes it. */
export function FilterPop({
  label,
  title,
  said,
  spoken = said,
  on,
  onClear,
  onArrow,
  className = "fpop",
  children,
}: {
  label: string;
  /** the panel's heading, e.g. "Prop type" */
  title: string;
  /** what's picked, shown on the button */
  said: string;
  /** what's picked, in full, for a screen reader */
  spoken?: string;
  on: boolean;
  onClear: () => void;
  /** up or down pressed while open: move through the options */
  onArrow?: (step: 1 | -1, root: HTMLElement) => void;
  className?: string;
  children: ReactNode;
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

  const keys = (e: Key) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || (open && !onArrow)) return;
    e.preventDefault();
    if (!open) setOpen(true);
    else if (root.current) onArrow?.(step, root.current);
  };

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
        className={on ? "fbtn on" : "fbtn"}
        aria-expanded={open}
        aria-controls={id}
        aria-label={`${title}: ${spoken}`}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
        <b>{said}</b>
        <ChevronDown className="ico" aria-hidden />
      </button>
      {open && (
        <div className={className} id={id} role="group" aria-label={title}>
          <div className="fpop-h">
            <span>{title}</span>
            {on && (
              <button
                type="button"
                onClick={() => {
                  onClear();
                  btn.current?.focus();
                }}
              >
                Clear
              </button>
            )}
          </div>
          {children}
        </div>
      )}
    </div>
  );
}
