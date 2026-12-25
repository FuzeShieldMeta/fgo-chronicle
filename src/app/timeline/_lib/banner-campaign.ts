import { sortFeaturedServants } from "~/shared/featured-servants";
import {
  calendarDayDistance as signedCalendarDayDistance,
  calendarDayKey,
} from "./schedule-layout";
import type { SummonSession } from "./summon-session";
import type { TimelineEntry } from "./timeline-types";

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

export function findNextAvailablePickupForServant(
  pickups: readonly CampaignPickup[],
  servantId: number,
  fromDay: string,
  throughDay: string,
  timeZone: string,
): { pickup: CampaignPickup; day: string } | null {
  let earliest: { pickup: CampaignPickup; day: string } | null = null;
  for (const pickup of pickups) {
    const hasServant =
      (pickup.featuredServants?.some((servant) => servant.id === servantId) ??
        false) ||
      (pickup.planLineups?.some((lineup) =>
        lineup.servantIds.includes(servantId),
      ) ??
        false);
    if (!hasServant) continue;
    const day = pickupPlanningDay(
      pickup,
      fromDay,
      throughDay,
      timeZone,
      servantId,
    );
    if (day && (!earliest || day < earliest.day)) {
      earliest = { pickup, day };
    }
  }
  return earliest;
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

const defaultMaxRelinkDateShiftDays = 21;

function calendarDayDistance(left: string, right: string) {
  return Math.abs(signedCalendarDayDistance(left, right));
}

function clampDayToRange(day: string, start: string, end: string) {
  if (day < start) return start;
  if (day > end) return end;
  return day;
}

type RelinkCandidate = {
  pickup: CampaignPickup;
  lineupKey: string;
  day: string;
};

function pickupTargetWindows(
  pickup: CampaignPickup,
  targetServantId: number,
  timeZone: string,
) {
  if (pickup.planLineups?.length) {
    return pickup.planLineups
      .filter((lineup) => lineup.servantIds.includes(targetServantId))
      .map((lineup) => ({
        pickup,
        lineupKey: lineup.sourceKey,
        ...pickupDayRange(
          {
            startsAt: lineup.startsAt,
            endsAt: lineup.endsAt,
            startsAtPrecision: "EXACT",
            endsAtPrecision: "EXACT",
          },
          timeZone,
        ),
      }));
  }
  if (!pickup.featuredServants?.some(({ id }) => id === targetServantId)) {
    return [];
  }
  return [
    {
      pickup,
      lineupKey: `banner:${pickup.id}`,
      ...pickupDayRange(pickup, timeZone),
    },
  ];
}

function findRelinkCandidate(
  session: SummonSession,
  pickups: readonly CampaignPickup[],
  {
    fromDay,
    throughDay,
    timeZone,
    legacyFamilyByBannerId,
    maxDateShiftDays = defaultMaxRelinkDateShiftDays,
  }: {
    fromDay: string;
    throughDay: string;
    timeZone: string;
    legacyFamilyByBannerId?: Readonly<Record<string, string>>;
    maxDateShiftDays?: number;
  },
): RelinkCandidate | null {
  const targetServantId = session.target.servantId;
  if (targetServantId === null) return null;

  const nonAggregatePickups = pickups.filter(
    (pickup) => !pickup.campaignAggregate,
  );
  const sameBanner = nonAggregatePickups.find(
    (pickup) => pickup.id === session.banner.id,
  );

  // Case 1: The same Banner.id still exists (e.g. Global takeover updated a
  // lineup key or shifted dates slightly).
  if (sameBanner) {
    const windows = pickupTargetWindows(sameBanner, targetServantId, timeZone);
    const sameDay = windows.filter(
      (window) => session.day >= window.start && session.day <= window.end,
    );
    if (sameDay.length === 1) {
      return {
        pickup: sameBanner,
        lineupKey: sameDay[0]!.lineupKey,
        day: session.day,
      };
    }
    if (sameDay.length === 0) {
      const shifted = windows
        .map((window) => ({
          pickup: sameBanner,
          lineupKey: window.lineupKey,
          day: clampDayToRange(session.day, window.start, window.end),
        }))
        .filter(
          (candidate) =>
            candidate.day >= fromDay &&
            candidate.day <= throughDay &&
            calendarDayDistance(session.day, candidate.day) <= maxDateShiftDays,
        );
      if (shifted.length === 1) return shifted[0]!;
    }
    return null;
  }

  // Case 2: The saved Banner.id no longer exists (e.g. pre-importer banner
  // replacement or a Global takeover that created a new banner record).
  const knownFamilyId =
    session.banner.familyId ??
    legacyFamilyByBannerId?.[session.banner.id] ??
    null;

  let sameDayCandidates: RelinkCandidate[] = [];
  for (const pickup of nonAggregatePickups) {
    for (const window of pickupTargetWindows(
      pickup,
      targetServantId,
      timeZone,
    )) {
      if (session.day >= window.start && session.day <= window.end) {
        sameDayCandidates.push({
          pickup,
          lineupKey: window.lineupKey,
          day: session.day,
        });
      }
    }
  }

  if (sameDayCandidates.length > 1 && knownFamilyId) {
    const byFamily = sameDayCandidates.filter(
      (candidate) => candidate.pickup.family?.id === knownFamilyId,
    );
    if (byFamily.length > 0) sameDayCandidates = byFamily;
  }
  if (sameDayCandidates.length > 1 && session.banner.campaignKey) {
    const byCampaign = sameDayCandidates.filter(
      (candidate) =>
        candidate.pickup.campaignKey === session.banner.campaignKey,
    );
    if (byCampaign.length > 0) sameDayCandidates = byCampaign;
  }
  if (sameDayCandidates.length === 1) return sameDayCandidates[0]!;
  if (sameDayCandidates.length > 1 || !knownFamilyId) return null;

  // Fallback for shifted dates within the exact same EventFamily.
  const familyShifted: RelinkCandidate[] = [];
  for (const pickup of nonAggregatePickups) {
    if (pickup.family?.id !== knownFamilyId) continue;
    for (const window of pickupTargetWindows(
      pickup,
      targetServantId,
      timeZone,
    )) {
      const nearestDay = clampDayToRange(session.day, window.start, window.end);
      if (
        nearestDay >= fromDay &&
        nearestDay <= throughDay &&
        calendarDayDistance(session.day, nearestDay) <= maxDateShiftDays
      ) {
        familyShifted.push({
          pickup,
          lineupKey: window.lineupKey,
          day: nearestDay,
        });
      }
    }
  }
  return familyShifted.length === 1 ? familyShifted[0]! : null;
}

export function relinkPlannedSessions(
  sessions: readonly SummonSession[],
  pickups: readonly CampaignPickup[],
  options: {
    fromDay: string;
    throughDay: string;
    timeZone: string;
    legacyFamilyByBannerId?: Readonly<Record<string, string>>;
    maxDateShiftDays?: number;
    now?: string;
  },
): { sessions: SummonSession[]; relinkedIds: string[] } {
  const relinkedIds: string[] = [];
  let changed = false;
  const now = options.now ?? new Date().toISOString();

  const next = sessions.map((session) => {
    if (
      session.status !== "PLANNED" ||
      session.day < options.fromDay ||
      session.day > options.throughDay ||
      isSummonPickupAvailable(session, pickups, options.timeZone)
    ) {
      return session;
    }

    const candidate = findRelinkCandidate(session, pickups, options);
    if (!candidate) return session;

    changed = true;
    relinkedIds.push(session.id);
    return {
      ...session,
      day: candidate.day,
      banner: {
        id: candidate.pickup.id,
        name: candidate.pickup.name,
        lineupKey: candidate.lineupKey,
        familyId: candidate.pickup.family?.id ?? null,
        campaignKey: candidate.pickup.campaignKey ?? null,
      },
      updatedAt: now,
    };
  });

  return {
    sessions: changed ? next : (sessions as SummonSession[]),
    relinkedIds,
  };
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
    const campaignWikiUrl =
      pickups.find((pickup) => pickup.campaignWikiUrl)?.campaignWikiUrl ??
      (pickups.every((pickup) => pickup.wikiUrl === first.wikiUrl)
        ? first.wikiUrl
        : undefined);
    result.push({
      ...first,
      wikiUrl: campaignWikiUrl,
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
