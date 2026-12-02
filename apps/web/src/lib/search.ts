import type { Board, BoardTeam, PlaySummary } from "@flow/core";

/**
 * Board search. Runs in the browser on the plays already loaded, so results change on every keystroke.
 * A query is a player or team ("luka", "lakers", "LAL", "leafs") plus optional bet words ("spread", "points", "over").
 * It only picks which plays to show; it never changes a number on them.
 */

export type EntityType = "player" | "team";
export interface SearchEntity {
  key: string;
  type: EntityType;
  name: string;
  /** short name for the chip: "Lakers", "Luka Dončić" */
  short: string;
  /** team code (the player's team for a player) */
  code: string | null;
  team: BoardTeam | undefined;
  league: string;
  aliases: string[];
}
export interface MarketWord {
  key: string;
  label: string;
  kind?: string;
  stats?: string[];
  side?: "Over" | "Under";
}

/** Lowercase, no accents or punctuation: "Dončić" → "doncic", "Karl-Anthony" → "karl anthony". */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/o\/u/g, "ou")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Two-word team nicknames, so "Toronto Maple Leafs" also answers to "maple leafs".
const TWO_WORD = ["maple leafs", "red wings", "golden knights", "blue jackets", "trail blazers"];
// What people call teams that the name and code don't cover.
const TEAM_ALIASES: Record<string, string[]> = {
  "los angeles lakers": ["la lakers", "lake show"],
  "los angeles clippers": ["la clippers", "clips"],
  "new york knicks": ["nyk"],
  "toronto maple leafs": ["leafs"],
  "detroit red wings": ["wings"],
  "vegas golden knights": ["vegas", "knights"],
  "colorado avalanche": ["avs"],
  "montreal canadiens": ["habs"],
  "philadelphia 76ers": ["sixers"],
  "boston celtics": ["celts"],
  "denver nuggets": ["nugs"],
  "golden state warriors": ["dubs", "gsw"],
  "tampa bay buccaneers": ["bucs"],
  "san francisco 49ers": ["niners"],
  "kansas city chiefs": ["kc"],
};
// Player nicknames. Last names and first names already match on their own.
const PLAYER_ALIASES: Record<string, string[]> = {
  "nikola jokic": ["joker"],
  "lebron james": ["bron", "king james"],
  "karl anthony towns": ["kat"],
  "shai gilgeous alexander": ["sga"],
  "giannis antetokounmpo": ["greek freak"],
  "stephen curry": ["steph", "chef curry"],
  "victor wembanyama": ["wemby"],
  "anthony davis": ["ad"],
  "christian mccaffrey": ["cmc"],
  "connor mcdavid": ["mcjesus"],
};

/** Bet words in a query. They narrow the results instead of naming who. */
export const MARKET_WORDS: [string[], MarketWord][] = [
  [["moneyline", "ml", "win", "to win"], { key: "moneyline", label: "Moneyline", kind: "moneyline" }],
  [["spread", "ats", "handicap"], { key: "spread", label: "Spread", kind: "spread" }],
  [["total", "totals", "ou", "over under"], { key: "total", label: "Game total", kind: "total" }],
  [["props", "prop", "player props"], { key: "prop", label: "Player props", kind: "prop" }],
  [["points", "pts", "point"], { key: "points", label: "Points", stats: ["points"] }],
  [["rebounds", "reb", "rebs", "boards"], { key: "rebounds", label: "Rebounds", stats: ["rebounds"] }],
  [["assists", "ast", "asts", "dimes"], { key: "assists", label: "Assists", stats: ["assists"] }],
  [["threes", "3s", "3pm", "3pt", "three"], { key: "threes", label: "Threes", stats: ["threes"] }],
  [["passing yards", "passing", "pass yds"], { key: "passYds", label: "Passing yards", stats: ["passYds"] }],
  [["rushing yards", "rushing", "rush yds"], { key: "rushYds", label: "Rushing yards", stats: ["rushYds"] }],
  [
    ["receiving yards", "receiving", "rec yds"],
    { key: "recYds", label: "Receiving yards", stats: ["recYds"] },
  ],
  [["receptions", "catches"], { key: "receptions", label: "Receptions", stats: ["receptions"] }],
  [["touchdown", "td", "tds", "anytime td"], { key: "anytimeTd", label: "Touchdowns", stats: ["anytimeTd"] }],
  [["shots", "sog", "shots on goal"], { key: "shots", label: "Shots on goal", stats: ["shots"] }],
  [["goals", "goal", "anytime goal", "scorer"], { key: "goals", label: "Goals", stats: ["goals"] }],
  [["overs", "over"], { key: "over", label: "Overs", side: "Over" }],
  [["unders", "under"], { key: "under", label: "Unders", side: "Under" }],
];

/** Edit distance, cut short once it passes `max`. */
export function lev(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, cur[j]!);
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** A typo of a word or of its start: "lukka" → "luka", "jokcic" → "jokic". Short words must be exact. */
function typo(t: string, w: string): boolean {
  if (t.length < 4) return false;
  const max = t.length >= 7 ? 2 : 1;
  return lev(t, w, max) <= max || lev(t, w.slice(0, t.length), max) <= max;
}

/** Players and teams on the board, each with the names people might type. */
export function buildIndex(board: Board): SearchEntity[] {
  const out: SearchEntity[] = [];
  const teams = new Map<string, { team: BoardTeam; league: string }>();
  for (const g of board.games)
    for (const t of [g.away, g.home])
      if (!teams.has(t.code)) teams.set(t.code, { team: t, league: g.league });
  for (const [code, { team, league }] of teams) {
    const full = norm(team.name);
    const nick = TWO_WORD.find((n) => full.endsWith(` ${n}`)) ?? full.split(" ").at(-1) ?? full;
    const city = full.slice(0, full.length - nick.length).trim();
    out.push({
      key: `t:${code}`,
      type: "team",
      name: team.name,
      short: nick.replace(/\b\w/g, (c) => c.toUpperCase()),
      code,
      team,
      league,
      aliases: [...new Set([full, nick, city, norm(code), ...(TEAM_ALIASES[full] ?? [])].filter(Boolean))],
    });
  }
  const seen = new Set<string>();
  for (const p of board.plays) {
    if (p.kind !== "prop" || seen.has(p.subject)) continue;
    seen.add(p.subject);
    const full = norm(p.subject);
    const last = full.split(" ").at(-1)!;
    out.push({
      key: `p:${p.subject}`,
      type: "player",
      name: p.subject,
      short: p.subject,
      code: p.team,
      team: p.team ? teams.get(p.team)?.team : undefined,
      league: p.league,
      aliases: [...new Set([full, last, ...(PLAYER_ALIASES[full] ?? [])])],
    });
  }
  return out;
}

/** Splits a query into who it names and the bet words that narrow it. */
export function parseQuery(q: string): { text: string; markets: MarketWord[] } {
  let t = ` ${norm(q)} `;
  const markets: MarketWord[] = [];
  // longest phrases first, so "over under" isn't read as "over"
  const words = MARKET_WORDS.flatMap(([ws, m]) => ws.map((w) => [w, m] as const)).sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [w, m] of words) {
    if (!t.includes(` ${w} `)) continue;
    t = t.replace(` ${w} `, " ");
    if (!markets.includes(m)) markets.push(m);
  }
  return { text: t.replace(/\s+/g, " ").trim(), markets };
}

/** How well an entity matches the name part of a query, 0 to 100. */
export function score(e: SearchEntity, raw: string): number {
  const text = norm(raw);
  if (text.length < 2) return 0;
  const qt = text.split(" ");
  let best = 0;
  for (const a of e.aliases) {
    if (a === text) return 100;
    if (a.startsWith(text)) best = Math.max(best, 90);
    const aw = a.split(" ");
    if (qt.every((t) => aw.some((w) => w.startsWith(t)))) best = Math.max(best, 80);
    else if (qt.every((t) => aw.some((w) => w.startsWith(t) || typo(t, w)))) best = Math.max(best, 60);
  }
  return best;
}

/** Best matches first; on a tie teams come before players. */
export function matchEntities(index: SearchEntity[], text: string): SearchEntity[] {
  return index
    .map((e) => ({ e, s: score(e, text) }))
    .filter((x) => x.s > 0)
    .sort(
      (a, b) =>
        b.s - a.s ||
        Number(a.e.type !== "team") - Number(b.e.type !== "team") ||
        a.e.name.localeCompare(b.e.name),
    )
    .map((x) => x.e);
}

/** A player's props, or for a team: its players' props plus every game line in its games, both sides. */
export function entityHas(e: SearchEntity, p: PlaySummary, board: Board): boolean {
  if (e.type === "player") return p.kind === "prop" && p.subject === e.name;
  if (p.team === e.code) return true;
  if (p.kind === "prop") return false;
  const g = board.games.find((x) => x.id === p.gameId);
  return !!g && (g.home.code === e.code || g.away.code === e.code);
}

export const marketHas = (m: MarketWord, p: PlaySummary) =>
  (!m.kind || p.kind === m.kind) &&
  (!m.stats || (p.stat != null && m.stats.includes(p.stat))) &&
  (!m.side || p.side === m.side);

export interface SearchQuery {
  /** what's typed in the box */
  text: string;
  /** a player or team picked from the suggestions */
  pick: string | null;
}
export const EMPTY_SEARCH: SearchQuery = { text: "", pick: null };

export interface SearchResult {
  active: boolean;
  /** who the results are for: the picked entity, or the closest matches to what's typed */
  who: SearchEntity[];
  markets: MarketWord[];
  /** ids of matching plays */
  ids: Set<string>;
}

export function runSearch(board: Board, index: SearchEntity[], q: SearchQuery): SearchResult {
  const { text, markets } = parseQuery(q.text);
  const picked = q.pick ? index.find((e) => e.key === q.pick) : undefined;
  let who: SearchEntity[] = [];
  if (picked) who = [picked];
  else if (text.length >= 2) {
    const m = matchEntities(index, text);
    // keep the clear winners: "lakers" is one team, "ny" is the Knicks and the Rangers
    const top = m.length ? score(m[0]!, text) : 0;
    who = m.filter((e) => score(e, text) >= top - 10);
  }
  const active = !!picked || text.length >= 2 || markets.length > 0;
  let plays = board.plays;
  if (picked || text.length >= 2) plays = plays.filter((p) => who.some((e) => entityHas(e, p, board)));
  for (const m of markets) plays = plays.filter((p) => marketHas(m, p));
  return { active, who, markets, ids: new Set(plays.map((p) => p.id)) };
}

/** The closest name on the board to a query that matched nothing, for "Did you mean". */
export function nearest(index: SearchEntity[], text: string): SearchEntity | undefined {
  if (text.length < 3) return undefined;
  let best: { e: SearchEntity; d: number } | undefined;
  for (const e of index)
    for (const a of e.aliases)
      for (const w of [a, ...a.split(" ")]) {
        const d = lev(text, w, 3);
        if (d <= 3 && (!best || d < best.d)) best = { e, d };
      }
  return best?.e;
}
