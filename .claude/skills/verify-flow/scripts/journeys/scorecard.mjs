import assert from "node:assert/strict";

export default async function scorecard({ page, step, shot, api, url }) {
  const summary = page.getByRole("region", { name: "Summary" });
  const recordOf = (s) => `${s.overall.won}–${s.overall.lost}`;

  await step("the scorecard shows the record the API computed", async () => {
    await page.goto(url);
    await page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name: "Scorecard" }).click();
    await summary.getByText(recordOf(await api("/api/scorecard"))).waitFor();
    await shot("all");
  });
  await step("picking NHL narrows it to NHL plays", async () => {
    const [all, nhl] = [await api("/api/scorecard"), await api("/api/scorecard?league=NHL")];
    assert.notEqual(recordOf(all), recordOf(nhl));
    await page.getByRole("group", { name: "Sport" }).getByRole("button", { name: "NHL" }).click();
    await summary.getByText(recordOf(nhl)).waitFor();
    await shot("nhl");
  });
}
