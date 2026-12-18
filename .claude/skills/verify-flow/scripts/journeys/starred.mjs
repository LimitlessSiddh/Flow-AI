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
