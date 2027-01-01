import assert from "node:assert/strict";

export default async function starred({ page, step, shot, api, url }) {
  const nav = (name) => page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name });
  const list = page.getByRole("complementary", { name: "Final list" });
  const saved = async () => (await api("/api/board")).plays.find((p) => p.subject === "Cole Ridley");

  await step("starring a play puts it in To review", async () => {
    await page.goto(url);
    await page.getByRole("button", { name: "Star Cole Ridley", exact: true }).click();
    await nav("Starred").click();
    await page.getByRole("row", { name: /Cole Ridley/ }).waitFor();
    assert.equal((await saved()).saved, true);
  });
  const dialog = page.getByRole("dialog");
  await step("clicking a play opens its details, and X, Esc and the backdrop close them", async () => {
    const row = page.getByRole("row", { name: /Cole Ridley/ });
    await row.getByText("Points over 22.5").click();
    await dialog.getByRole("heading", { name: /Cole Ridley/ }).waitFor();
    await dialog.getByText("Recent form vs season").waitFor();
    await shot("details");
    await dialog.getByRole("button", { name: "Close details" }).click();
    await dialog.waitFor({ state: "detached" });
    await row.getByRole("button", { name: "Cole Ridley" }).press("Enter");
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await page.locator(":focus").textContent(), "Cole Ridley");
    await row.getByRole("button", { name: "Cole Ridley" }).click();
    await page.mouse.click(8, 300);
    await dialog.waitFor({ state: "detached" });
    await row.getByRole("checkbox").click();
    assert.equal(await dialog.count(), 0, "ticking a play must not open it");
    await row.getByRole("checkbox").click();
  });
  await step("arrows step through the list, Keep shows the next play, Undo works inside", async () => {
    const name = () => dialog.getByRole("heading", { level: 2 }).textContent();
    await page
      .getByRole("row", { name: /Cole Ridley/ })
      .getByRole("button", { name: "Cole Ridley" })
      .click();
    await page.keyboard.press("ArrowRight");
    assert.doesNotMatch(await name(), /Cole Ridley/);
    await page.keyboard.press("ArrowLeft");
    assert.match(await name(), /Cole Ridley/);
    await dialog.getByRole("button", { name: "Keep" }).click();
    await dialog.getByRole("button", { name: "Undo" }).waitFor();
    assert.doesNotMatch(await name(), /Cole Ridley/);
    await shot("details-kept");
    await dialog.getByRole("button", { name: "Undo" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("row", { name: /Cole Ridley/ }).waitFor();
    assert.equal((await saved()).star?.stage, "review");
  });
  await step("Keep moves it to the final list and survives a reload", async () => {
    await page
      .getByRole("row", { name: /Cole Ridley/ })
      .getByRole("button", { name: "Keep" })
      .click();
    await list.getByText("Cole Ridley").waitFor();
    await page.reload();
    await nav("Starred").click();
    await list.getByText("Cole Ridley").waitFor();
    await shot("final-list");
    assert.equal((await saved()).star?.stage, "list");
  });
  await step("unstarring takes it off the page", async () => {
    await nav("Board").click();
    await page.getByRole("button", { name: "Unstar Cole Ridley", exact: true }).click();
    await page.getByRole("button", { name: "Star Cole Ridley", exact: true }).waitFor();
    await nav("Starred").click();
    await page.getByRole("heading", { name: "Starred", exact: true }).waitFor();
    await list.getByText("Cole Ridley").waitFor({ state: "detached" });
    assert.equal((await saved()).saved, false);
  });
}
