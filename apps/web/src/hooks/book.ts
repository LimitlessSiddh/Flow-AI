import { boardAtBook, type Board, type Meta } from "@flow/core";
import { useMemo, useState } from "react";
import { api } from "../api/client";

/**
 * The sportsbook you bet at, and the board as that book sees it. Saved on the server, so the desktop and the
 * phone agree and a logged bet gets the price you saw. A past day with no book checks shows no book column.
 */
export function useBook(raw: Board | undefined, meta: Meta | undefined, past: boolean) {
  const [picked, setPicked] = useState<string | null>(null);
  const key = picked ?? meta?.settings.book;
  const all = raw?.books ?? [];
  const books = past ? all.filter((b) => b.checkedAt) : all;
  const book = books.find((b) => b.key === key) ?? books[0];
  const board = useMemo(() => (raw ? boardAtBook(raw, book) : raw), [raw, book]);
  const setBook = (k: string) => {
    setPicked(k);
    api.saveSettings({ book: k }).catch(() => {});
  };
  return { board, books, book, setBook };
}
