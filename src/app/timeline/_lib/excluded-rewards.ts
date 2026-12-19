import type { IncomeLedgerCell } from "./income-ledger";
import type { ForecastResourceType } from "./player-forecast";
import type { RewardPreferences } from "./reward-preferences";
import { englishRewardLabel } from "./reward-labels";
import { formatInt } from "./schedule-date";

export type ExcludedRewardCategoryId =
  | "PRIOR_LIMITED_RUN"
  | "TEMPORARY_INTERLUDE"
  | "SERVANT_OWNERSHIP"
  | "GRAND_DUEL_PROGRESSION"
  | "ACCOUNT_MILESTONES"
  | "OTHER_CONDITIONAL";

export type ExcludedRewardSort = "pending" | "sq" | "soonest";
export type ExcludedRewardFilter = "all" | "pending" | "included";

export type ExcludedRewardCategoryMeta = {
  id: ExcludedRewardCategoryId;
  label: string;
  description: string;
};

export const excludedRewardCategoryMeta: Readonly<
  Record<ExcludedRewardCategoryId, ExcludedRewardCategoryMeta>
> = {
  PRIOR_LIMITED_RUN: {
    id: "PRIOR_LIMITED_RUN",
    label: "Prior Limited Run Quests",
    description:
      "Already claimed if you completed the earlier limited-time run. Include these only if you missed the original release.",
  },
  TEMPORARY_INTERLUDE: {
    id: "TEMPORARY_INTERLUDE",
    label: "Temporary Interlude Campaigns",
    description:
      "Temporarily playable during the campaign without owning the Servant, unless you already cleared the Interlude previously.",
  },
  SERVANT_OWNERSHIP: {
    id: "SERVANT_OWNERSHIP",
    label: "Servant Ownership (Rank Up & Interludes)",
    description:
      "Requires owning the featured Servant and meeting their Ascension or Bond prerequisites.",
  },
  GRAND_DUEL_PROGRESSION: {
    id: "GRAND_DUEL_PROGRESSION",
    label: "Grand Duel & Class Score",
    description:
      "Requires Grand Graph, Grand Duel, or Class Score progression (such as Lv. 100+ Servants or unlocking score signs).",
  },
  ACCOUNT_MILESTONES: {
    id: "ACCOUNT_MILESTONES",
    label: "Account Progression Milestones",
    description:
      "Extra Master Mission milestones that depend on long-term account progress (Bond levels, quest totals, or ascensions).",
  },
  OTHER_CONDITIONAL: {
    id: "OTHER_CONDITIONAL",
    label: "Other Optional Rewards",
    description:
      "Excluded by default because eligibility depends on your account state.",
  },
};

export type ExcludedRewardItem = {
  id: string;
  day: string;
  name: string;
  eventName: string | null;
  amount: number;
  itemType: ForecastResourceType;
  eligibility: string | null;
  included: boolean;
  inclusionResolved: boolean;
  hasOverride: boolean;
  categoryId: ExcludedRewardCategoryId;
};

export type ExcludedRewardGroup = ExcludedRewardCategoryMeta & {
  items: ExcludedRewardItem[];
  totalSq: number;
  pendingSq: number;
  includedSq: number;
  ticketCount: number;
  pendingTicketCount: number;
  includedTicketCount: number;
  grailCount: number;
  pendingGrailCount: number;
  includedGrailCount: number;
  loreCount: number;
  pendingLoreCount: number;
  includedLoreCount: number;
  earliestDay: string;
  includedCount: number;
  pendingCount: number;
  overrideCount: number;
};

function normaliseComparisonText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

/**
 * Strips redundant leading "Clear <reward name>." / "Complete <reward name>."
 * prefixes when they simply echo the reward title, preserving any meaningful
 * condition or caveat that follows.
 */
export function formatExcludedEligibility(
  name: string,
  eligibility: string | null,
): string | null {
  if (!eligibility) return null;
  const trimmed = eligibility.trim();
  if (!trimmed) return null;
  const nameNorm = normaliseComparisonText(name);
  const eligNorm = normaliseComparisonText(trimmed);
  if (
    eligNorm === nameNorm ||
    eligNorm === `clear ${nameNorm}` ||
    eligNorm === `complete ${nameNorm}`
  ) {
    return null;
  }

  const firstPeriod = trimmed.indexOf(".");
  if (firstPeriod > 0 && firstPeriod < trimmed.length - 1) {
    const firstSentenceNorm = normaliseComparisonText(
      trimmed.slice(0, firstPeriod),
    );
    if (
      firstSentenceNorm === nameNorm ||
      firstSentenceNorm === `clear ${nameNorm}` ||
      firstSentenceNorm === `complete ${nameNorm}`
    ) {
      const rest = trimmed.slice(firstPeriod + 1).trim();
      if (rest) return rest;
    }
  }

  return trimmed;
}

export type ExcludedGroupResourceTotal = {
  resource: ForecastResourceType;
  amount: number;
  label: string;
};

export function excludedGroupResourceTotals(
  group: ExcludedRewardGroup,
  scope: "pending" | "included" | "total" = "pending",
): ExcludedGroupResourceTotal[] {
  const sq =
    scope === "pending"
      ? group.pendingSq
      : scope === "included"
        ? group.includedSq
        : group.totalSq;
  const tickets =
    scope === "pending"
      ? group.pendingTicketCount
      : scope === "included"
        ? group.includedTicketCount
        : group.ticketCount;
  const grails =
    scope === "pending"
      ? group.pendingGrailCount
      : scope === "included"
        ? group.includedGrailCount
        : group.grailCount;
  const lores =
    scope === "pending"
      ? group.pendingLoreCount
      : scope === "included"
        ? group.includedLoreCount
        : group.loreCount;

  const totals: ExcludedGroupResourceTotal[] = [];
  if (sq > 0) {
    totals.push({
      resource: "SAINT_QUARTZ",
      amount: sq,
      label: "SQ",
    });
  }
  if (tickets > 0) {
    totals.push({
      resource: "SUMMON_TICKET",
      amount: tickets,
      label: tickets === 1 ? "ticket" : "tickets",
    });
  }
  if (grails > 0) {
    totals.push({
      resource: "HOLY_GRAIL",
      amount: grails,
      label: grails === 1 ? "Grail" : "Grails",
    });
  }
  if (lores > 0) {
    totals.push({
      resource: "CRYSTALLIZED_LORE",
      amount: lores,
      label: lores === 1 ? "Lore" : "Lores",
    });
  }
  return totals;
}

export function formatExcludedGroupBadge(group: ExcludedRewardGroup): string {
  return excludedGroupResourceTotals(group)
    .map(({ amount, label }) => `${formatInt(amount)} ${label}`)
    .join(" · ");
}

export function classifyExcludedReward(input: {
  sourceType: string;
  sourceName: string;
  eligibility?: string | null;
}): ExcludedRewardCategoryId {
  const name = input.sourceName;
  const eligibility = input.eligibility ?? "";
  const combined = `${name} ${eligibility}`;

  if (
    /without owning the servant|temporarily playable/i.test(eligibility) ||
    (/interlude/i.test(combined) && /without owning/i.test(eligibility))
  ) {
    return "TEMPORARY_INTERLUDE";
  }

  if (
    /already claimed|earlier limited release|limited-time .* run|original run/i.test(
      eligibility,
    )
  ) {
    return "PRIOR_LIMITED_RUN";
  }

  if (
    /grand\s+(?:duel|score|certification|graph)|class score/i.test(combined)
  ) {
    return "GRAND_DUEL_PROGRESSION";
  }

  if (
    input.sourceType === "QUEST_CLEAR" &&
    /\brank[- ]?up\b|\bstrengthening\b|\binterlude\b/i.test(combined)
  ) {
    return "SERVANT_OWNERSHIP";
  }

  if (
    input.sourceType === "MASTER_MISSION" ||
    input.sourceType === "LIMITED_MISSION"
  ) {
    return "ACCOUNT_MILESTONES";
  }

  return "OTHER_CONDITIONAL";
}

function sortExcludedItems(
  items: readonly ExcludedRewardItem[],
  sortBy: ExcludedRewardSort,
): ExcludedRewardItem[] {
  return [...items].sort((a, b) => {
    if (sortBy === "pending") {
      const aPending = a.inclusionResolved ? 1 : 0;
      const bPending = b.inclusionResolved ? 1 : 0;
      if (aPending !== bPending) return aPending - bPending;
      const aSq = a.itemType === "SAINT_QUARTZ" ? a.amount : 0;
      const bSq = b.itemType === "SAINT_QUARTZ" ? b.amount : 0;
      return (
        bSq - aSq ||
        a.day.localeCompare(b.day) ||
        b.amount - a.amount ||
        a.name.localeCompare(b.name)
      );
    }
    if (sortBy === "sq") {
      const aSq = a.itemType === "SAINT_QUARTZ" ? a.amount : 0;
      const bSq = b.itemType === "SAINT_QUARTZ" ? b.amount : 0;
      return (
        bSq - aSq ||
        b.amount - a.amount ||
        a.day.localeCompare(b.day) ||
        a.name.localeCompare(b.name)
      );
    }
    return (
      a.day.localeCompare(b.day) ||
      b.amount - a.amount ||
      a.name.localeCompare(b.name)
    );
  });
}

export function sortExcludedRewardGroups(
  groups: readonly ExcludedRewardGroup[],
  sortBy: ExcludedRewardSort,
): ExcludedRewardGroup[] {
  return [...groups]
    .map((group) => ({
      ...group,
      items: sortExcludedItems(group.items, sortBy),
    }))
    .sort((a, b) => {
      if (sortBy === "pending") {
        return (
          b.pendingSq - a.pendingSq ||
          b.pendingCount - a.pendingCount ||
          b.totalSq - a.totalSq ||
          a.label.localeCompare(b.label)
        );
      }
      if (sortBy === "soonest") {
        return (
          a.earliestDay.localeCompare(b.earliestDay) ||
          b.totalSq - a.totalSq ||
          a.label.localeCompare(b.label)
        );
      }
      return (
        b.totalSq - a.totalSq ||
        b.items.length - a.items.length ||
        a.label.localeCompare(b.label)
      );
    });
}

export function filterExcludedRewardGroups(
  groups: readonly ExcludedRewardGroup[],
  filterBy: ExcludedRewardFilter,
): ExcludedRewardGroup[] {
  if (filterBy === "all") return [...groups];
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        filterBy === "pending" ? !item.inclusionResolved : item.included,
      ),
    }))
    .filter((group) => group.items.length > 0);
}

export function groupExcludedRewards(
  ledgerCells: ReadonlyMap<string, IncomeLedgerCell>,
  preferences: RewardPreferences,
  sortBy: ExcludedRewardSort = "pending",
): ExcludedRewardGroup[] {
  const seen = new Map<string, ExcludedRewardItem>();

  for (const cell of ledgerCells.values()) {
    for (const contribution of cell.contributions) {
      if (contribution.defaultIncluded !== false) continue;
      if (contribution.amount <= 0 || seen.has(contribution.id)) continue;

      const eventName = contribution.rewardSource.event?.name ?? null;
      const displayName = englishRewardLabel(contribution.rewardSource.name, {
        eventName,
        sourceType: contribution.rewardSource.type,
      });
      const categoryId = classifyExcludedReward({
        sourceType: contribution.rewardSource.type,
        sourceName: displayName,
        eligibility: contribution.eligibility,
      });
      const hasOverride = Object.hasOwn(
        preferences.includedByRewardId,
        contribution.id,
      );

      seen.set(contribution.id, {
        id: contribution.id,
        day: cell.day,
        name: displayName,
        eventName,
        amount: contribution.amount,
        itemType: contribution.itemType,
        eligibility: formatExcludedEligibility(
          displayName,
          contribution.eligibility ?? null,
        ),
        included: contribution.included,
        inclusionResolved: contribution.inclusionResolved,
        hasOverride,
        categoryId,
      });
    }
  }

  const byCategory = new Map<ExcludedRewardCategoryId, ExcludedRewardItem[]>();
  for (const item of seen.values()) {
    const list = byCategory.get(item.categoryId);
    if (list) list.push(item);
    else byCategory.set(item.categoryId, [item]);
  }

  const groups: ExcludedRewardGroup[] = [];
  for (const [categoryId, items] of byCategory.entries()) {
    items.sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        b.amount - a.amount ||
        a.name.localeCompare(b.name),
    );
    let totalSq = 0;
    let pendingSq = 0;
    let includedSq = 0;
    let ticketCount = 0;
    let pendingTicketCount = 0;
    let includedTicketCount = 0;
    let grailCount = 0;
    let pendingGrailCount = 0;
    let includedGrailCount = 0;
    let loreCount = 0;
    let pendingLoreCount = 0;
    let includedLoreCount = 0;
    let includedCount = 0;
    let pendingCount = 0;
    let overrideCount = 0;
    for (const item of items) {
      if (item.itemType === "SAINT_QUARTZ") {
        totalSq += item.amount;
        if (!item.inclusionResolved) pendingSq += item.amount;
        if (item.included) includedSq += item.amount;
      } else if (item.itemType === "SUMMON_TICKET") {
        ticketCount += item.amount;
        if (!item.inclusionResolved) pendingTicketCount += item.amount;
        if (item.included) includedTicketCount += item.amount;
      } else if (item.itemType === "HOLY_GRAIL") {
        grailCount += item.amount;
        if (!item.inclusionResolved) pendingGrailCount += item.amount;
        if (item.included) includedGrailCount += item.amount;
      } else if (item.itemType === "CRYSTALLIZED_LORE") {
        loreCount += item.amount;
        if (!item.inclusionResolved) pendingLoreCount += item.amount;
        if (item.included) includedLoreCount += item.amount;
      }
      if (item.included) includedCount += 1;
      if (!item.inclusionResolved) pendingCount += 1;
      if (item.hasOverride) overrideCount += 1;
    }
    groups.push({
      ...excludedRewardCategoryMeta[categoryId],
      items,
      totalSq,
      pendingSq,
      includedSq,
      ticketCount,
      pendingTicketCount,
      includedTicketCount,
      grailCount,
      pendingGrailCount,
      includedGrailCount,
      loreCount,
      pendingLoreCount,
      includedLoreCount,
      earliestDay: items[0]?.day ?? "9999-12-31",
      includedCount,
      pendingCount,
      overrideCount,
    });
  }

  return sortExcludedRewardGroups(groups, sortBy);
}
