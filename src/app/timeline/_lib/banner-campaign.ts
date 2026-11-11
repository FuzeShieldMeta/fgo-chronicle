import type { RouterOutputs } from "~/trpc/react";
import { sortFeaturedServants } from "~/shared/featured-servants";
import { calendarDayKey } from "./schedule-layout";

type TimelineEntry = RouterOutputs["timeline"]["list"][number];
export type CampaignPickup = Extract<TimelineEntry, { kind: "BANNER" }>;
export type CampaignEntry = TimelineEntry & {
  pickups?: CampaignPickup[];
  mixedStatus?: boolean;
};

export function pickupPlanningDay(
  pickup: Pick<
    CampaignPickup,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision"
  >,
  today: string,
  endDay: string,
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
  const earliest = start > today ? start : today;
  const latest = end < endDay ? end : endDay;
  return earliest <= latest ? earliest : null;
}

export function groupTimelineCampaigns(entries: readonly TimelineEntry[]) {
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
    const group = campaignKey ? groups.get(campaignKey) : undefined;
    if (!group || group.length < 2) {
      result.push(entry);
      continue;
    }
    if (consumed.has(campaignKey!)) continue;
    consumed.add(campaignKey!);
    const pickups = [...group].sort(
      (a, b) =>
        a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id),
    );
    const first = pickups[0]!;
    const last = pickups.reduce((a, b) =>
      (a.endsAt ?? a.startsAt) > (b.endsAt ?? b.startsAt) ? a : b,
    );
    const separator = first.name.lastIndexOf(": ");
    const name = separator > 0 ? first.name.slice(0, separator) : null;
    if (
      !name ||
      !pickups.every((pickup) => pickup.name.startsWith(`${name}: `))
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
      mixedStatus,
    });
  }
  return result;
}
