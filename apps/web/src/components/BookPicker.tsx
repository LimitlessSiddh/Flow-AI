import type { Board, BoardBook } from "@flow/core";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { fmtTime } from "../lib/format";

/** How many of the day's plays a book has at Flow's line. */
export const onBookCount = (board: Board, key: string) =>
  board.plays.filter((p) => !p.dismissed && p.books?.[key]?.state === "on").length;

/** The book column's heading. Opens the list of sportsbooks, so one choice changes the whole board. */
export function BookPicker({
  board,
  books,
  book,
  tz,
  onBook,
  only,
  onOnly,
}: {
  board: Board;
  books: BoardBook[];
  book: BoardBook;
  tz: string;
  onBook: (key: string) => void;
  only: boolean;
  onOnly: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const keys = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation(); // don't also close the play behind the menu
      setOpen(false);
      btn.current?.focus();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    const radio = (e.target as HTMLElement).closest('[role="radio"]');
    if (!step || !radio) return;
    e.preventDefault();
    const next = books[(books.findIndex((b) => b.key === book.key) + step + books.length) % books.length]!;
    onBook(next.key);
    root.current?.querySelector<HTMLElement>(`[data-book="${next.key}"]`)?.focus();
  };

  return (
    <div className="bkpick" ref={root} onKeyDown={keys}>
      <button
        ref={btn}
        type="button"
        className="bkbtn"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`Your sportsbook: ${book.title}. Change`}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{book.title}</span>
        <ChevronDown className="ico" aria-hidden />
      </button>
      {open && (
        <div className="bkmenu" id={id}>
          <p id={`${id}-t`}>Your sportsbook</p>
          <div role="radiogroup" aria-labelledby={`${id}-t`}>
            {books.map((b) => {
              const n = onBookCount(board, b.key);
              return (
                <button
                  key={b.key}
                  type="button"
                  role="radio"
                  aria-checked={b.key === book.key}
                  tabIndex={b.key === book.key ? 0 : -1}
                  data-book={b.key}
                  onClick={() => {
                    onBook(b.key);
                    setOpen(false);
                    btn.current?.focus();
                  }}
                >
                  <Check className="ico" aria-hidden />
                  <span>
                    <b>{b.title}</b>
                    <small>{b.checkedAt ? `Checked ${fmtTime(b.checkedAt, tz)}` : "Not checked yet"}</small>
                  </span>
                  <span className="n">
                    {n} {n === 1 ? "play" : "plays"}
                  </span>
                </button>
              );
            })}
          </div>
          <label className="check">
            <input type="checkbox" checked={only} onChange={(e) => onOnly(e.target.checked)} /> Only show
            plays on {book.title}
          </label>
        </div>
      )}
    </div>
  );
}
