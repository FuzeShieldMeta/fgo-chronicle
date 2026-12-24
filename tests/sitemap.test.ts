import { afterEach, describe, expect, it, vi } from "vitest";

const { servantForecasts } = vi.hoisted(() => ({
  servantForecasts: vi.fn(),
}));

vi.mock("~/app/servants/servant-forecast", () => ({
  servantForecasts,
}));
vi.mock("~/app/_lib/site-url", () => ({
  siteUrl: new URL("https://fgochronicle.com"),
}));

import sitemap from "~/app/sitemap";

const originalSkipEnv = process.env.SKIP_ENV_VALIDATION;

afterEach(() => {
  servantForecasts.mockReset();
  if (originalSkipEnv === undefined) delete process.env.SKIP_ENV_VALIDATION;
  else process.env.SKIP_ENV_VALIDATION = originalSkipEnv;
});

describe("sitemap", () => {
  it("throws when servantForecasts fails outside build-time SKIP_ENV_VALIDATION", async () => {
    delete process.env.SKIP_ENV_VALIDATION;
    servantForecasts.mockRejectedValue(new Error("DB down"));
    await expect(sitemap()).rejects.toThrow("DB down");
  });

  it("returns static routes when SKIP_ENV_VALIDATION=1 and DB is unavailable", async () => {
    process.env.SKIP_ENV_VALIDATION = "1";
    servantForecasts.mockRejectedValue(new Error("DB down"));
    const entries = await sitemap();
    expect(
      entries.some((entry) => entry.url === "https://fgochronicle.com/"),
    ).toBe(true);
  });

  it("includes published Servant detail URLs when data loads normally", async () => {
    delete process.env.SKIP_ENV_VALIDATION;
    servantForecasts.mockResolvedValue([
      { id: 309, name: "Morgan", nextAnyBanner: { id: "banner:1" } },
      { id: 2, name: "Archive", nextAnyBanner: null },
    ]);
    const entries = await sitemap();
    expect(
      entries.some(
        (entry) => entry.url === "https://fgochronicle.com/servants/309-morgan",
      ),
    ).toBe(true);
    expect(
      entries.some(
        (entry) => entry.url === "https://fgochronicle.com/servants/2-archive",
      ),
    ).toBe(false);
  });
});
