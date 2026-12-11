/** Normalize a person or team name for matching across sources. */
export function normName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sameName(a: string, b: string): boolean {
  const x = normName(a);
  const y = normName(b);
  if (x === y) return true;
  // "J. Tatum" vs "Jayson Tatum"
  const [xf, ...xl] = x.split(" ");
  const [yf, ...yl] = y.split(" ");
  if (xl.join(" ") && xl.join(" ") === yl.join(" ") && xf && yf && (xf[0] === yf[0])) {
    return xf.length === 1 || yf.length === 1;
  }
  return false;
}

export function findByName<T extends { name: string }>(items: T[], name: string): T | undefined {
  const exact =
    items.find((p) => normName(p.name) === normName(name)) ??
    items.find((p) => nameKey(p.name) === nameKey(name)) ??
    items.find((p) => sameName(p.name, name));
  if (exact) return exact;
  // Short first names: "Herb Jones" is "Herbert Jones", "Nic Claxton" is "Nicolas Claxton". Only when exactly
  // one player in the list has that last name and a first name that starts the same way.
  const [f, ...l] = normName(name).split(" ");
  const last = l.join(" ");
  if (!f || f.length < 2 || !last) return undefined;
  const hits = items.filter((p) => {
    const [pf, ...pl] = normName(p.name).split(" ");
    return pl.join(" ") === last && !!pf && pf.length >= 2 && (pf.startsWith(f) || f.startsWith(pf));
  });
  return hits.length === 1 ? hits[0] : undefined;
}

/** A name with spaces and punctuation gone, so "R.J. Barrett", "RJ Barrett" and "Ja’Kobe"/"Jakobe" match. */
export function nameKey(s: string): string {
  return normName(s).replace(/ /g, "");
}

/**
 * Team names differ between sources: ESPN says "LA Clippers", The Odds API "Los Angeles Clippers"; the NHL
 * says "St. Louis Blues" or "Montréal Canadiens" where others drop the dot or accent. Compare on the name
 * with "LA" spelled out, then on the nickname (the last word), which is unique inside each league.
 */
export function teamKey(s: string): string {
  return normName(s).replace(/^la /, "los angeles ");
}

export function sameTeam(a: string, b: string): boolean {
  const x = teamKey(a);
  const y = teamKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const nick = (n: string) => n.split(" ").at(-1);
  return nick(x) === nick(y);
}
