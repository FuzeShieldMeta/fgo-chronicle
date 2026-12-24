import "server-only";

import { cache } from "react";
import {
  buildIncomeLedger,
  forecastBalancesOnDay,
} from "~/app/timeline/_lib/income-ledger";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import { createRewardPreferences } from "~/app/timeline/_lib/reward-preferences";
import { calendarDays } from "~/app/timeline/_lib/schedule-layout";
import {
  forecastPullBudget,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import {
  getCachedServantCatalogue,
  getCuratorRevision,
} from "~/server/services/public-schedule";
import {
  getCachedTimelineIncome,
  getCachedTimelineList,
} from "~/server/api/routers/timeline";
import { withServantThumbnail } from "~/server/services/servant-thumbnails";
import { servantClassLabels } from "~/shared/servant-class.mjs";
import {
  formatPoolOddsPercent,
  isPaidBannerFormat,
} from "~/shared/banner-format";
import { composeBannerTitle } from "~/shared/schedule-display-title";
import type { CampaignPickup } from "~/app/timeline/_lib/banner-campaign";

function servantForecastWindow(now: Date) {
  const from = new Date(now);
  from.setUTCHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() + 730);
  const to = new Date(end);
  to.setUTCHours(23, 59, 59, 999);
  return { from, end, to };
}

function pickupWindows(banner: CampaignPickup) {
  const paid = isPaidBannerFormat(banner.format);
  const featuredList = (banner.featuredServants ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    rarity: s.rarity ?? null,
  }));
  const paidPools = (banner.paidPools ?? []).map((pool) => ({
    label: pool.label,
    size: pool.servants.length,
    servantIds: pool.servants.map((s) => s.id),
  }));
  const common = {
    name: banner.name,
    campaignName: banner.campaignName ?? null,
    siblingGroupKey: banner.siblingGroupKey,
    status: banner.status,
    format: banner.format,
    paid,
    featuredServants: featuredList,
    paidPools,
  };
  if (!paid && banner.planLineups?.length) {
    return banner.planLineups.map((lineup) => ({
      ...common,
      id: banner.key + ":" + lineup.sourceKey,
      startsAt: lineup.startsAt,
      endsAt: lineup.endsAt,
      startsAtPrecision: "EXACT" as const,
      endsAtPrecision: "EXACT" as const,
      servantIds: lineup.servantIds,
    }));
  }
  const members = new Set(banner.featuredServants?.map((s) => s.id));
  for (const pool of banner.paidPools ?? [])
    for (const servant of pool.servants) members.add(servant.id);
  return [
    {
      ...common,
      id: banner.key,
      startsAt: banner.startsAt,
      endsAt: banner.endsAt,
      startsAtPrecision: banner.startsAtPrecision,
      endsAtPrecision: banner.endsAtPrecision,
      servantIds: [...members],
    },
  ];
}

function extractCoFeaturedServants(
  pickup: Pickup,
  servantId: number,
): { names: string[]; extraCount: number } | null {
  if (pickup.paid) return null;
  const activeIds = new Set(pickup.servantIds);
  const seen = new Set<number>();
  const coFeatured = pickup.featuredServants.filter((candidate) => {
    if (candidate.id === servantId || !activeIds.has(candidate.id)) {
      return false;
    }
    if (seen.has(candidate.id)) return false;
    seen.add(candidate.id);
    return true;
  });
  if (coFeatured.length === 0) return null;
  const names = coFeatured.slice(0, 3).map((s) => s.name);
  return {
    names,
    extraCount: coFeatured.length - names.length,
  };
}

function buildBannerDetailNote(
  pickup: Pickup,
  servantId: number,
  coFeatured?: { names: string[]; extraCount: number } | null,
): string | null {
  if (pickup.paid) {
    const matchingPools = pickup.paidPools.filter((pool) =>
      pool.servantIds.includes(servantId),
    );
    if (pickup.format === "DESTINY_ORDER") {
      const slotCount = pickup.paidPools.length;
      if (slotCount > 0) {
        const slotPrefix =
          matchingPools.length === 1
            ? `${matchingPools[0]!.label} slot`
            : `Custom ${slotCount}-slot pool`;
        return `${slotPrefix} (${formatPoolOddsPercent(slotCount)} odds) · Excluded from SQ forecast.`;
      }
      return "Excluded from SQ forecast.";
    }
    if (matchingPools.length === 1) {
      const pool = matchingPools[0]!;
      return `${pool.label} (${pool.size} SSRs, ${formatPoolOddsPercent(pool.size)} odds) · Excluded from SQ forecast.`;
    }
    if (matchingPools.length > 1) {
      return `${matchingPools.length} Lucky Bag pools · Excluded from SQ forecast.`;
    }
    return "Excluded from SQ forecast.";
  }

  const resolved =
    coFeatured === undefined
      ? extractCoFeaturedServants(pickup, servantId)
      : coFeatured;
  if (!resolved) return null;
  const suffix = resolved.extraCount > 0 ? ` +${resolved.extraCount} more` : "";
  return `Also featured: ${resolved.names.join(", ")}${suffix}`;
}

type Pickup = ReturnType<typeof pickupWindows>[number];

function groupRotations(sorted: Pickup[]) {
  const campaigns: (Pickup & {
    rotationCount: number;
    rotations: (Pick<
      Pickup,
      "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision"
    > & { key: string })[];
  })[] = [];
  const groups = new Map<string, (typeof campaigns)[number]>();
  for (const pickup of sorted) {
    const isAllServantsCampaign =
      /^all servants summoning campaign\s*[:：]/iu.test(
        pickup.name.normalize("NFKC"),
      );
    const key = pickup.paid
      ? null
      : isAllServantsCampaign
        ? "all servants summoning campaign"
        : (pickup.siblingGroupKey ?? null);
    const previous = key ? groups.get(key) : undefined;
    const rotation = {
      key: pickup.id,
      startsAtPrecision: pickup.startsAtPrecision,
      endsAtPrecision: pickup.endsAtPrecision,
      startsAt: pickup.startsAt,
      endsAt: pickup.endsAt,
    };
    if (
      previous &&
      pickup.startsAt.getTime() - previous.startsAt.getTime() <= 30 * 86400000
    ) {
      previous.rotations.push(rotation);
      previous.rotationCount++;
      if (
        (pickup.endsAt ?? pickup.startsAt) >
        (previous.endsAt ?? previous.startsAt)
      ) {
        previous.endsAt = pickup.endsAt ?? pickup.startsAt;
        previous.endsAtPrecision =
          pickup.endsAtPrecision ?? pickup.startsAtPrecision;
      }
      if (pickup.status === "PROJECTED") previous.status = "PROJECTED";
    } else {
      const campaign = { ...pickup, rotationCount: 1, rotations: [rotation] };
      campaigns.push(campaign);
      if (key) groups.set(key, campaign);
    }
  }
  return campaigns;
}

export async function servantForecasts(
  servantId?: number,
  now = new Date(),
  providedRevision?: number,
) {
  const { from, end, to } = servantForecastWindow(now);
  const revision = providedRevision ?? (await getCuratorRevision());
  const servants = (await getCachedServantCatalogue(revision)).filter(
    (s) => servantId === undefined || s.id === servantId,
  );
  if (!servants.length) return [];
  const entries = await getCachedTimelineList(
    { from, to, categories: ["SUMMONING_CAMPAIGN"] },
    revision,
  );

  const byServant = new Map<number, Pickup[]>();
  for (const entry of entries) {
    if (
      entry.kind !== "BANNER" ||
      entry.format === "CE_POOL_INFO" ||
      entry.campaignAggregate
    )
      continue;
    for (const pickup of pickupWindows(entry)) {
      if (pickup.startsAt > end || (pickup.endsAt ?? pickup.startsAt) <= now)
        continue;
      for (const id of pickup.servantIds) {
        if (servantId !== undefined && servantId !== id) continue;
        const list = byServant.get(id) ?? [];
        list.push(pickup);
        byServant.set(id, list);
      }
    }
  }
  return servants.map((servant) => {
    const pickups = groupRotations(
      (byServant.get(servant.id) ?? []).sort(
        (a, b) =>
          a.startsAt.getTime() - b.startsAt.getTime() ||
          Number(a.paid) - Number(b.paid),
      ),
    ).map((pickup) => {
      const coFeatured = extractCoFeaturedServants(pickup, servant.id);
      return {
        ...pickup,
        coFeatured,
        detailNote: buildBannerDetailNote(pickup, servant.id, coFeatured),
      };
    });
    const standardBanners = pickups.filter((p) => !p.paid);
    const paidBanners = pickups.filter((p) => p.paid);
    const nextStandardBanner = standardBanners[0] ?? null;
    const nextAnyBanner = pickups[0] ?? null;
    const next = nextStandardBanner ?? nextAnyBanner;
    const profile = withServantThumbnail(servant);
    return {
      ...profile,
      className: servantClassLabels.includes(profile.className)
        ? profile.className
        : "Other",
      pickups,
      standardBanners,
      paidBanners,
      nextStandardBanner,
      nextAnyBanner,
      isLiveNow: next !== null && next.startsAt <= now,
    };
  });
}

export const loadServantPageData = cache(async (servantId: number) => {
  const now = new Date();
  const revision = await getCuratorRevision();
  const [forecast] = await servantForecasts(servantId, now, revision);
  if (!forecast) return null;
  const liveStandardBanner =
    forecast.standardBanners.find((b) => b.startsAt <= now) ?? null;
  const nextFutureStandardBanner =
    forecast.standardBanners.find((b) => b.startsAt > now) ?? null;
  let estimatedSq = 0;
  let estimatedTickets = 0;
  let savingsTargetDay: string | null = null;
  const cumulativePullsByBannerId: Record<string, number> = {};

  if (forecast.pickups.length > 0) {
    const startDay = now.toISOString().slice(0, 10);
    const { from, end, to } = servantForecastWindow(now);
    const endDay = end.toISOString().slice(0, 10);

    const futurePickupDays = forecast.pickups
      .filter((pickup) => pickup.startsAt > now && pickup.startsAt <= end)
      .map((pickup) => ({
        id: pickup.id,
        day: pickup.startsAt.toISOString().slice(0, 10),
      }));

    if (futurePickupDays.length > 0) {
      const furthestDay = futurePickupDays.reduce(
        (max, item) => (item.day > max ? item.day : max),
        startDay,
      );
      const boundedEndDay = furthestDay <= endDay ? furthestDay : endDay;
      const income = await getCachedTimelineIncome({ from, to }, revision);
      const days = calendarDays(startDay, boundedEndDay);
      const profile = createDefaultPlayerForecastProfile(startDay);
      const cells = buildIncomeLedger(
        days,
        income.filter(
          (item) =>
            item.expectedAt >= now &&
            item.expectedAt <= new Date(`${boundedEndDay}T23:59:59.999Z`),
        ),
        profile,
        "UTC",
        createRewardPreferences(),
      );

      for (const pickup of forecast.pickups) {
        if (pickup.startsAt <= now) {
          cumulativePullsByBannerId[pickup.id] = 0;
        } else if (pickup.startsAt <= end) {
          const day = pickup.startsAt.toISOString().slice(0, 10);
          const balances = forecastBalancesOnDay(cells, profile, startDay, day);
          cumulativePullsByBannerId[pickup.id] = forecastPullBudget(
            balances.SAINT_QUARTZ,
            balances.SUMMON_TICKET,
            0,
          ).total;
          if (nextFutureStandardBanner?.id === pickup.id) {
            savingsTargetDay = day;
            estimatedSq = balances.SAINT_QUARTZ;
            estimatedTickets = balances.SUMMON_TICKET;
          }
        }
      }
    } else {
      for (const pickup of forecast.pickups) {
        if (pickup.startsAt <= now) {
          cumulativePullsByBannerId[pickup.id] = 0;
        }
      }
    }
  }

  const sqPulls = forecastPullBudget(estimatedSq, 0, 0).total;
  const ticketPulls = forecastPullBudget(0, estimatedTickets, 0).total;
  const pulls = forecastPullBudget(estimatedSq, estimatedTickets, 0).total;

  let pityReachedBannerDate: string | null = null;
  if (nextFutureStandardBanner && pulls < summonPityThreshold) {
    const pityBanner = forecast.standardBanners.find(
      (b) =>
        b.startsAt > nextFutureStandardBanner.startsAt &&
        (cumulativePullsByBannerId[b.id] ?? 0) >= summonPityThreshold,
    );
    if (pityBanner) {
      pityReachedBannerDate = pityBanner.startsAt.toISOString().slice(0, 10);
    }
  }

  return {
    asOf: now,
    servant: forecast,
    liveStandardBanner,
    nextFutureStandardBanner,
    savingsTargetDay,
    estimatedSq,
    estimatedTickets,
    sqPulls,
    ticketPulls,
    pulls,
    pityReachedBannerDate,
    cumulativePullsByBannerId,
  };
});

export function fullBannerTitle(
  banner: { name: string; campaignName?: string | null } | null,
) {
  return composeBannerTitle(banner);
}

export { formatMonthYearUtc } from "~/app/timeline/_lib/schedule-date";

export function pullCount(n: number) {
  return n.toLocaleString("en-NZ") + (n === 1 ? " pull" : " pulls");
}
