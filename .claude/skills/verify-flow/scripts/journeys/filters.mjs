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
    await row("Jordan Hale").waitFor();
    await tick("Rebounds");
    await row("Jordan Hale").waitFor({ state: "detached" });
    await tick("Rebounds");
    await tick("Points");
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
  await step("a typed rating range keeps only the players inside it", async () => {
    await open("Player rating");
    await page.getByLabel("From", { exact: true }).fill("80");
    await page.getByLabel("To", { exact: true }).fill("84");
    await row("Jordan Hale").waitFor({ state: "detached" });
    await row("Cole Ridley").waitFor();
    await page.getByRole("button", { name: "Player rating: Rated 80 to 84" }).waitFor();
    await shot("rating-range");
  });
  await step("the slider works from the keyboard, and a shortcut sets both ends", async () => {
    await page.getByRole("slider", { name: "Highest rating" }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await row("Jordan Hale").waitFor();
    await page.getByRole("button", { name: "Under 80" }).click();
    await row("Jordan Hale").waitFor({ state: "detached" });
    await row("Mika Laine").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await row("Jordan Hale").waitFor();
    await page.getByRole("button", { name: "Player rating: Any rating" }).waitFor();
  });
}
