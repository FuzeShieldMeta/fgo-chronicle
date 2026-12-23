import { expect, test, type Page } from "@playwright/test";

async function checkMetadata(page: Page) {
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /^https?:\/\/.+/,
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
}

test("annual schedules align the header and tall pickup rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const year = new Date().getUTCFullYear();
  let rows = 0;
  for (const y of [year, year + 1, year + 2]) {
    await page.goto("/schedule/" + y);
    await checkMetadata(page);
    await page.evaluate(() => document.fonts.ready);
    const titles = await page.locator(".schedule-header-titles").boundingBox();
    const actions = await page
      .locator(".schedule-header-actions")
      .boundingBox();
    expect(titles).not.toBeNull();
    expect(actions).not.toBeNull();
    // Keep header actions side-by-side with the title (never wrapped underneath).
    expect(actions!.x).toBeGreaterThanOrEqual(titles!.x + titles!.width - 1);
    expect(actions!.y).toBeLessThan(titles!.y + titles!.height);
    const offsets = await page
      .locator(".schedule-spine-row:has(.schedule-servant-tiles)")
      .evaluateAll((items) =>
        items.map(
          (item) =>
            item.querySelector(".schedule-rail-start")!.getBoundingClientRect()
              .top -
            item.querySelector(".schedule-row-title")!.getBoundingClientRect()
              .top,
        ),
      );
    rows += offsets.length;
    expect(offsets.every((n) => Math.abs(n) < 2)).toBe(true);
  }
  expect(rows).toBeGreaterThan(0);
});

test("find Morgan and follow her forecast and social preview", async ({
  page,
  request,
}) => {
  const response = await page.goto("/servants");
  expect(response?.status()).toBe(200);
  await checkMetadata(page);
  await page.getByRole("searchbox").fill("Morgan");
  await page.getByRole("combobox", { name: "Class" }).selectOption("Saber");
  await expect(page.locator(".directory-grid a")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Class" }).selectOption("Berserker");
  await page.getByRole("combobox", { name: "Rarity" }).selectOption("4");
  await expect(page.locator(".directory-grid a")).toHaveCount(0);
  await page.getByRole("combobox", { name: "Rarity" }).selectOption("5");
  const link = page.locator('a[href="/servants/309-morgan"]');
  const count = parseInt(
    await link.locator(".directory-date span").innerText(),
    10,
  );
  await link.click();
  await expect(page).toHaveURL(/\/servants\/309-morgan$/);
  await checkMetadata(page);
  await expect(
    page.getByRole("button", { name: "Standard (" + count + ")" }),
  ).toBeVisible();
  await expect(page.locator('meta[property="og:image:type"]')).toHaveAttribute(
    "content",
    "image/png",
  );
  const image = new URL(
    (await page.locator('meta[property="og:image"]').getAttribute("content"))!,
  );
  expect(image.pathname).toBe("/servants/309-morgan/opengraph-image");
  expect(image.search).toMatch(/^\?[a-f0-9]+$/);
  const png = await request.get(image.pathname + image.search);
  expect(png.headers()["content-type"]).toContain("image/png");
  const bytes = await png.body();
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
});
