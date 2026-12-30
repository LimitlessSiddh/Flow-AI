export default async function filters({ page, step, shot, url }) {
  const plays = page.getByRole("region", { name: "Plays" });
  const row = (name) => plays.getByRole("button", { name: new RegExp(`^${name}`) });
  const league = page.getByRole("group", { name: "League" });
  const open = (name) => page.getByRole("button", { name: new RegExp(`^${name}:`) }).click();
  const tick = (name) => page.getByRole("checkbox", { name: new RegExp(`^${name}`) }).click();

  await step("NBA offers NBA props, and a pick narrows the list", async () => {
    await page.goto(url);
    await league.getByRole("button", { name: "NBA" }).click();
    await open("Prop type");
    await tick("Points");
    await row("Theo Banks").waitFor({ state: "detached" });
    await row("Jordan Hale").waitFor();
    await shot("prop-menu");
    await page.keyboard.press("Escape");
  });
  await step("a position narrows it further", async () => {
    await open("Position");
    await tick("Guard");
    await row("Jordan Hale").waitFor({ state: "detached" });
    await row("Cole Ridley").waitFor();
    await page.keyboard.press("Escape");
    await shot("points-guards");
  });
  await step("another sport leaves no hidden filter on", async () => {
    await league.getByRole("button", { name: "NHL" }).click();
    await row("Mika Laine").waitFor();
    await page.getByRole("button", { name: "Prop type: Any" }).waitFor();
    await page.getByRole("button", { name: "Position: Any" }).waitFor();
    await league.getByRole("button", { name: "All" }).click();
    await row("Jordan Hale").waitFor();
  });
}
