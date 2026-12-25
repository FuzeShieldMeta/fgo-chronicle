export type BannerFormat =
  "STANDARD" | "CE_POOL_INFO" | "LUCKY_BAG" | "DESTINY_ORDER";

export type GssrServantRating = "want" | "okay" | "skip";

export interface BannerFormatMetadata {
  label: string;
  description: string;
  plannable: boolean;
  paidOnly: boolean;
}

const bannerFormatMetadata: Readonly<
  Record<BannerFormat, BannerFormatMetadata>
> = {
  STANDARD: {
    label: "Standard pickup",
    description: "Standard Saint Quartz and Summon Ticket pickup banner.",
    plannable: true,
    paidOnly: false,
  },
  CE_POOL_INFO: {
    label: "Craft Essence pool",
    description:
      "Informational Craft Essence campaign without standard 330-summon pity. Dates and source links are shown for reference.",
    plannable: false,
    paidOnly: false,
  },
  LUCKY_BAG: {
    label: "Lucky Bag (Paid SQ)",
    description:
      "Paid Saint Quartz guaranteed SSR summon. Excluded from SQ forecast.",
    plannable: false,
    paidOnly: true,
  },
  DESTINY_ORDER: {
    label: "Destiny Order (Paid SQ)",
    description:
      "Paid Saint Quartz custom-pool summon. Excluded from SQ forecast.",
    plannable: false,
    paidOnly: true,
  },
};

export function isStandardPlannableBanner(
  format?: BannerFormat | null,
): boolean {
  return (format ?? "STANDARD") === "STANDARD";
}

export function isPaidBannerFormat(format?: BannerFormat | null): boolean {
  return format === "LUCKY_BAG" || format === "DESTINY_ORDER";
}

export function bannerFormatMeta(
  format?: BannerFormat | null,
): BannerFormatMetadata {
  return bannerFormatMetadata[format ?? "STANDARD"];
}

export function defaultPaidSqCost(format?: BannerFormat | null): number | null {
  if (format === "DESTINY_ORDER") return 30;
  if (format === "LUCKY_BAG") return 15;
  return null;
}

export function formatPaidBannerBadge(format?: BannerFormat | null): string {
  const cost = defaultPaidSqCost(format);
  if (format === "LUCKY_BAG") {
    return cost ? `Lucky Bag · ${cost} Paid SQ` : "Lucky Bag · Paid SQ";
  }
  if (format === "DESTINY_ORDER") {
    return cost ? `Destiny Order · ${cost} Paid SQ` : "Destiny Order · Paid SQ";
  }
  return "Paid SQ";
}

export function formatPaidBannerCost(
  paidSqCost: number,
  maxSummons?: number | null,
): string {
  if (maxSummons && maxSummons > 1) {
    return `${paidSqCost} Paid SQ × ${maxSummons} rolls`;
  }
  return `${paidSqCost} Paid SQ`;
}

export function formatPoolOddsPercent(poolSize: number): string {
  if (poolSize <= 0 || !Number.isFinite(poolSize)) return "0.0%";
  return `${(100 / poolSize).toFixed(1)}%`;
}

export interface LuckyBagPoolEvaluation {
  total: number;
  wantCount: number;
  okayCount: number;
  skipCount: number;
  unratedCount: number;
  wantPct: number;
  okayPct: number;
  acceptablePct: number;
  skipPct: number;
}

export function evaluateLuckyBagPool(
  ssrIds: readonly number[],
  ratings: Readonly<Record<number, GssrServantRating>>,
): LuckyBagPoolEvaluation {
  const total = ssrIds.length;
  let wantCount = 0;
  let okayCount = 0;
  let skipCount = 0;
  for (const id of ssrIds) {
    const rating = ratings[id];
    if (rating === "want") wantCount++;
    else if (rating === "okay") okayCount++;
    else if (rating === "skip") skipCount++;
  }
  const unratedCount = total - wantCount - okayCount - skipCount;
  const pct = (count: number) => (total > 0 ? (count / total) * 100 : 0);
  return {
    total,
    wantCount,
    okayCount,
    skipCount,
    unratedCount,
    wantPct: pct(wantCount),
    okayPct: pct(okayCount),
    acceptablePct: pct(wantCount + okayCount),
    skipPct: pct(skipCount),
  };
}

export function rankLuckyBagPools<
  T extends {
    id: string;
    ssrServantIds: readonly number[];
    slotIndex?: number | null;
    sortOrder?: number;
    label?: string;
  },
>(
  pools: readonly T[],
  ratings: Readonly<Record<number, GssrServantRating>>,
): Array<T & { evaluation: LuckyBagPoolEvaluation }> {
  return pools
    .map((pool) => ({
      ...pool,
      evaluation: evaluateLuckyBagPool(pool.ssrServantIds, ratings),
    }))
    .sort((a, b) => {
      if (b.evaluation.wantPct !== a.evaluation.wantPct) {
        return b.evaluation.wantPct - a.evaluation.wantPct;
      }
      if (b.evaluation.acceptablePct !== a.evaluation.acceptablePct) {
        return b.evaluation.acceptablePct - a.evaluation.acceptablePct;
      }
      if (a.evaluation.total !== b.evaluation.total) {
        return a.evaluation.total - b.evaluation.total;
      }
      const aOrder = a.slotIndex ?? a.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const bOrder = b.slotIndex ?? b.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      const labelDiff = (a.label ?? "").localeCompare(b.label ?? "", "en");
      if (labelDiff !== 0) return labelDiff;
      return a.id.localeCompare(b.id);
    });
}

export function nextGssrRating(
  current: GssrServantRating | undefined,
): GssrServantRating | undefined {
  if (!current) return "want";
  if (current === "want") return "okay";
  if (current === "okay") return "skip";
  return undefined;
}
