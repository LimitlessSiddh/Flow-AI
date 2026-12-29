import assert from "node:assert/strict";

export default async function research({ page, step, shot, api, url }) {
  const claims = () => api("/api/research");
  const claim = (id) => claims().then((all) => all.find((r) => r.id === id));
  const row = (name) => page.getByRole("button", { name });
  const undo = () => page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  const back = () => page.getByRole("button", { name: "All research" }).click();
  // Undo shows on screen before the list has been read again, so give the API a moment
  const settles = async (check) => {
    for (let i = 0; i < 20 && !(await check()); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(await check());
  };
  const before = (await claims()).length;

  await step("Research lists every saved claim", async () => {
    await page.goto(url);
    await page.getByRole("navigation", { name: "Pages" }).getByRole("button", { name: "Research" }).click();
    await page.getByRole("heading", { name: "Research", level: 1 }).waitFor();
    for (const c of await claims()) {
      const text = page.getByText(c.claim, { exact: true });
      if (c.project) assert.equal(await text.count(), 0, `${c.claim} belongs inside its project`);
      else await text.waitFor();
    }
    await shot("list");
  });
  await step("a running test shows the count the API worked out from graded plays", async () => {
    const { progress } = await claim("demo-overs");
    assert.ok(progress.done > 0 && progress.waiting > 0);
    await row(/Demo: Overs/).click();
    await page.getByText(`of ${progress.full} paper bets graded`).waitFor();
    await page.getByText(`${progress.won}–${progress.lost} so far`).waitFor();
    await page.getByText(`${progress.waiting} waiting on results`).waitFor();
    await shot("post");
  });
  await step("a project opens its tests, and back returns to the project", async () => {
    await row(/hot shooters/).click();
    await page.getByRole("heading", { name: "Demo: hot shooters carry it", level: 1 }).waitFor();
    await shot("test-inside");
    const { claim: project } = await claim("demo-overs");
    await page.getByRole("button", { name: project }).click();
    await page.getByRole("heading", { name: "Tests in this project" }).waitFor();
    await shot("project");
  });
  await step("a note is saved, and Undo takes it back", async () => {
    await page.getByRole("textbox", { name: "Add a note" }).fill("Try this on road games only");
    await page.getByRole("button", { name: "Post", exact: true }).click();
    await page.getByRole("listitem").getByText("Try this on road games only").waitFor();
    assert.equal((await claim("demo-overs")).updates.at(-1).text, "Try this on road games only");
    await undo();
    await settles(async () => !(await claim("demo-overs")).updates.some((u) => /road games/.test(u.text)));
    await back();
  });
  await step("a new claim is saved as an Idea and opens, and Undo removes it", async () => {
    await page.getByRole("button", { name: "New claim" }).click();
    await page
      .getByRole("textbox", { name: /What do you think/ })
      .fill("Goalies on back-to-backs allow more");
    await page.getByRole("button", { name: "Save claim" }).click();
    await page.getByRole("heading", { name: "Goalies on back-to-backs allow more", level: 1 }).waitFor();
    assert.equal((await claim("goalies-on-back-to-backs-allow-more")).verdict, "idea");
    await shot("claim");
    await undo();
    await settles(async () => (await claims()).length === before);
  });
}
