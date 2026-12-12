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
  const positions = [];
  const year = new Date().getUTCFullYear();
  let rows = 0;
  for (const y of [year, year + 1, year + 2]) {
    await page.goto("/schedule/" + y);
    await checkMetadata(page);
    await page.evaluate(() => document.fonts.ready);
    const actions = await page.locator(".sheet-header-actions").boundingBox();
    expect(actions).not.toBeNull();
    positions.push(actions!.y);
    const offsets = await page
      .locator(".sheet-row:has(.sheet-servant-chips)")
      .evaluateAll((items) =>
        items.map(
          (item) =>
            item.querySelector(".sheet-row-date")!.getBoundingClientRect().top -
            item.querySelector(".sheet-row-title")!.getBoundingClientRect().top,
        ),
      );
    rows += offsets.length;
    expect(offsets.every((n) => Math.abs(n) < 2)).toBe(true);
  }
  expect(rows).toBeGreaterThan(0);
  expect(new Set(positions).size).toBe(1);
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
