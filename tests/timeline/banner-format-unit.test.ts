import { describe, expect, it } from "vitest";

import {
  bannerFormatMeta,
  defaultPaidSqCost,
  evaluateLuckyBagPool,
  formatPoolOddsPercent,
  isPaidBannerFormat,
  isStandardPlannableBanner,
  nextGssrRating,
  rankLuckyBagPools,
} from "~/shared/banner-format";

describe("banner-format classification and metadata", () => {
  it("classifies standard plannable and paid-only formats accurately", () => {
    expect(isStandardPlannableBanner("STANDARD")).toBe(true);
    expect(isStandardPlannableBanner(undefined)).toBe(true);
    expect(isStandardPlannableBanner(null)).toBe(true);
    expect(isStandardPlannableBanner("CE_POOL_INFO")).toBe(false);
    expect(isStandardPlannableBanner("LUCKY_BAG")).toBe(false);
    expect(isStandardPlannableBanner("DESTINY_ORDER")).toBe(false);

    expect(isPaidBannerFormat("LUCKY_BAG")).toBe(true);
    expect(isPaidBannerFormat("DESTINY_ORDER")).toBe(true);
    expect(isPaidBannerFormat("STANDARD")).toBe(false);
    expect(isPaidBannerFormat("CE_POOL_INFO")).toBe(false);
    expect(isPaidBannerFormat(undefined)).toBe(false);
  });

  it("returns metadata and default Paid SQ costs for every format", () => {
    expect(bannerFormatMeta(undefined).plannable).toBe(true);
    expect(bannerFormatMeta("CE_POOL_INFO").paidOnly).toBe(false);
    expect(bannerFormatMeta("LUCKY_BAG").paidOnly).toBe(true);
    expect(bannerFormatMeta("DESTINY_ORDER").paidOnly).toBe(true);

    expect(defaultPaidSqCost("LUCKY_BAG")).toBe(15);
    expect(defaultPaidSqCost("DESTINY_ORDER")).toBe(30);
    expect(defaultPaidSqCost("STANDARD")).toBeNull();
    expect(defaultPaidSqCost("CE_POOL_INFO")).toBeNull();
    expect(defaultPaidSqCost(null)).toBeNull();
  });

  it("formats pool odds percentages safely for positive and degenerate sizes", () => {
    expect(formatPoolOddsPercent(0)).toBe("0.0%");
    expect(formatPoolOddsPercent(-5)).toBe("0.0%");
    expect(formatPoolOddsPercent(Number.NaN)).toBe("0.0%");
    expect(formatPoolOddsPercent(Number.POSITIVE_INFINITY)).toBe("0.0%");
    expect(formatPoolOddsPercent(4)).toBe("25.0%");
    expect(formatPoolOddsPercent(9)).toBe("11.1%");
  });
});

describe("Lucky Bag pool evaluation and ranking", () => {
  it("evaluates counts and percentages including unrated servants and empty pools", () => {
    expect(evaluateLuckyBagPool([], {})).toEqual({
      total: 0,
      wantCount: 0,
      okayCount: 0,
      skipCount: 0,
      unratedCount: 0,
      wantPct: 0,
      okayPct: 0,
      acceptablePct: 0,
      skipPct: 0,
    });

    const result = evaluateLuckyBagPool([1, 2, 3, 4], {
      1: "want",
      2: "okay",
      3: "skip",
    });
    expect(result).toEqual({
      total: 4,
      wantCount: 1,
      okayCount: 1,
      skipCount: 1,
      unratedCount: 1,
      wantPct: 25,
      okayPct: 25,
      acceptablePct: 50,
      skipPct: 25,
    });
  });

  it("ranks pools by wantPct desc, acceptablePct desc, then smaller pool size", () => {
    const ratings = {
      1: "want",
      2: "okay",
      3: "skip",
      4: "want",
      5: "skip",
      6: "skip",
    } as const;
    const ranked = rankLuckyBagPools(
      [
        { id: "large-tie", ssrServantIds: [1, 4, 3, 5] }, // 50% want, 50% acceptable, size 4
        { id: "small-tie", ssrServantIds: [1, 3] }, // 50% want, 50% acceptable, size 2
        { id: "higher-acceptable", ssrServantIds: [1, 2] }, // 50% want, 100% acceptable, size 2
        { id: "best-want", ssrServantIds: [1] }, // 100% want
      ],
      ratings,
    );
    expect(ranked.map((p) => p.id)).toEqual([
      "best-want",
      "higher-acceptable",
      "small-tie",
      "large-tie",
    ]);
  });

  it("applies deterministic slotIndex/sortOrder, label, and id tie-breakers when pool scores match", () => {
    const ranked = rankLuckyBagPools(
      [
        {
          id: "pool-z",
          label: "Saber B",
          sortOrder: 2,
          slotIndex: null,
          ssrServantIds: [1, 2],
        },
        {
          id: "pool-a",
          label: "Archer A",
          sortOrder: 1,
          slotIndex: null,
          ssrServantIds: [3, 4],
        },
        {
          id: "pool-b",
          label: "Saber A",
          sortOrder: 2,
          slotIndex: null,
          ssrServantIds: [5, 6],
        },
      ],
      {},
    );
    expect(ranked.map((p) => p.id)).toEqual(["pool-a", "pool-b", "pool-z"]);

    const mixedSlotRanked = rankLuckyBagPools(
      [
        {
          id: "null-slot-early-sort",
          label: "Fallback Pool",
          sortOrder: 0,
          slotIndex: null,
          ssrServantIds: [1, 2],
        },
        {
          id: "slot-two",
          label: "Slot Two",
          sortOrder: 5,
          slotIndex: 2,
          ssrServantIds: [3, 4],
        },
        {
          id: "slot-one",
          label: "Slot One",
          sortOrder: 9,
          slotIndex: 1,
          ssrServantIds: [5, 6],
        },
      ],
      {},
    );
    expect(mixedSlotRanked.map((p) => p.id)).toEqual([
      "null-slot-early-sort",
      "slot-one",
      "slot-two",
    ]);
  });

  it("cycles GSSR ratings through undefined -> want -> okay -> skip -> undefined", () => {
    expect(nextGssrRating(undefined)).toBe("want");
    expect(nextGssrRating("want")).toBe("okay");
    expect(nextGssrRating("okay")).toBe("skip");
    expect(nextGssrRating("skip")).toBeUndefined();
  });
});
