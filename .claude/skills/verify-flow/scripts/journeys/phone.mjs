/* global document, innerWidth */
import assert from "node:assert/strict";

export const phone = true;

export default async function phoneApp({ page, step, shot, api, url }) {
  const nav = (name) => page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name });
  const saved = async () => (await api("/api/board")).plays.find((p) => p.subject === "Mika Laine").saved;

  await step("the phone layout loads and fits the screen", async () => {
    await page.goto(url);
    await page.getByRole("button", { name: "Pick a day" }).waitFor();
    const [wide, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(wide <= screen, `page is ${wide}px wide on a ${screen}px screen`);
    await shot("board");
  });
  await step("a play opens full screen and can be starred", async () => {
    await page.getByRole("button", { name: /^Mika Laine Shots/ }).tap();
    await page.getByRole("heading", { name: "Mika Laine", level: 1 }).waitFor();
    await page.getByRole("button", { name: "Star", exact: true }).tap();
    await page.getByRole("button", { name: "Unstar", exact: true }).waitFor();
    await shot("play");
    assert.equal(await saved(), true);
  });
  await step("it shows on the Starred tab", async () => {
    await page.getByRole("button", { name: "Board", exact: true }).first().tap();
    await nav("Starred").tap();
    await page.getByText("Mika Laine").first().waitFor();
    await shot("starred");
  });
  await step("every tab opens", async () => {
    for (const name of ["My record", "Research", "Scorecard", "Board"]) {
      await nav(name).tap();
      await page.getByRole("heading", { name, level: 1 }).waitFor();
    }
  });
  await step("unstarring puts it back", async () => {
    await page.getByRole("button", { name: "Unstar Mika Laine", exact: true }).tap();
    await page.getByRole("button", { name: "Star Mika Laine", exact: true }).waitFor();
    assert.equal(await saved(), false);
  });
}
