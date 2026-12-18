import assert from "node:assert/strict";

export default async function board({ page, step, shot, api, url }) {
  const plays = page.getByRole("region", { name: "Plays" });
  const row = (name) => plays.getByRole("button", { name: new RegExp(`^${name}`) });
  const detail = page.getByRole("complementary", { name: "Play detail" });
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
