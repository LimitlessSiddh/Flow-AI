import assert from "node:assert/strict";

export default async function record({ page, step, shot, api, url }) {
  const nav = (name) => page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name });
  const open = async () => {
    await nav("Board").click();
    await page.getByRole("button", { name: /^Mika Laine Shots/ }).click();
  };
  const bet = page.getByRole("button", { name: /^Mika Laine · Shots on goal/ });
  const waiting = async () => (await api("/api/record?view=picks")).stats.pending;

  await page.goto(url);
  const before = await waiting();
  await step("I bet this saves the play at the price shown", async () => {
    await open();
    await page.getByRole("button", { name: "I bet this" }).click();
    await page.getByRole("button", { name: "In My Record" }).waitFor();
    await nav("My record").click();
    await bet.getByText("+105").waitFor();
    await shot("waiting");
    assert.equal(await waiting(), before + 1);
  });
  await step("the spreadsheet includes the new bet", async () => {
    const csv = await (await fetch(`${url}/api/record.csv?view=picks`)).text();
    assert.match(csv, /Mika Laine/);
  });
  await step("pressing it again removes the bet", async () => {
    await open();
    await page.getByRole("button", { name: "In My Record" }).click();
    await page.getByRole("button", { name: "I bet this" }).waitFor();
    assert.equal(await waiting(), before);
  });
}
