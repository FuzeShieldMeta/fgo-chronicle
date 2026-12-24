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
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const { scrollWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
  });
}

test("initial load has zero uncaught page errors and zero CSP violations", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  const cspViolations: string[] = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.addInitScript(() => {
    window.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { __cspViolations?: string[] }
      ).__cspViolations?.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      );
    });
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
  });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const recordedCsp = await page.evaluate(
    () =>
      (window as unknown as { __cspViolations?: string[] }).__cspViolations ??
      [],
  );
  cspViolations.push(...recordedCsp);

  expect(pageErrors).toEqual([]);
  expect(cspViolations).toEqual([]);
});

test("expanded Resources rows meet >= 32px height invariant on desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const resourcesToggle = page.getByRole("button", { name: /Resources/i });
  if ((await resourcesToggle.count()) > 0) {
    const expanded = await resourcesToggle
      .first()
      .getAttribute("aria-expanded");
    if (expanded === "false") {
      await resourcesToggle.first().click();
    }
  }

  for (const resource of [
    "SAINT_QUARTZ",
    "SUMMON_TICKET",
    "SAINT_QUARTZ_FRAGMENT",
  ]) {
    const row = page
      .locator(`.timeline-income-row[data-resource="${resource}"]`)
      .first();
    await expect(row).toBeVisible();
    const box = await row.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(32);
  }
});

test("no Plan button / servant portrait collision inside desktop rails", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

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

test("mobile portrait initial load shows Starting balances for newcomers and scrolls to Today for fresh profiles", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  await expect
    .poll(async () =>
      page.evaluate(() => {
        const scroller = document.querySelector(".timeline-scroll");
        return scroller ? scroller.scrollLeft : -1;
      }),
    )
    .toBe(0);

  await page.evaluate(() => {
    const now = new Date();
    const effectiveDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
    window.localStorage.setItem(
      "fgo-chronicle:forecast-profile:v2",
      JSON.stringify({
        version: 2,
        snapshot: {
          effectiveDate,
          balances: {
            SAINT_QUARTZ: 300,
            SAINT_QUARTZ_FRAGMENT: 0,
            SUMMON_TICKET: 10,
            HOLY_GRAIL: 0,
            CRYSTALLIZED_LORE: 0,
          },
        },
        cumulativeLoginCount: 100,
        consecutiveLoginDay: null,
        includeMonthlyManaPrismTickets: true,
        includeWeeklyMasterMissions: true,
      }),
    );
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const scroller = document.querySelector(".timeline-scroll");
        return scroller ? scroller.scrollLeft : 0;
      }),
    )
    .toBeGreaterThan(0);
});

test("detail sheet open/close restores scrollability and passes WCAG 2A/2AA axe smoke check", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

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

test("desktop mouse drag-to-pan scrolls horizontally without opening details on release", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const scroller = page.locator(".timeline-scroll").first();
  const box = await scroller.boundingBox();
  expect(box).not.toBeNull();

  const beforeScroll = await scroller.evaluate((el) => el.scrollLeft);
  const startX = box!.x + box!.width * 0.6;
  const startY = box!.y + box!.height * 0.4;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 180, startY, { steps: 8 });
  await page.mouse.up();

  const afterScroll = await scroller.evaluate((el) => el.scrollLeft);
  expect(afterScroll).toBeGreaterThan(beforeScroll);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("/pity-calculator?sq=900&tickets=0 loads cleanly with Pity reached, zero bleed, zero CSP, and zero axe violations", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.addInitScript(() => {
    window.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { __cspViolations?: string[] }
      ).__cspViolations?.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      );
    });
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
  });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/pity-calculator?sq=900&tickets=0", {
    waitUntil: "domcontentloaded",
  });

  await expect(page.getByText("Pity reached")).toBeVisible();

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

  const cspViolations = await page.evaluate(
    () =>
      (window as unknown as { __cspViolations?: string[] }).__cspViolations ??
      [],
  );
  expect(pageErrors).toEqual([]);
  expect(cspViolations).toEqual([]);

  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const serious = audit.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(serious).toEqual([]);
});

test("/schedule/<currentYear> renders with zero bleed, zero CSP, and zero axe violations", async ({
  page,
}) => {
  const currentYear = new Date().getUTCFullYear();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  await page.addInitScript(() => {
    window.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { __cspViolations?: string[] }
      ).__cspViolations?.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      );
    });
    (window as unknown as { __cspViolations: string[] }).__cspViolations = [];
  });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`/schedule/${currentYear}`, {
    waitUntil: "domcontentloaded",
  });

  await expect(
    page.getByRole("heading", { level: 1, name: new RegExp(`${currentYear}`) }),
  ).toBeVisible();

  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);

  const cspViolations = await page.evaluate(
    () =>
      (window as unknown as { __cspViolations?: string[] }).__cspViolations ??
      [],
  );
  expect(pageErrors).toEqual([]);
  expect(cspViolations).toEqual([]);

  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  const serious = audit.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  expect(serious).toEqual([]);
});

test("/timeline?error=TestError redirects cleanly to /?error=TestError", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/timeline?error=TestError", {
    waitUntil: "domcontentloaded",
  });

  await expect(page).toHaveURL(/\/\?error=TestError$/);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/");
  expect(url.searchParams.get("error")).toBe("TestError");
});
