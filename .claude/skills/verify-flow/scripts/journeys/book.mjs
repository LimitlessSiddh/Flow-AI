import assert from "node:assert/strict";

export default async function book({ page, step, shot, api, url }) {
  const plays = page.getByRole("region", { name: "Plays" });
  const row = (name) => plays.getByRole("button", { name: new RegExp(`^${name}`) });
  const detail = page.getByRole("dialog");
  const picker = page.getByRole("button", { name: /^Your sportsbook/ });
  const hale = async () => (await api("/api/board")).plays.find((p) => p.subject === "Jordan Hale");

  await step("each row says what Betway has", async () => {
    await page.goto(url);
    await row("Jordan Hale").getByText("On Betway at").first().waitFor({ state: "attached" });
    await row("Cole Ridley").getByText("-145").filter({ visible: true }).first().waitFor();
    await row("Mika Laine").getByText("Not listed").filter({ visible: true }).first().waitFor();
    await row("Denver Nuggets").getByText("Not checked").filter({ visible: true }).first().waitFor();
    await shot("column");
  });
  await step("On Betway keeps only plays at Flow's line", async () => {
    const tile = page.getByRole("button", { name: /^\d+ On Betway$/ });
    await tile.click();
    await row("Cole Ridley").waitFor({ state: "detached" });
    await row("Jordan Hale").waitFor();
    await shot("only-betway");
    await tile.click();
    await row("Cole Ridley").waitFor();
  });
  await step("a play at another line is ready to rate at Betway's line", async () => {
    await row("Cole Ridley").click();
    await detail.getByText(/Betway has Over 20.5 at -145/).waitFor();
    assert.equal(await detail.getByRole("textbox", { name: "Betway line" }).inputValue(), "20.5");
    await shot("other-line");
    await page.keyboard.press("Escape");
  });
  await step("logging a bet saves Betway's price", async () => {
    await row("Jordan Hale").click();
    await detail.getByRole("heading", { name: /^Jordan Hale/ }).waitFor();
    await detail.getByRole("button", { name: "I bet this" }).click();
    await page.getByText(/Logged at -120/).waitFor();
    assert.equal((await hale()).pick.odds, -120);
    await detail.getByRole("button", { name: "In My Record" }).first().click();
    await page.getByText("Removed from My Record").waitFor();
    assert.equal((await hale()).pick, null);
    await page.keyboard.press("Escape");
  });
  await step("switching sportsbook changes the column and is remembered", async () => {
    await picker.click();
    await page.getByRole("radio", { name: /FanDuel/ }).click();
    await row("Mika Laine").getByText("On FanDuel at").first().waitFor({ state: "attached" });
    await page.reload();
    await page.getByRole("button", { name: /^Your sportsbook: FanDuel/ }).waitFor();
    await shot("fanduel");
    await picker.click();
    await page.getByRole("radio", { name: /Betway/ }).click();
    await page.getByRole("button", { name: /^Your sportsbook: Betway/ }).waitFor();
  });
}
