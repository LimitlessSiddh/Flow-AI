import type { Board, BoardBook, Meta, OddsFormat, PlaySummary } from "@flow/core";
import { useCallback, useMemo, useRef, useState } from "react";
import { ResearchView } from "../components/research/ResearchView";
import { useOddsFormat, useTheme, type Theme } from "../hooks/prefs";
import { useBook } from "../hooks/book";
import { useBoard, useMeta, usePlayState } from "../hooks/queries";
import { useScan, type ScanProgress } from "../hooks/scan";
import { load, save } from "../lib/store";
import { PhoneBoard } from "./pages/PhoneBoard";
import { PhoneRecord } from "./pages/PhoneRecord";
import { PhoneScorecard } from "./pages/PhoneScorecard";
import { PhoneStarred } from "./pages/PhoneStarred";
import { PlayScreen } from "./pages/PlayScreen";
import { PhoneToast, TabBar } from "./phone-ui";
import { tabOf, type Tab } from "./tabs";

/** What every phone page gets from the shell. */
export interface PageProps {
  meta: Meta;
  today: string;
  /** the day on screen (today unless a past day was picked) */
  date: string;
  past: boolean;
  setDate: (iso: string) => void;
  board: Board | undefined;
  /** sportsbooks Flow has checked today, and the one you bet at */
  books: BoardBook[];
  book: BoardBook | undefined;
  setBook: (key: string) => void;
  boardError: Error | null;
  tz: string;
  fmt: OddsFormat;
  setFmt: (f: OddsFormat) => void;
  theme: Theme;
  toggleTheme: () => void;
  toast: (text: string, undo?: () => void) => void;
  go: (t: Tab) => void;
  openPlay: (id: string) => void;
  toggleStar: (p: PlaySummary) => void;
  scan: ScanProgress | null;
  runScan: () => void;
  settle: () => void;
  settling: boolean;
}

/** A short confirmation with an optional Undo. A counter keeps two identical messages apart. */
function useToast() {
  const [t, setT] = useState<{ text: string; undo?: () => void; n: number } | null>(null);
  const timer = useRef<number>(undefined);
  const n = useRef(0);
  const show = useCallback((text: string, undo?: () => void) => {
    setT({ text, undo, n: ++n.current });
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), undo ? 4500 : 2600);
  }, []);
  return { t, show, hide: () => setT(null) };
}

/** Flow on an iPhone: five tabs, sheets for choices, a pushed screen for each play's evidence. */
export function PhoneApp() {
  const { data: meta, error: metaErr } = useMeta();
  const today = meta?.today;
  const tz = meta?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [picked, setPicked] = useState<string | undefined>();
  const date = picked ?? today;
  const { data: rawBoard, error: boardErr } = useBoard(date);
  const past = !!date && !!today && date !== today;
  const { board, books, book, setBook } = useBook(rawBoard, meta, past);
  const { theme, toggle: toggleTheme } = useTheme();
  const [fmt, setFmt] = useOddsFormat(meta);
  const toast = useToast();
  const { scan, runScan, settle, settling } = useScan(date, toast.show);

  const [tab, setTab] = useState<Tab>(() => tabOf(load<string>("flow-view", "board")));
  const go = (t: Tab) => {
    setTab(t);
    save("flow-view", t);
    setPlay(null);
    scrollTo({ top: 0 });
  };
  const [play, setPlay] = useState<string | null>(null);

  const state = usePlayState();
  const toggleStar = useCallback(
    (p: PlaySummary) => {
      const prev = p.star;
      const back = prev ? { stage: prev.stage, cutReason: prev.reason } : { saved: false };
      state.mutate({ id: p.id, patch: { saved: !p.saved } });
      if (p.saved) toast.show(`Unstarred ${p.subject}.`, () => state.mutate({ id: p.id, patch: back }));
      else if (prev?.stage === "cut")
        toast.show(`Starred ${p.subject} again.`, () => state.mutate({ id: p.id, patch: back }));
      else toast.show(`Starred ${p.subject}.`, () => state.mutate({ id: p.id, patch: back }));
    },
    [state, toast.show], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const starred = useMemo(() => board?.plays.filter((p) => p.saved).length ?? 0, [board]);

  if (!meta || !date || !today) {
    return (
      <div className="m-app">
        <main className="m-page">
          {metaErr ? (
            <p className="m-err">
              <b>Can't reach Flow on your Mac.</b>
              Check the Mac is awake and Tailscale is on, then open Flow again.
            </p>
          ) : (
            <div className="m-loading" aria-busy="true" aria-label="Loading Flow" />
          )}
        </main>
      </div>
    );
  }

  const props: PageProps = {
    meta,
    today,
    date,
    past,
    setDate: (d) => {
      setPicked(d === today ? undefined : d);
      setPlay(null);
    },
    board,
    books,
    book,
    setBook,
    boardError: boardErr,
    tz,
    fmt,
    setFmt,
    theme,
    toggleTheme,
    toast: toast.show,
    go,
    openPlay: setPlay,
    toggleStar,
    scan,
    runScan,
    settle,
    settling,
  };

  return (
    <div className="m-app">
      <main className="m-page" key={tab}>
        {tab === "starred" ? (
          <PhoneStarred {...props} />
        ) : tab === "record" ? (
          <PhoneRecord {...props} />
        ) : tab === "research" ? (
          <ResearchView phone toast={toast.show} />
        ) : tab === "scorecard" ? (
          <PhoneScorecard {...props} />
        ) : (
          <PhoneBoard {...props} />
        )}
      </main>
      <PlayScreen
        id={play}
        back={tab === "starred" ? "Starred" : tab === "record" ? "My record" : "Board"}
        onBack={() => setPlay(null)}
        game={(id) => board?.games.find((g) => g.id === id)}
        past={past}
        fmt={fmt}
        tz={tz}
        book={book}
        preferredBook={meta.preferredBook ?? "Betway"}
        toast={toast.show}
      />
      <TabBar tab={tab} onTab={go} starred={starred} />
      <PhoneToast t={toast.t} onDone={toast.hide} />
    </div>
  );
}
