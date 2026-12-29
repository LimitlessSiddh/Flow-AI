/* global document, innerWidth */
import assert from "node:assert/strict";

export default async function climb({ page, step, shot, api, url }) {
  const now = () => api("/api/climb");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const title = (name, level) => page.getByRole("heading", { name, level }).waitFor();
  const status = (text) => page.getByRole("status").getByText(text).waitFor();
  const mine = () => page.getByRole("listitem").filter({ hasText: "Journey Skater" }).first();
  const settles = async (check) => {
    for (let i = 0; i < 20 && !(await check()); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(await check());
  };
  const before = await now();

  await step("the climb opens from Research and shows what the API worked out", async () => {
    await page.goto(url);
    await page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name: "Research" }).click();
    await button("Climb to $1M").click();
    await title("Climb to $1M", 1);
    await title("Keep betting $15", 2);
    await page.getByText(`${before.hits} of ${before.settled}`, { exact: true }).waitFor();
    await shot("page");
  });
  await step("tapping a level shows its numbers", async () => {
    await page.getByRole("button", { name: /^Level 5: bet/ }).click();
    await page.getByRole("region", { name: "Level 5" }).getByText("Then take out $500").waitFor();
  });
  await step("a parlay needs legs and a payout, then it's saved with both", async () => {
    await button("Add a parlay").click();
    await button("Add parlay").click();
    await page.getByRole("alert").getByText("Add at least one leg.").waitFor();
    await page
      .getByRole("textbox", { name: /What's in it/ })
      .fill("Journey Skater over 2.5 shots\nJourney Wing under 0.5 points");
    await page.getByRole("textbox", { name: /Pays in total/ }).fill("150");
    await shot("dialog");
    await button("Add parlay").click();
    await status("Parlay added.");
    for (const text of ["2-leg parlay", "10x", "$15", "$150"])
      await mine().getByText(text, { exact: true }).waitFor();
    const bet = (await now()).entries[0];
    assert.deepEqual([bet.stake, bet.pays, bet.result, bet.legs.length], [1500, 15000, "open", 2]);
  });
  await step("marking it hit finishes the level, and levelling up takes the cash out", async () => {
    await mine().getByRole("button", { name: "It hit" }).click();
    await title("Take out $75", 2);
    assert.equal((await now()).state, "up");
    await shot("level-done");
    await button("Done, level up").click();
    await title("Keep betting $20", 2);
    assert.equal((await now()).cashedOut, before.cashedOut + 7500);
    await shot("level-up");
  });
  await step("Undo takes the level back, and taking the parlay out restores the climb", async () => {
    await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
    await settles(async () => (await now()).level === before.level);
    await mine().getByRole("button", { name: /^Edit/ }).click();
    await button("Remove").click();
    await status("Removed.");
    assert.deepEqual(await now(), before);
  });
  await step("dark mode, then a phone screen with nothing cut off", async () => {
    await button("Switch to dark mode").click();
    await shot("dark");
    await page.setViewportSize({ width: 428, height: 926 });
    await page.reload();
    await title("Climb to $1M", 1);
    const [wide, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(wide <= screen, `page is ${wide}px wide on a ${screen}px screen`);
    await shot("phone");
  });
}
