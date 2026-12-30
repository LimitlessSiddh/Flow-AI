import type { BoardBook } from "@flow/core";
import {
  DEFAULT_FILTERS,
  NO_NARROWING,
  type FilterState,
  type PickGroup,
  type PickOptions,
} from "../../../lib/filters";
import { RatingPicker } from "../../../components/RatingPicker";
import { ratingOn } from "../../../lib/ratingRange";
import { BigButton, Cell, Segmented, Sheet, Switch } from "../../phone-ui";

const MARKETS: { id: string; name: string }[] = [
  { id: "all", name: "All" },
  { id: "prop", name: "Props" },
  { id: "moneyline", name: "Money" },
  { id: "spread", name: "Spread" },
  { id: "total", name: "Total" },
];
const SIDES: { id: FilterState["side"]; name: string }[] = [
  { id: "all", name: "Both" },
  { id: "Over", name: "Over" },
  { id: "Under", name: "Under" },
];
const SORTS: { id: FilterState["sort"]; name: string }[] = [
  { id: "rank", name: "Best" },
  { id: "signal", name: "Signal" },
  { id: "value", name: "Value" },
  { id: "time", name: "Time" },
];

/** How many choices differ from a fresh board (sport and game live on the page, not here). */
export function filterCount(f: FilterState): number {
  const picked = Number(f.props.length > 0) + Number(f.positions.length > 0) + Number(ratingOn(f.rating));
  return (
    picked +
    (
      ["market", "side", "lines", "minSig", "watch", "savedOnly", "goodPrice", "onBook", "sort"] as const
    ).filter((k) => f[k] !== DEFAULT_FILTERS[k]).length
  );
}

/** Prop types or positions as buttons you can tap more than one of, under their sport when all are showing. */
function Picks({
  title,
  groups,
  value,
  onChange,
}: {
  title: string;
  groups: PickGroup[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  return groups.map((g) => {
    const name = groups.length > 1 ? `${g.league} ${title.toLowerCase()}` : title;
    return (
      <div key={g.league} role="group" aria-label={name}>
        <p className="m-group-label">{name}</p>
        <div className="m-picks">
          {g.options.map((o) => {
            const on = value.includes(o.id);
            return (
              <button
                key={o.id}
                type="button"
                aria-pressed={on}
                className={on ? "on" : o.n ? "" : "none"}
                onClick={() => onChange(on ? value.filter((id) => id !== o.id) : [...value, o.id])}
              >
                {o.label}
                <span>{o.n}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  });
}

/** The desktop's filter row as one sheet: segmented choices on top, switches below, a live count on the button. */
export function FilterSheet({
  open,
  onClose,
  f,
  set,
  shown,
  picks,
  books,
  book,
  onBook,
}: {
  open: boolean;
  onClose: () => void;
  f: FilterState;
  set: (p: Partial<FilterState>) => void;
  /** plays the list shows with these filters */
  shown: number;
  /** prop types and positions to offer; undefined while the board loads */
  picks?: PickOptions;
  books: BoardBook[];
  book?: BoardBook;
  onBook: (key: string) => void;
}) {
  const reset = () => set({ ...NO_NARROWING, sort: DEFAULT_FILTERS.sort });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filters"
      right={
        <button className="m-textbtn" disabled={!filterCount(f)} onClick={reset}>
          Reset
        </button>
      }
      cancel="Close"
      footer={
        <BigButton onClick={onClose}>
          Show {shown} {shown === 1 ? "play" : "plays"}
        </BigButton>
      }
    >
      {book && (
        <>
          <p className="m-group-label">Your sportsbook</p>
          <div className="m-group">
            <Cell label="Sportsbook">
              <select
                className="m-bookselect"
                aria-label="Sportsbook"
                value={book.key}
                onChange={(e) => onBook(e.target.value)}
              >
                {books.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.title}
                  </option>
                ))}
              </select>
            </Cell>
            <Cell label={`Only on ${book.title}`} sub="At the line Flow rated">
              <Switch
                label={`Only on ${book.title}`}
                checked={f.onBook}
                onChange={(onBook) => set({ onBook })}
              />
            </Cell>
          </div>
        </>
      )}
      <p className="m-group-label">Sort</p>
      <Segmented label="Sort" options={SORTS} value={f.sort} onChange={(sort) => set({ sort })} />
      <p className="m-group-label">Bet type</p>
      <Segmented label="Bet type" options={MARKETS} value={f.market} onChange={(market) => set({ market })} />
      {picks && (
        <>
          <Picks
            title="Prop type"
            groups={picks.props}
            value={f.props}
            onChange={(props) => set({ props })}
          />
          <Picks
            title="Position"
            groups={picks.positions}
            value={f.positions}
            onChange={(positions) => set({ positions })}
          />
        </>
      )}
      <p className="m-group-label">Side</p>
      <Segmented label="Side" options={SIDES} value={f.side} onChange={(side) => set({ side })} />
      <p className="m-group-label">Player rating</p>
      <RatingPicker value={f.rating} counts={picks?.ratings} onChange={(rating) => set({ rating })} />
      <p className="m-group-label">Flow Signal</p>
      <Segmented
        label="Flow Signal"
        options={[
          { id: "0", name: "Any" },
          { id: "65", name: "Warm and Hot" },
          { id: "80", name: "Hot only" },
        ]}
        value={String(f.minSig)}
        onChange={(v) => set({ minSig: Number(v) })}
      />
      <p className="m-group-label">Lines</p>
      <Segmented
        label="Lines"
        options={[
          { id: "all", name: "All" },
          { id: "book", name: "Real prices" },
          { id: "estimated", name: "Estimated" },
        ]}
        value={f.lines}
        onChange={(lines) => set({ lines })}
      />
      <p className="m-group-label">Show</p>
      <div className="m-group">
        <Cell label="Watch plays" sub="Thin, stale or uncertain evidence">
          <Switch label="Watch plays" checked={f.watch} onChange={(watch) => set({ watch })} />
        </Cell>
        <Cell label="Starred only">
          <Switch label="Starred only" checked={f.savedOnly} onChange={(savedOnly) => set({ savedOnly })} />
        </Cell>
        <Cell label="Good price only" sub="Flow's chance beats the price">
          <Switch
            label="Good price only"
            checked={f.goodPrice}
            onChange={(goodPrice) => set({ goodPrice })}
          />
        </Cell>
      </div>
    </Sheet>
  );
}
