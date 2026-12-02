import { describe, expect, it } from "vitest";
import { nameKey } from "../names.js";
import { parse2kTeamPage, parseEaRatingsPage } from "./ratings.js";

// Trimmed copies of the real pages (Dec 2026): EA's ratings list and a 2kratings.com team page.

const eaPage = (title: string, items: unknown[], total: number) =>
  `<html><head><title>${title}</title></head><body><div id="__next"></div>` +
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { ratingDetails: { items, totalItems: total } } },
    buildId: "x",
  })}</script></body></html>`;

describe("EA ratings", () => {
  it("reads Madden players, the game name and the page count", () => {
    const html = eaPage(
      "Madden NFL 27 Player Ratings - Week 11",
      [
        {
          id: 21586,
          firstName: "Ja'Marr",
          lastName: "Chase",
          overallRating: 99,
          team: { id: 2, label: "Cincinnati Bengals" },
          position: { id: "WR", shortLabel: "WR", label: "Wide Receiver" },
        },
        { firstName: "No", lastName: "Rating", overallRating: null, team: null },
      ],
      1964,
    );
    const r = parseEaRatingsPage(html, "NFL");
    expect(r.total).toBe(1964);
    expect(r.pageSize).toBe(2);
    expect(r.items).toEqual([
      {
        league: "NFL",
        game: "Madden NFL 27",
        name: "Ja'Marr Chase",
        team: "Cincinnati Bengals",
        position: "WR",
        overall: 99,
        source: "EA SPORTS",
      },
    ]);
  });

  it("strips the EA SPORTS brand from the NHL title", () => {
    const html = eaPage(
      "EA SPORTS&trade; NHL 27 Player Ratings",
      [
        {
          firstName: "Connor",
          lastName: "McDavid",
          commonName: null,
          overallRating: 99,
          team: { label: "Edmonton Oilers" },
          position: { id: "Center", shortLabel: "CEN" },
        },
      ],
      300,
    );
    const r = parseEaRatingsPage(html, "NHL");
    expect(r.items[0]).toMatchObject({ game: "NHL 27", name: "Connor McDavid", overall: 99, position: "CEN" });
  });

  it("says so when the page layout changes", () => {
    expect(() => parseEaRatingsPage("<html></html>", "NFL")).toThrow(/data block/);
  });
});

const row2k = (name: string, ovr: number, pos: string, title: string) => `
<tr data-shot-3pt="88"><td class="counter" data-sort="1">1.</td><td data-sort="x"><div class="entries">
 <a href="https://www.2kratings.com/x"> <span class="entry-bg mr-1"> <img class="entry-photo" alt="${name}"></span></a>
 <span class="entry-font ml-1"> <a href="https://www.2kratings.com/x" title="${name}" class="player-name" data-full="${name}" data-short="${name}"> ${name} </a> </span>
 <br> <span class="entry-subtext-font"> <a href="/lists/${title.toLowerCase().replace(" ", "-")}" title="${title}">${pos}</a> | <a href="/lists/6-7-height" title="6'7&quot; Players">6'7"</a></span></div></td>
<td data-sort="${ovr}"><div class="rating-updated"> <span data-order="${ovr}.00" class="attribute-box diamond">${ovr}</span></div></td>
<td class="list-col2-cell" data-sort="88">88</td></tr>`;

describe("2kratings team page", () => {
  it("reads the current roster only, with the team and game from the title", () => {
    const html = `<html><head><title>Toronto Raptors NBA 2K27 Roster | 2K Ratings</title></head><body>
      <table><thead><tr><th>#</th><th>Player</th><th>OVR</th></tr></thead><tbody>
      ${row2k("Scottie Barnes", 88, "PF", "Power Forward")}
      ${row2k("R.J. Barrett", 83, "SF", "Small Forward")}
      ${row2k("Ja&#8217;Kobe Walter", 78, "SG", "Shooting Guard")}
      <tr class="ad"><td colspan="5">ad</td></tr>
      </tbody></table>
      <table><tbody>${row2k("Vince Carter", 95, "SG", "Shooting Guard")}</tbody></table>
    </body></html>`;
    const r = parse2kTeamPage(html);
    expect(r.map((x) => [x.name, x.overall, x.position])).toEqual([
      ["Scottie Barnes", 88, "PF"],
      ["R.J. Barrett", 83, "SF"],
      ["Ja’Kobe Walter", 78, "SG"],
    ]);
    expect(r[0]).toMatchObject({ league: "NBA", game: "NBA 2K27", team: "Toronto Raptors", source: "2kratings.com" });
  });
});

describe("nameKey", () => {
  it("matches names written differently across sources", () => {
    expect(nameKey("R.J. Barrett")).toBe(nameKey("RJ Barrett"));
    expect(nameKey("Ja’Kobe Walter")).toBe(nameKey("Jakobe Walter"));
    expect(nameKey("Nikola Jokić")).toBe(nameKey("Nikola Jokic"));
    expect(nameKey("Kevin McCullar Jr.")).toBe(nameKey("Kevin McCullar"));
  });
});
