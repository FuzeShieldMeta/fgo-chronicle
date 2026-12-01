import type { RouterOutputs } from "~/trpc/react";
import { sortFeaturedServants } from "~/shared/featured-servants";
import { calendarDayKey } from "./schedule-layout";
import type { SummonSession } from "./summon-session";

type TimelineEntry = RouterOutputs["timeline"]["list"][number];
export type CampaignPickup = Extract<TimelineEntry, { kind: "BANNER" }>;
export type CampaignEntry = TimelineEntry & {
  pickups?: CampaignPickup[];
  mixedStatus?: boolean;
  aliasKeys?: string[];
};

export function pickupDayRange(
  pickup: Pick<
    CampaignPickup,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision"
  >,
  timeZone: string,
) {
  const start = calendarDayKey(
    pickup.startsAt,
    pickup.startsAtPrecision,
    timeZone,
  );
  const end = pickup.endsAt
    ? calendarDayKey(pickup.endsAt, pickup.endsAtPrecision ?? "EXACT", timeZone)
    : start;
  return { start, end };
}

export function pickupPlanningDay(
  pickup: Parameters<typeof pickupDayRange>[0] &
    Pick<Partial<CampaignPickup>, "planLineups">,
  today: string,
  endDay: string,
  timeZone: string,
  servantId?: number,
): string | null {
  if (pickup.planLineups?.length) {
    let first: string | null = null;
    for (const lineup of pickup.planLineups) {
      if (servantId !== undefined && !lineup.servantIds.includes(servantId))
        continue;
      const day = pickupPlanningDay(
        { ...lineup, startsAtPrecision: "EXACT", endsAtPrecision: "EXACT" },
        today,
        endDay,
        timeZone,
      );
      if (day && (first === null || day < first)) first = day;
    }
    return first;
  }
  const { start, end } = pickupDayRange(pickup, timeZone);
  const earliest = start > today ? start : today;
  const latest = end < endDay ? end : endDay;
  return earliest <= latest ? earliest : null;
}

export function pickupIncludesDay(
  pickup: Parameters<typeof pickupDayRange>[0],
  day: string,
  timeZone: string,
) {
  const { start, end } = pickupDayRange(pickup, timeZone);
  return day >= start && day <= end;
}

export function isSummonPickupAvailable(
  session: Pick<SummonSession, "banner" | "target" | "day">,
  pickups: readonly CampaignPickup[],
  timeZone: string,
) {
  const target = session.target.servantId;
  const usesBannerKey =
    session.banner.lineupKey === `banner:${session.banner.id}`;
  return pickups.some((pickup) => {
    if (pickup.id !== session.banner.id || pickup.campaignAggregate)
      return false;
    if (pickup.planLineups?.length) {
      return pickup.planLineups.some(
        (lineup) =>
          (usesBannerKey || lineup.sourceKey === session.banner.lineupKey) &&
          pickupIncludesDay(
            { ...lineup, startsAtPrecision: "EXACT", endsAtPrecision: "EXACT" },
            session.day,
            timeZone,
          ) &&
          (target === null || lineup.servantIds.includes(target)),
      );
    }
    return (
      usesBannerKey &&
      pickupIncludesDay(pickup, session.day, timeZone) &&
      (target === null ||
        pickup.featuredServants?.some(({ id }) => id === target))
    );
  });
}

export function unavailablePlannedSessionIds(
  sessions: readonly SummonSession[],
  pickups: readonly CampaignPickup[],
  {
    fromDay,
    throughDay,
    timeZone,
  }: { fromDay: string; throughDay: string; timeZone: string },
) {
  const unavailable = new Set<string>();
  for (const session of sessions) {
    if (
      session.status === "PLANNED" &&
      session.day >= fromDay &&
      session.day <= throughDay &&
      !isSummonPickupAvailable(session, pickups, timeZone)
    )
      unavailable.add(session.id);
  }
  return unavailable;
}

export type AvailabilityAction = "hover" | "leave" | "focus" | "blur" | "pin";

export type CampaignAvailabilityPreview = {
  campaignKey: string;
  pickupKeys: string[];
};

export function campaignAvailability(
  pickups: readonly CampaignPickup[],
  timeZone: string,
) {
  const ranges = new Map<
    string,
    { start: string; end: string; estimated: boolean }
  >();
  for (const pickup of pickups) {
    if (!pickup.endsAt) continue;
    const range = pickupDayRange(pickup, timeZone);
    if (range.end < range.start) continue;
    const key = `${range.start}:${range.end}`;
    const estimated =
      pickup.status === "PROJECTED" ||
      pickup.startsAtPrecision !== "EXACT" ||
      pickup.endsAtPrecision !== "EXACT";
    ranges.set(key, {
      ...range,
      estimated: estimated || (ranges.get(key)?.estimated ?? false),
    });
  }
  return [...ranges.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export function groupTimelineCampaigns(
  entries: readonly TimelineEntry[],
  timeZone = "UTC",
) {
  const groups = new Map<string, CampaignPickup[]>();
  for (const entry of entries) {
    if (entry.kind !== "BANNER" || !entry.campaignKey) continue;
    const group = groups.get(entry.campaignKey) ?? [];
    group.push(entry);
    groups.set(entry.campaignKey, group);
  }
  const consumed = new Set<string>();
  const result: CampaignEntry[] = [];
  for (const entry of entries) {
    const campaignKey = entry.kind === "BANNER" ? entry.campaignKey : null;
    const members = campaignKey ? groups.get(campaignKey) : undefined;
    const group = members?.filter((member) => !member.campaignAggregate);
    const aliasKeys = members
      ?.filter((member) => member.campaignAggregate)
      .map((member) => member.key);
    if (!group || group.length < 2) {
      if (entry.kind !== "BANNER" || !entry.campaignAggregate || !group?.length)
        result.push(entry);
      continue;
    }
    if (consumed.has(campaignKey!)) continue;
    consumed.add(campaignKey!);
    const boundaries = group
      .map((pickup) => {
        const end = pickup.endsAt ?? pickup.startsAt;
        const endPrecision = pickup.endsAtPrecision ?? pickup.startsAtPrecision;
        return {
          pickup,
          startDay: calendarDayKey(
            pickup.startsAt,
            pickup.startsAtPrecision,
            timeZone,
          ),
          endDay: calendarDayKey(end, endPrecision, timeZone),
          end,
          endPrecision,
        };
      })
      .sort(
        (a, b) =>
          a.startDay.localeCompare(b.startDay) ||
          (a.pickup.startsAtPrecision === b.pickup.startsAtPrecision
            ? 0
            : a.pickup.startsAtPrecision === "DATE_ONLY"
              ? -1
              : 1) ||
          a.pickup.startsAt.getTime() - b.pickup.startsAt.getTime() ||
          a.pickup.id.localeCompare(b.pickup.id),
      );
    const pickups = boundaries.map(({ pickup }) => pickup);
    const first = pickups[0]!;
    const last = boundaries.reduce((a, b) => {
      const days = a.endDay.localeCompare(b.endDay);
      if (days !== 0) return days > 0 ? a : b;
      if (a.endPrecision !== b.endPrecision)
        return a.endPrecision === "DATE_ONLY" ? a : b;
      return a.end >= b.end ? a : b;
    }).pickup;
    const separator = first.name.lastIndexOf(": ");
    const name =
      first.campaignName ??
      (separator > 0 ? first.name.slice(0, separator) : null);
    if (
      !name ||
      !pickups.every((pickup) =>
        first.campaignName
          ? pickup.campaignName === name
          : pickup.name.startsWith(`${name}: `),
      )
    ) {
      result.push(...pickups);
      continue;
    }
    const servants = new Map(
      pickups.flatMap((pickup) =>
        (pickup.featuredServants ?? []).map((servant) => [servant.id, servant]),
      ),
    );
    const mixedStatus = pickups.some(
      (pickup) => pickup.status !== first.status,
    );
    result.push({
      ...first,
      key: campaignKey!,
      name,
      endsAt: last.endsAt ?? last.startsAt,
      endsAtPrecision: last.endsAtPrecision ?? last.startsAtPrecision,
      status: pickups.some((pickup) => pickup.status === "PROJECTED")
        ? "PROJECTED"
        : pickups.some((pickup) => pickup.status === "CURATED")
          ? "CURATED"
          : "OFFICIAL",
      featuredServants: sortFeaturedServants([...servants.values()]),
      pickups,
      aliasKeys,
      mixedStatus,
    });
  }
  return result;
}

export function campaignEntryKeys(entry: CampaignEntry) {
  return [
    entry.key,
    ...(entry.pickups ?? []).map((pickup) => pickup.key),
    ...(entry.aliasKeys ?? []),
  ];
}
export function campaignContainsEntry(
  entry: CampaignEntry,
  key: string | null,
) {
  return key !== null && campaignEntryKeys(entry).includes(key);
}
