import assert from "node:assert/strict";

export default async function board({ page, step, shot, api, url }) {
  const plays = page.getByRole("region", { name: "Plays" });
  const row = (name) => plays.getByRole("button", { name: new RegExp(`^${name}`) });
  const detail = page.getByRole("dialog");
  const saved = async () =>
    (await api("/api/board")).plays.find((p) => p.subject === "DEN" && p.kind === "moneyline");

  await step("the board lists the demo plays", async () => {
    await page.goto(url);
    await row("Jordan Hale").waitFor();
    await row("Mika Laine").waitFor();
  });
  await step("the NBA filter hides the NHL play", async () => {
    const league = page.getByRole("group", { name: "League" });
    await league.getByRole("button", { name: "NBA" }).click();
    await row("Mika Laine").waitFor({ state: "detached" });
    await row("Jordan Hale").waitFor();
    await shot("nba-only");
    await league.getByRole("button", { name: "All" }).click();
    await row("Mika Laine").waitFor();
  });
  await step("opening a play shows its evidence", async () => {
    await row("Jordan Hale").click();
    await detail.getByRole("heading", { name: /^Jordan Hale/ }).waitFor();
    await detail.getByRole("heading", { name: "Last 10 games" }).waitFor();
    await shot("detail");
  });
  await step("X, Esc and a click outside close it, back on the play", async () => {
    await detail.getByRole("button", { name: "Close details" }).click();
    await detail.waitFor({ state: "detached" });
    await row("Jordan Hale").press("Enter");
    await detail.waitFor();
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
    await page.locator(":focus").getByText("Jordan Hale").first().waitFor();
    await row("Jordan Hale").click();
    await page.mouse.click(8, 300);
    await detail.waitFor({ state: "detached" });
  });
  await step("arrows follow the list, and closing lands on the last play seen", async () => {
    const order = await plays.locator("[data-play]").evaluateAll((els) => els.map((e) => e.dataset.play));
    const open = () => decodeURIComponent(new URL(page.url()).hash.slice(1));
    await plays.locator(".row").first().click();
    await detail.getByText(`1 of ${order.length}`).waitFor();
    await page.keyboard.press("ArrowRight");
    await detail.getByText(`2 of ${order.length}`).waitFor();
    assert.equal(open(), order[1]);
    await page.keyboard.press("Escape");
    await plays.locator(`[data-play="${order[1]}"] .row:focus`).waitFor();
  });
  await step("Star and Dismiss work inside, and Undo brings a play back", async () => {
    const hale = async () => (await api("/api/board")).plays.find((p) => p.subject === "Jordan Hale");
    const before = (await hale()).saved;
    await row("Jordan Hale").click();
    await page.keyboard.press("s");
    await detail.getByRole("button", { name: before ? "Star" : "Starred", exact: true }).waitFor();
    await page.keyboard.press("s");
    await detail.getByRole("button", { name: before ? "Starred" : "Star", exact: true }).waitFor();
    assert.equal((await hale()).saved, before);
    await detail.getByRole("button", { name: "Dismiss" }).click();
    await detail.getByRole("heading", { name: /^Jordan Hale/ }).waitFor({ state: "detached" });
    await detail.getByRole("heading", { level: 2 }).waitFor();
    await shot("dismissed");
    await detail.getByRole("button", { name: "Undo" }).click();
    await page.keyboard.press("Escape");
    await row("Jordan Hale").waitFor();
    assert.equal((await hale()).dismissed, false);
  });
  await step("typing a Betway price uses and saves it", async () => {
    await row("Denver Nuggets").click();
    await detail.getByRole("heading", { name: /Denver Nuggets/ }).waitFor();
    await detail.getByRole("textbox", { name: "Betway price" }).fill("-125");
    await detail.getByRole("button", { name: "Use this price" }).click();
    await detail.getByText("Using your Betway price").waitFor();
    await shot("my-price");
    assert.equal((await saved()).price.odds, -125);
  });
  await step("clearing it goes back to the backup book", async () => {
    await detail.getByRole("button", { name: "Clear" }).click();
    await detail.getByText("No Betway price yet", { exact: true }).waitFor();
    assert.equal((await saved()).price.odds, -150);
  });
}
