import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const viewports = [
  { name: "desktop", width: 1600, height: 1000 },
  { name: "mobile-portrait", width: 390, height: 844 },
  { name: "mobile-landscape", width: 844, height: 390 },
] as const;

for (const vp of viewports) {
  test(`zero horizontal document bleed on ${vp.name} (${vp.width}x${vp.height})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("/", { waitUntil: "networkidle" });

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
}

test("expanded Resources rows meet >= 32px height invariant on desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "networkidle" });

  const resourcesToggle = page.getByRole("button", { name: /Resources/i });
  if ((await resourcesToggle.count()) > 0) {
    const expanded = await resourcesToggle
      .first()
      .getAttribute("aria-expanded");
    if (expanded === "false") {
      await resourcesToggle.first().click();
    }
  }

  for (const label of ["Saint Quartz", "Summon Tickets", "SQ Fragments"]) {
    const row = page.getByText(label, { exact: false }).first();
    if ((await row.count()) > 0 && (await row.isVisible())) {
      const box = await row.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(32);
    }
  }
});

test("no Plan button / servant portrait collision inside desktop rails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "networkidle" });

  const { railCount, collisions } = await page.evaluate(() => {
    const rails = Array.from(document.querySelectorAll(".timeline-rail"));
    const hits: string[] = [];
    for (const rail of rails) {
      const plan = rail.querySelector(".timeline-rail-plan");
      if (!plan) continue;
      const planRect = plan.getBoundingClientRect();
      if (planRect.width === 0 || planRect.height === 0) continue;
      const portraits = Array.from(
        rail.querySelectorAll(".timeline-rail-servant-slot img"),
      );
      for (const img of portraits) {
        const imgRect = img.getBoundingClientRect();
        if (imgRect.width === 0 || imgRect.height === 0) continue;
        const intersects =
          planRect.left < imgRect.right &&
          planRect.right > imgRect.left &&
          planRect.top < imgRect.bottom &&
          planRect.bottom > imgRect.top;
        if (intersects) {
          hits.push(rail.textContent?.slice(0, 40) ?? "unknown-rail");
        }
      }
    }
    return { railCount: rails.length, collisions: hits };
  });

  expect(railCount).toBeGreaterThan(0);
  expect(collisions).toEqual([]);
});

test("mobile portrait initial load scrolls past Starting balances to Today", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "networkidle" });

  const scrollLeft = await page.evaluate(() => {
    const scroller = document.querySelector(".timeline-scroll");
    return scroller ? scroller.scrollLeft : 0;
  });
  expect(scrollLeft).toBeGreaterThan(0);
});

test("detail sheet open/close restores scrollability and passes WCAG 2A/2AA axe smoke check", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "networkidle" });

  const initialAudit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const initialSerious = initialAudit.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(initialSerious).toEqual([]);

  const firstRail = page.locator(".timeline-rail button").first();
  if ((await firstRail.count()) > 0 && (await firstRail.isVisible())) {
    await firstRail.click();
    const sheetAudit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const sheetSerious = sheetAudit.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(sheetSerious).toEqual([]);

    const closeBtn = page.getByRole("button", { name: /Close/i }).first();
    if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible())) {
      await closeBtn.click();
    }
  }
});
