import { boardAtBook, type Board } from "@flow/core";
import { useMemo, useState } from "react";
import { load, save } from "../lib/store";

/** The sportsbook you bet at, and the board as that book sees it. The board's first book is the default. */
export function useBook(raw: Board | undefined) {
  const [key, setKey] = useState<string | null>(() => load<string | null>("flow-book", null));
  const books = raw?.books ?? [];
  const book = books.find((b) => b.key === key) ?? books[0];
  const board = useMemo(() => (raw ? boardAtBook(raw, book) : raw), [raw, book]);
  const setBook = (k: string) => {
    setKey(k);
    save("flow-book", k);
  };
  return { board, books, book, setBook };
}
