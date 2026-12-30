import assert from "node:assert/strict";

/** Local calendar day `n` days after `iso`. */
const shift = (iso, n) =>
  new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const label = (iso) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

export default async function days({ page, step, shot, api, url }) {
  const { today } = await api("/api/meta");
  const [tomorrow, later] = [shift(today, 1), shift(today, 2)];
  const scans = [];
  page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/scan") && scans.push(r.url()));
  const plays = page.getByRole("region", { name: "Plays" });
  const row = (name) => plays.getByRole("button", { name: new RegExp(`^${name}`) });
  const dateButton = page.locator(".datebtn");
  const cal = page.getByRole("dialog", { name: "Pick a date" });
  const openDay = async (iso) => {
    await dateButton.click();
    if (
      iso.slice(0, 7) !== today.slice(0, 7) &&
      !(await cal.getByRole("button", { name: label(iso) }).count())
    )
      await cal.getByRole("button", { name: "Next month" }).click();
    await cal.getByRole("button", { name: new RegExp(`^${label(iso)}(?!\\d)`) }).click();
  };

  await step("the quick buttons fit their words, at full and narrow width", async () => {
    await page.goto(url);
    await row("Mika Laine").waitFor();
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 900 });
      await dateButton.click();
      for (const name of ["Yesterday", "Today", "Tomorrow"]) {
        const b = cal.getByRole("button", { name, exact: true });
        const [need, has] = await b.evaluate((e) => [e.scrollWidth, e.clientWidth]);
        assert.ok(need <= has, `${name} needs ${need}px and has ${has}px at ${width}px wide`);
      }
      await shot(`calendar-${width}`);
      await dateButton.click();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  await step("tomorrow opens from the calendar with its saved plays", async () => {
    await openDay(tomorrow);
    await row("Jordan Hale").waitFor();
    await row("Mika Laine").waitFor({ state: "detached" });
    await page.getByText("· Tomorrow").waitFor();
    assert.equal(await page.getByRole("button", { name: /^Grade/ }).count(), 0);
    await shot("tomorrow");
    assert.ok((await api(`/api/board?date=${tomorrow}`)).plays.length > 0);
  });
  await step("a day with nothing saved says so and waits for you to scan", async () => {
    await openDay(later);
    await page.getByText("No scan yet for this day.", { exact: true }).waitFor();
    await shot("no-scan");
    assert.equal((await api(`/api/board?date=${later}`)).scan, null);
  });
  await step("back to today, and no scan was started", async () => {
    await page.getByRole("button", { name: "Back to today" }).click();
    await row("Mika Laine").waitFor();
    assert.deepEqual(scans, []);
  });
}
