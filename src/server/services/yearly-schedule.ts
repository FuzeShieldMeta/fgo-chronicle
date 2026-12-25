import {
  curatedEventIntervalOrWhere,
  getCuratorRevision,
  incomeSourceEventTypes,
  intervalWhere,
  publicEventCurationSelect,
  publicTimelineCacheOptions,
} from "./public-schedule";
import type { Banner } from "../../../generated/prisma";
import { unstable_cache } from "next/cache";
import superjson from "superjson";
import { db } from "~/server/db";
import { isPaidBannerFormat } from "~/shared/banner-format";
import { sortFeaturedServants } from "~/shared/featured-servants";
import { resolveEffectiveEventWikiUrl } from "~/shared/fandom-wiki.mjs";
import { isMirroredEventBannerUrl } from "~/shared/servant-assets-config.mjs";
import { projectedScheduleTitle } from "~/shared/schedule-display-title";
import {
  preferEnglishCampaignName,
  publicBannerLabel,
  weeklyJpCampaignLabel,
} from "./banner-campaign";
import {
  effectiveBanner,
  effectiveEvent,
  eventIsHidden,
  overlapsRange,
} from "./effective-schedule";
import {
  publicBannerDateOverlaySelect,
  publicDateEvidenceSelect,
  publicEventDateOverlaySelect,
  publicEventGlobalBaselineSelect,
} from "./global-baseline-select";
import { withServantThumbnail } from "./servant-thumbnails";

const previewLimit = 10;
const scheduleFields = {
  id: true,
  name: true,
  startsAt: true,
  startsAtPrecision: true,
  endsAt: true,
  endsAtPrecision: true,
  status: true,
  sourceRegion: true,
  updatedAt: true,
} as const;

function dates(
  entry: Pick<
    Banner,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision" | "status"
  >,
) {
  const { startsAt, endsAt, startsAtPrecision, endsAtPrecision, status } =
    entry;
  return { startsAt, endsAt, startsAtPrecision, endsAtPrecision, status };
}

export async function queryYearlyScheduleEntries(year: number) {
  // Allow a day on either side for local New Year boundaries.
  const from = new Date(Date.UTC(year - 1, 11, 31));
  const to = new Date(Date.UTC(year + 1, 0, 2) - 1);
  const interval = intervalWhere(from, to);
  const [events, banners] = await Promise.all([
    db.event.findMany({
      relationLoadStrategy: "join",
      where: {
        type: {
          notIn: [...incomeSourceEventTypes],
        },
        OR: [
          interval,
          { globalBaseline: { is: interval } },
          { dateOverlay: { is: interval } },
          ...curatedEventIntervalOrWhere(from, to),
        ],
      },
      select: {
        ...scheduleFields,
        sourceKey: true,
        sourceUrl: true,
        type: true,
        hasLottery: true,
        wikiUrl: true,
        wikiUrlLocked: true,
        sourceStartsAt: true,
        sourceEndsAt: true,
        curation: publicEventCurationSelect,
        globalBaseline: publicEventGlobalBaselineSelect,
        dateEvidence: publicDateEvidenceSelect,
        dateOverlay: publicEventDateOverlaySelect,
        family: {
          select: {
            id: true,
            name: true,
            artworkUrl: true,
            artworkReviewedAt: true,
            curation: { select: { active: true, name: true } },
          },
        },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    db.banner.findMany({
      relationLoadStrategy: "join",
      where: {
        hidden: false,
        OR: [interval, { dateOverlay: { is: interval } }],
      },
      select: {
        ...scheduleFields,
        format: true,
        sourceUrl: true,
        dateOverlay: publicBannerDateOverlaySelect,
        sourceIdentities: {
          select: {
            sourceKey: true,
            campaignKey: true,
            aggregate: true,
            campaign: { select: { name: true } },
          },
        },
        featured: {
          take: previewLimit,
          orderBy: [{ servant: { rarity: "desc" } }, { servantId: "asc" }],
          select: {
            servant: {
              select: {
                id: true,
                name: true,
                className: true,
                rarity: true,
                faceId: true,
                thumbnailPath: true,
                atlasNaAvailable: true,
              },
            },
          },
        },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const fiveStarCounts = banners.length
    ? await db.bannerServant.groupBy({
        by: ["bannerId"],
        where: {
          bannerId: { in: banners.map((b) => b.id) },
          servant: { rarity: 5 },
        },
        _count: { _all: true },
      })
    : [];
  const counts = new Map(
    fiveStarCounts.map((row) => [row.bannerId, row._count._all]),
  );
  const english = new Map<string, string>();
  for (const banner of banners) {
    for (const identity of banner.sourceIdentities) {
      if (
        identity.aggregate &&
        identity.campaignKey &&
        preferEnglishCampaignName(undefined, banner.name)
      )
        english.set(identity.campaignKey, banner.name);
    }
  }
  const effective = banners.map(effectiveBanner);
  const windows = new Map<string, typeof effective>();
  for (const banner of effective) {
    if (
      !overlapsRange(banner, from, to) ||
      banner.sourceIdentities.some((i) => i.aggregate)
    )
      continue;
    const keys = new Set(
      banner.sourceIdentities.map((i) => i.campaignKey).filter(Boolean),
    );
    const campaign = keys.size === 1 ? [...keys][0] : null;
    const key = campaign
      ? JSON.stringify([campaign, banner.format, dates(banner)])
      : banner.id;
    const group = windows.get(key) ?? [];
    group.push(banner);
    windows.set(key, group);
  }
  const pickups = [...windows.values()].map((group) => {
    const first = group[0]!;
    const identity = first.sourceIdentities.find((i) => i.campaignKey);
    const campaignName = weeklyJpCampaignLabel(
      preferEnglishCampaignName(
        identity?.campaign?.name,
        english.get(identity?.campaignKey ?? ""),
      ),
    );
    const roster = sortFeaturedServants([
      ...new Map(
        group.flatMap((b) =>
          b.featured.map(({ servant }) => [servant.id, servant] as const),
        ),
      ).values(),
    ]);
    const fiveStarRoster = roster.filter((servant) => servant.rarity === 5);
    const anyTruncated = group.some(
      (b) => (counts.get(b.id) ?? 0) > previewLimit,
    );
    const featuredFiveStarCount =
      group.length === 1
        ? (counts.get(first.id) ?? 0)
        : anyTruncated
          ? Math.max(
              fiveStarRoster.length,
              ...group.map((b) => counts.get(b.id) ?? 0),
            )
          : fiveStarRoster.length;
    const collapsed =
      isPaidBannerFormat(first.format) || featuredFiveStarCount > 12;
    const featuredServants = collapsed
      ? []
      : roster.slice(0, previewLimit).map(withServantThumbnail);
    return {
      ...dates(first),
      kind: "BANNER" as const,
      key: "banner:" + first.id,
      format: first.format,
      name:
        group.length > 1 && campaignName
          ? projectedScheduleTitle(campaignName, first)
          : publicBannerLabel({ ...first, campaignName }, roster),
      featuredFiveStarCount,
      featuredServants,
      featuredFiveStars: featuredServants.filter(
        (servant) => servant.rarity === 5,
      ),
    };
  });
  return [
    ...events
      .filter((event) => !eventIsHidden(event))
      .map(effectiveEvent)
      .filter((event) => overlapsRange(event, from, to))
      .map((event) => {
        const rawArtworkUrl = event.family?.artworkReviewedAt
          ? event.family.artworkUrl?.trim()
          : null;
        const artworkUrl =
          rawArtworkUrl && isMirroredEventBannerUrl(rawArtworkUrl)
            ? rawArtworkUrl
            : null;
        const wikiUrl = resolveEffectiveEventWikiUrl({
          wikiUrl: event.wikiUrl,
          wikiUrlLocked: event.wikiUrlLocked,
          sourceUrl: event.sourceUrl,
        });
        return {
          ...dates(event),
          kind: "EVENT" as const,
          key: "event:" + event.id,
          name: projectedScheduleTitle(event.name, event),
          hasLottery: event.hasLottery,
          ...(artworkUrl ? { artworkUrl } : {}),
          ...(wikiUrl ? { wikiUrl } : {}),
        };
      }),
    ...pickups,
  ].sort(
    (a, b) =>
      a.startsAt.getTime() - b.startsAt.getTime() || a.key.localeCompare(b.key),
  );
}

const cachedYearlySchedule = unstable_cache(
  async (year: number, _revision: number) =>
    superjson.stringify(await queryYearlyScheduleEntries(year)),
  ["yearly-schedule-v6"],
  publicTimelineCacheOptions,
);

export async function getCachedYearlySchedule(year: number) {
  return superjson.parse<
    Awaited<ReturnType<typeof queryYearlyScheduleEntries>>
  >(await cachedYearlySchedule(year, await getCuratorRevision()));
}
