import { describe, expect, it } from "vitest";

import { resolveAutomaticSummonRate } from "~/app/timeline/_lib/summon-rate";

describe("resolveAutomaticSummonRate", () => {
  it("uses the solo SSR rate for a five-star Servant", () => {
    expect(
      resolveAutomaticSummonRate({
        rarity: 5,
        soloRateUp: true,
        sharedCount: 1,
      }),
    ).toMatchObject({ label: "Solo SSR · 0.8%", rate: 0.008 });
  });

  it("splits the SSR pickup rate between shared five-star Servants", () => {
    expect(
      resolveAutomaticSummonRate({
        rarity: 5,
        soloRateUp: false,
        sharedCount: 2,
      }),
    ).toMatchObject({ label: "Shared SSR · 0.4%", rate: 0.004 });
  });

  it.each([
    { sharedCount: 1, label: "Solo SR · 2.1%", rate: 0.021 },
    { sharedCount: 2, label: "Two shared SRs · 1.4%", rate: 0.014 },
    { sharedCount: 3, label: "Three shared SRs · 0.8%", rate: 0.008 },
  ])(
    "uses the documented SR rate for $sharedCount featured Servant(s)",
    ({ sharedCount, label, rate }) => {
      expect(
        resolveAutomaticSummonRate({
          rarity: 4,
          soloRateUp: sharedCount === 1,
          sharedCount,
        }),
      ).toMatchObject({ label, rate });
    },
  );

  it("shows the divided rate for a shared three-star Servant", () => {
    expect(
      resolveAutomaticSummonRate({
        rarity: 3,
        soloRateUp: false,
        sharedCount: 3,
      }),
    ).toMatchObject({ label: "Shared R · 1.33%", rate: 0.04 / 3 });
  });

  it("returns no automatic rate when the rarity has no Quartz preset", () => {
    expect(
      resolveAutomaticSummonRate({
        rarity: null,
        soloRateUp: true,
        sharedCount: 1,
      }),
    ).toBeNull();
  });
});
