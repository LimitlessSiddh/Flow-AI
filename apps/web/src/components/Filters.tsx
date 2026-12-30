import type { FilterState, PickOptions } from "../lib/filters";
import { FilterMenu } from "./FilterMenu";
import { Hint } from "./Hint";
import { RatingMenu } from "./RatingPicker";

export function Filters({
  f,
  set,
  picks,
  searching = false,
}: {
  f: FilterState;
  set: (p: Partial<FilterState>) => void;
  /** a search looks across every sport, so the sport tabs rest while it's on */
  searching?: boolean;
  /** prop types and positions to offer, with how many plays each has; undefined while the board loads */
  picks?: PickOptions;
}) {
  return (
    <div className="filters">
      <div className="frow">
        <Hint on={searching} text="Search looks at every sport. Clear it to pick one.">
          <div className="tabs" role="group" aria-label="League">
            {["All", "NBA", "NFL", "NHL"].map((l) => (
              <button
                key={l}
                aria-pressed={searching ? l === "All" : f.league === l}
                disabled={searching}
                onClick={() => set({ league: l, game: "all" })}
              >
                {l}
              </button>
            ))}
          </div>
        </Hint>
        <Hint on={searching} text="Search has its own bet tabs. Clear it to use Market.">
          <label className="sel">
            Market
            <select
              value={searching ? "all" : f.market}
              disabled={searching}
              onChange={(e) => set({ market: e.target.value })}
            >
              <option value="all">All</option>
              <option value="prop">Player props</option>
              <option value="moneyline">Moneyline</option>
              <option value="spread">Spread</option>
              <option value="total">Game total</option>
            </select>
          </label>
        </Hint>
        <FilterMenu
          label="Prop"
          title="Prop type"
          groups={picks?.props}
          value={f.props}
          onChange={(props) => set({ props })}
        />
        <FilterMenu
          label="Position"
          title="Position"
          groups={picks?.positions}
          value={f.positions}
          onChange={(positions) => set({ positions })}
        />
        <label className={f.side === "all" ? "sel" : "sel on"}>
          Side
          <select value={f.side} onChange={(e) => set({ side: e.target.value as FilterState["side"] })}>
            <option value="all">Both</option>
            <option value="Over">Over</option>
            <option value="Under">Under</option>
          </select>
        </label>
      </div>
      <div className="frow">
        <label className="sel">
          Lines
          <select
            value={f.lines}
            onChange={(e) => {
              const lines = e.target.value as FilterState["lines"];
              // an estimated line has no price, so Good price would empty the list
              set(lines === "estimated" ? { lines, goodPrice: false } : { lines });
            }}
          >
            <option value="all">All</option>
            <option value="book">Real prices</option>
            <option value="estimated">Estimated</option>
          </select>
        </label>
        <label className="sel">
          Signal
          <select value={f.minSig} onChange={(e) => set({ minSig: Number(e.target.value) })}>
            <option value={0}>Any</option>
            <option value={65}>Warm and Hot</option>
            <option value={80}>Hot only</option>
          </select>
        </label>
        <RatingMenu value={f.rating} counts={picks?.ratings} onChange={(rating) => set({ rating })} />
        <Hint text="Watch plays carry a warning: thin sample, injury news, an old price or a big favorite.">
          <label className="check">
            <input type="checkbox" checked={!f.watch} onChange={(e) => set({ watch: !e.target.checked })} />{" "}
            Hide Watch
          </label>
        </Hint>
        <label className="check">
          <input
            type="checkbox"
            checked={f.savedOnly}
            onChange={(e) => set({ savedOnly: e.target.checked })}
          />{" "}
          Starred
        </label>
        <Hint
          on={f.lines === "estimated"}
          text="Estimated lines have no price yet, so none can be a good price."
        >
          <label className="check">
            <input
              type="checkbox"
              checked={f.goodPrice}
              disabled={f.lines === "estimated"}
              onChange={(e) => set({ goodPrice: e.target.checked })}
            />{" "}
            Good price
          </label>
        </Hint>
        <label className="sel fsort">
          <span className="fsort-word">Sort</span>
          <select value={f.sort} onChange={(e) => set({ sort: e.target.value as FilterState["sort"] })}>
            <option value="rank">Best first</option>
            <option value="signal">Flow Signal</option>
            <option value="value">Bet value</option>
            <option value="time">Start time</option>
          </select>
        </label>
      </div>
    </div>
  );
}
