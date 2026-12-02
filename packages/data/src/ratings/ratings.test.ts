import { describe, expect, it } from "vitest";
import { nameKey } from "../names.js";
import { nba2kEdition, parse2kTop100, parseEaRatingsPage } from "./ratings.js";

// Trimmed copies of the real pages (Dec 2026): EA's ratings list and 2K's Top 100.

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

// 2K's Top 100 page keeps its table in serialized props, HTML-escaped, like this.
const cell = (text: string) => `[0,{"content":[1,[[0,{"as":[0,"p"],"text":[0,"${text}"]}]]]}]`;
const logo = (file: string) =>
  `[0,{"content":[1,[[0,{"avImage":[0,{"type":[0,"image"],"srcDesktop":[0,"//assets.2k.com/x/y/${file}.svg"]}]}],`;
const row = (rank: number, team: string, name: string, ovr: number) =>
  `[0,{"cells":[1,[${cell(String(rank))},${logo(team)}[0,{"as":[0,"p"],"text":[0,"${name}"]}]]]}],${cell(`${ovr} OVR`)}]]]}]`;
const top100 = (rows: string[]) =>
  `<html><head><title>Top 100 Player Ratings | NBA 2K27</title></head><body>` +
  `<astro-island props="${`{"headRows":[${cell("No.")},${cell("Player")},${cell("Rating")}],"bodyRows":[1,[${rows.join(",")}]]}`.replace(/"/g, "&quot;")}"></astro-island></body></html>`;

describe("NBA 2K top 100", () => {
  it("reads rank, player, team and overall from 2K's page", () => {
    const html = top100([
      row(1, "OKC_Oklahoma_City_Thunder", "Shai Gilgeous-Alexander", 97),
      row(3, "DEN_Denver_Nuggets", "Nikola Jokić", 97),
      row(16, "PHI_Philadelphia_76ers", "LeBron James", 92),
      row(58, "SA_San_Antonio_Spurs", "De&amp;#39;Aaron Fox", 84),
    ]);
    expect(parse2kTop100(html).map((x) => [x.name, x.team, x.overall])).toEqual([
      ["Shai Gilgeous-Alexander", "Oklahoma City Thunder", 97],
      ["Nikola Jokić", "Denver Nuggets", 97],
      ["LeBron James", "Philadelphia 76ers", 92],
      ["De'Aaron Fox", "San Antonio Spurs", 84],
    ]);
    expect(parse2kTop100(html)[0]).toMatchObject({ league: "NBA", game: "NBA 2K27", source: "NBA 2K" });
  });

  it("picks the edition from the date", () => {
    expect(nba2kEdition(new Date("2026-12-02"))).toBe(27);
    expect(nba2kEdition(new Date("2027-03-01"))).toBe(27);
    expect(nba2kEdition(new Date("2027-09-10"))).toBe(28);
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
