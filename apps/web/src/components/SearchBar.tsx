import type { Board } from "@flow/core";
import { ListFilter, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  entityHas,
  marketHas,
  matchEntities,
  MARKET_WORDS,
  nearest,
  norm,
  parseQuery,
  type MarketWord,
  type SearchEntity,
  type SearchQuery,
} from "../lib/search";
import { load, save } from "../lib/store";
import { TeamLogo } from "./TeamLogo";

type Opt = { kind: "who"; e: SearchEntity } | { kind: "bet"; m: MarketWord; n: number };

const RECENT = "flow-search-recent";
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Bolds the part of a name that matches what's typed. */
function Mark({ name, text }: { name: string; text: string }) {
  const first = text.split(" ")[0] ?? "";
  const n = norm(name);
  const at = first ? n.split(" ").findIndex((w) => w.startsWith(first)) : -1;
  if (at < 0) return <>{name}</>;
  // position of that word in the original name (norm keeps word count for names)
  const parts = name.split(/(\s+|-)/);
  let w = -1;
  return (
    <>
      {parts.map((part, i) => {
        if (/^(\s+|-)$/.test(part)) return part;
        w++;
        if (w !== at) return <span key={i}>{part}</span>;
        return (
          <span key={i}>
            <mark>{part.slice(0, first.length)}</mark>
            {part.slice(first.length)}
          </span>
        );
      })}
    </>
  );
}

/** The Board's search: type a player or team, pick from the list, then narrow with a bet word. */
export function SearchBar({
  board,
  index,
  q,
  onChange,
}: {
  board: Board;
  index: SearchEntity[];
  q: SearchQuery;
  onChange: (q: SearchQuery) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const [recent, setRecent] = useState<string[]>(() => load<string[]>(RECENT, []));
  const picked = q.pick ? index.find((e) => e.key === q.pick) : undefined;

  // "/" or Cmd/Ctrl+K jumps to search from anywhere on the Board
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey))) {
        if (document.querySelector("dialog[open]")) return;
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);

  const counts = useMemo(() => {
    const c = new Map<string, { n: number; top: number }>();
    for (const e of index) {
      const ps = board.plays.filter((p) => !p.dismissed && entityHas(e, p, board));
      c.set(e.key, { n: ps.length, top: Math.max(0, ...ps.map((p) => p.signal ?? 0)) });
    }
    return c;
  }, [board, index]);

  const { text, markets } = parseQuery(q.text);
  const opts: Opt[] = useMemo(() => {
    if (picked) {
      const typed = norm(q.text);
      return MARKET_WORDS.map(([ws, m]) => ({ ws, m }))
        .filter(({ ws, m }) => !markets.includes(m) && (!typed || ws.some((w) => w.startsWith(typed))))
        .map(({ m }) => ({
          kind: "bet" as const,
          m,
          n: board.plays.filter((p) => !p.dismissed && entityHas(picked, p, board) && marketHas(m, p)).length,
        }))
        .filter((o) => o.n > 0)
        .slice(0, 6);
    }
    if (!text)
      return recent
        .map((k) => index.find((e) => e.key === k))
        .filter((e): e is SearchEntity => !!e)
        .slice(0, 5)
        .map((e) => ({ kind: "who" as const, e }));
    return matchEntities(index, text)
      .slice(0, 8)
      .map((e) => ({ kind: "who" as const, e }));
  }, [picked, q.text, text, markets, index, recent, board]);
  // first time in, with nothing recent: a few searches that work on today's board
  const tries = useMemo(() => {
    if (picked || text || opts.length) return [];
    const live = board.plays.filter((p) => !p.dismissed).sort((a, b) => (b.signal ?? 0) - (a.signal ?? 0));
    const player = live.find((p) => p.kind === "prop")?.subject;
    const spread = live.find((p) => p.kind === "spread");
    const team = spread && index.find((e) => e.type === "team" && e.code === spread.team);
    return [player, team && `${team.short} spread`, "overs"].filter((x): x is string => !!x);
  }, [picked, text, opts.length, board, index]);
  const cur = Math.min(sel, Math.max(0, opts.length - 1));
  const miss = !picked && text.length >= 2 && !opts.length;
  const near = miss ? nearest(index, text) : undefined;
  const showList = open && (opts.length > 0 || miss || tries.length > 0);

  const pick = (o: Opt | undefined) => {
    if (!o) return;
    if (o.kind === "who") {
      const next = [o.e.key, ...recent.filter((k) => k !== o.e.key)].slice(0, 8);
      setRecent(next);
      save(RECENT, next);
      // bet words already typed stay: "lakers spread" → [Lakers] spread
      onChange({ pick: o.e.key, text: markets.map((m) => m.label.toLowerCase()).join(" ") });
    } else
      onChange({
        ...q,
        text: [...markets.map((m) => m.label.toLowerCase()), o.m.label.toLowerCase()].join(" "),
      });
    setSel(0);
    setOpen(!!(o.kind === "who"));
    input.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && showList) {
      e.preventDefault();
      setSel((cur + 1) % Math.max(1, opts.length));
    } else if (e.key === "ArrowUp" && showList) {
      e.preventDefault();
      setSel((cur - 1 + opts.length) % Math.max(1, opts.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (showList && opts[cur]) pick(opts[cur]);
      else setOpen(false);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      if (showList) setOpen(false);
      else if (q.text || q.pick) onChange({ text: "", pick: null });
      else input.current?.blur();
    } else if (e.key === "Backspace" && !q.text && picked) {
      onChange({ text: "", pick: null });
    }
  };

  return (
    <div className="srch" ref={box}>
      <div className={`srch-box ${q.text || picked ? "on" : ""}`} onClick={() => input.current?.focus()}>
        <Search className="ico srch-i" aria-hidden="true" />
        {picked && (
          <span className="srch-chip">
            {picked.team && <TeamLogo team={picked.team} size={18} />}
            <span>{picked.short}</span>
            <button
              type="button"
              className="srch-x"
              aria-label={`Remove ${picked.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange({ text: q.text, pick: null });
                input.current?.focus();
              }}
            >
              <X className="ico" />
            </button>
          </span>
        )}
        <input
          ref={input}
          id="board-search"
          type="text"
          role="combobox"
          aria-label="Search plays by player or team"
          aria-expanded={showList}
          aria-controls="board-search-list"
          aria-activedescendant={showList && opts.length ? `srch-o${cur}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder={picked ? "Narrow it: points, spread, over…" : "Search a player or team"}
          value={q.text}
          onChange={(e) => {
            onChange({ ...q, text: e.target.value });
            setSel(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
        />
        {q.text || picked ? (
          <button
            type="button"
            className="srch-clear"
            onClick={(e) => {
              e.stopPropagation();
              onChange({ text: "", pick: null });
              input.current?.focus();
            }}
          >
            Clear
          </button>
        ) : (
          <span className="srch-keys" aria-hidden="true">
            <kbd>/</kbd>
            <span>or</span>
            <kbd>{isMac ? "⌘" : "Ctrl"}</kbd>
            <kbd>K</kbd>
          </span>
        )}
      </div>
      {showList && (
        <div className="srch-list" id="board-search-list" role="listbox" aria-label="Suggestions">
          {tries.length > 0 ? (
            <div className="srch-try">
              <span>Try</span>
              {tries.map((t) => (
                <button
                  key={t}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onChange({ text: t, pick: null })}
                >
                  {t}
                </button>
              ))}
            </div>
          ) : miss ? (
            <div className="srch-none">
              <b>No one called “{q.text.trim()}” on this board.</b>
              {near ? (
                <>
                  {" "}
                  Did you mean{" "}
                  <button type="button" className="linkbtn" onClick={() => pick({ kind: "who", e: near })}>
                    {near.name}
                  </button>
                  ?
                </>
              ) : (
                " Flow only lists players and teams in this day's games."
              )}
            </div>
          ) : (
            <>
              {picked && <div className="srch-h">Narrow {picked.short}</div>}
              {!picked && !text && <div className="srch-h">Recent</div>}
              {opts.map((o, i) => {
                const prev = opts[i - 1];
                const head =
                  o.kind === "who" && text && (!prev || prev.kind !== "who" || prev.e.type !== o.e.type) ? (
                    <div className="srch-h">{o.e.type === "team" ? "Teams" : "Players"}</div>
                  ) : null;
                const c = o.kind === "who" ? counts.get(o.e.key) : undefined;
                return (
                  <div key={o.kind === "who" ? o.e.key : o.m.key}>
                    {head}
                    <button
                      type="button"
                      role="option"
                      id={`srch-o${i}`}
                      className="srch-o"
                      aria-selected={i === cur}
                      onMouseEnter={() => setSel(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(o)}
                    >
                      {o.kind === "who" ? (
                        <>
                          <TeamLogo team={o.e.team} size={26} />
                          <span className="srch-n">
                            <span className="nm">
                              <Mark name={o.e.name} text={text} />
                            </span>
                            <span className="mt">
                              {o.e.type === "team"
                                ? `${o.e.league} team`
                                : `${o.e.code ?? ""} · ${o.e.league}`}
                            </span>
                          </span>
                          <span className="srch-c">
                            <b>{c?.n ?? 0}</b> {c?.n === 1 ? "play" : "plays"}
                            {!!c?.top && (
                              <span
                                className={`srch-best ${c.top >= 80 ? "hot" : ""}`}
                                title="Best Flow Signal"
                              >
                                {c.top}
                              </span>
                            )}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="srch-bi">
                            <ListFilter className="ico" />
                          </span>
                          <span className="srch-n">
                            <span className="nm">{o.m.label}</span>
                          </span>
                          <span className="srch-c">
                            <b>{o.n}</b> {o.n === 1 ? "play" : "plays"}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
              <div className="srch-foot" aria-hidden="true">
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> move
                </span>
                <span>
                  <kbd>Enter</kbd> pick
                </span>
                <span>
                  <kbd>Esc</kbd> close
                </span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
