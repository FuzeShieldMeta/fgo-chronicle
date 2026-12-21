import {
  getCuratorRevision,
  incomeSourceEventTypes,
  intervalWhere,
  publicTimelineCacheOptions,
} from "~/server/services/public-schedule";
export { getCuratorRevision, publicTimelineCacheOptions };
import storyChapters from "~/data/story-chapters.json";
import { classifyEventCategory } from "~/shared/event-classification";
import { plannerChangesLimits } from "~/shared/planner-changes";
import { TRPCError } from "@trpc/server";
import { unstable_cache } from "next/cache";
import { gzipSync, gunzipSync } from "node:zlib";
import { projectedScheduleTitle } from "~/shared/schedule-display-title";
import { campaignDeadlinesForEvent } from "~/shared/campaign-deadlines";
import {
  numberedBannerOccurrences,
  numberedBannerSeries,
  preferEnglishCampaignName,
  publicBannerLabel,
  verifiedBannerCampaign,
  weeklyJpCampaignLabel,
} from "~/server/services/banner-campaign";
import { isPaidBannerFormat, type BannerFormat } from "~/shared/banner-format";
import { withServantThumbnail } from "~/server/services/servant-thumbnails";
import type { FeaturedServant } from "~/shared/featured-servants";
import superjson from "superjson";
import { z } from "zod";

import type { Prisma } from "../../../../generated/prisma";
import {
  timelineWindowAt,
  timelineWindows,
} from "~/app/timeline/_lib/progressive-timeline";
import {
  searchTimelineEntries,
  timelineSearchLimits,
  type TimelineSearchIndexedEntry,
  type TimelineSearchPickup,
} from "~/shared/timeline-search";
import { timelineSchedule } from "~/app/timeline/_lib/timeline-layout-config";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { db } from "~/server/db";
import {
  publicEventGlobalBaselineSelect,
  publicRewardGlobalBaselineSelect,
  publicDateEvidenceSelect,
  publicEventDateOverlaySelect,
  publicBannerDateOverlaySelect,
  publicRewardDateOverlaySelect,
} from "~/server/services/global-baseline-select";
import {
  publicReward,
  publicRewardReviewSelect,
} from "~/server/services/public-reward-review";
import {
  effectiveEvent,
  effectiveBanner,
  effectiveFamily,
  eventIsHidden,
  overlapsRange,
} from "~/server/services/effective-schedule";

const MAX_TIMELINE_RANGE_MS = 3 * 366 * 24 * 60 * 60 * 1000;
const timelineCategories = [
  "EVENT",
  "SUMMONING_CAMPAIGN",
  "INCOME_SOURCE",
] as const;
const scheduleStatuses = ["PROJECTED", "CURATED", "OFFICIAL"] as const;
const timelineRangeSchema = z
  .object({
    from: z.date(),
    to: z.date(),
    categories: z.array(z.enum(timelineCategories)).min(1).max(3).optional(),
    statuses: z.array(z.enum(scheduleStatuses)).min(1).max(3).optional(),
    sourceRegions: z
      .array(z.string().trim().min(1).max(50))
      .min(1)
      .max(10)
      .optional(),
    servantId: z.number().int().positive().optional(),
  })
  .superRefine(({ from, to }, ctx) => {
    if (to < from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The end date must be on or after the start date.",
        path: ["to"],
      });
    }

    if (to.getTime() - from.getTime() > MAX_TIMELINE_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The date range cannot exceed three years.",
        path: ["to"],
      });
    }
  });

const timelineDetailSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("EVENT"), id: z.string().trim().min(1).max(100) }),
  z.object({
    kind: z.literal("BANNER"),
    id: z.string().trim().min(1).max(100),
  }),
]);

const scheduleStartDaySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .superRefine((scheduleStartDay, ctx) => {
    const start = Date.parse(`${scheduleStartDay}T00:00:00.000Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const distanceFromToday = Math.abs(start - today.getTime());

    if (
      !Number.isFinite(start) ||
      new Date(start).toISOString().slice(0, 10) !== scheduleStartDay ||
      distanceFromToday > 2 * 24 * 60 * 60 * 1_000
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The schedule start date is outside the current timeline.",
      });
    }
  });

const timelineWindowSchema = z
  .object({
    scheduleStartDay: scheduleStartDaySchema,
    index: z.number().int().nonnegative(),
  })
  .superRefine(({ scheduleStartDay, index }, ctx) => {
    try {
      timelineWindowAt(scheduleStartDay, index);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The requested window is outside the two-year schedule.",
        path: ["index"],
      });
    }
  });

export function parseTimelineWindowInput(input: unknown) {
  return timelineWindowSchema.safeParse(input);
}

const familySelect = {
  curation: { select: { active: true, name: true } },
  id: true,
  name: true,
  artworkUrl: true,
  artworkSourceUrl: true,
  artworkAlt: true,
  artworkReviewedAt: true,
} as const;

const eventSelect = {
  dateOverlay: publicEventDateOverlaySelect,
  curation: true,
  globalBaseline: publicEventGlobalBaselineSelect,
  dateEvidence: publicDateEvidenceSelect,
  id: true,
  sourceKey: true,
  name: true,
  type: true,
  startsAt: true,
  startsAtPrecision: true,
  endsAt: true,
  endsAtPrecision: true,
  status: true,
  sourceUrl: true,
  sourceRegion: true,
  sourceStartsAt: true,
  sourceEndsAt: true,
  projectionMethod: true,
  lastSyncedAt: true,
  hasLottery: true,
  hasRaid: true,
  updatedAt: true,
  family: { select: familySelect },
  rewardSources: {
    where: { type: "QUEST_CLEAR" as const },
    select: {
      type: true,
      sourceKey: true,
      evidenceUrl: true,
      rewards: {
        select: {
          storyWarId: true,
        },
      },
    },
  },
} as const;

const servantSummarySelect = {
  id: true,
  name: true,
  rarity: true,
  className: true,
  faceId: true,
  thumbnailPath: true,
  atlasNaAvailable: true,
} as const;

const bannerSelect = {
  featured: {
    select: {
      servant: {
        select: servantSummarySelect,
      },
    },
    orderBy: { servantId: "asc" },
  },
  sourcePublication: {
    select: { sourceKey: true, ownedFields: true, articleContentHash: true },
  },
  sourceIdentities: {
    select: {
      sourceKey: true,
      sourceUrl: true,
      articleContentHash: true,
      campaignKey: true,
      aggregate: true,
      campaign: { select: { name: true } },
    },
  },
  _count: { select: { summonLineups: true } },
  summonLineups: {
    select: {
      id: true,
      sourceKey: true,
      name: true,
      groupTag: true,
      slotIndex: true,
      sortOrder: true,
      startsAt: true,
      endsAt: true,
      featured: {
        select: {
          servantId: true,
        },
        orderBy: { servantId: "asc" },
      },
    },
    orderBy: [
      { sortOrder: "asc" },
      { startsAt: "asc" },
    ] as Prisma.SummonLineupOrderByWithRelationInput[],
  },
  dateOverlay: publicBannerDateOverlaySelect,
  id: true,
  name: true,
  startsAt: true,
  startsAtPrecision: true,
  endsAt: true,
  endsAtPrecision: true,
  status: true,
  sourceUrl: true,
  sourceRegion: true,
  format: true,
  paidSqCost: true,
  paidMaxSummons: true,
  siblingGroupKey: true,
  updatedAt: true,
  family: { select: familySelect },
} as const;

const relatedEventSelect = {
  dateOverlay: publicEventDateOverlaySelect,
  curation: true,
  globalBaseline: publicEventGlobalBaselineSelect,
  dateEvidence: publicDateEvidenceSelect,
  id: true,
  name: true,
  type: true,
  startsAt: true,
  startsAtPrecision: true,
  endsAt: true,
  endsAtPrecision: true,
  status: true,
  sourceUrl: true,
  sourceRegion: true,
  sourceStartsAt: true,
  sourceEndsAt: true,
  projectionMethod: true,
  lastSyncedAt: true,
  hasLottery: true,
  hasRaid: true,
  updatedAt: true,
} as const;

const relatedBannerSelect = {
  hidden: true,
  dateOverlay: publicBannerDateOverlaySelect,
  id: true,
  name: true,
  startsAt: true,
  startsAtPrecision: true,
  endsAt: true,
  endsAtPrecision: true,
  status: true,
  sourceUrl: true,
  sourceRegion: true,
  updatedAt: true,
} as const;

const familyDetailSelect = {
  ...familySelect,
  events: {
    select: relatedEventSelect,
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  },
  banners: {
    where: { hidden: false },
    select: {
      ...relatedBannerSelect,
      featured: {
        select: { servant: { select: { name: true, rarity: true } } },
        orderBy: { servantId: "asc" },
      },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.EventFamilySelect;

const rewardSourceSelect = {
  id: true,
  sourceKey: true,
  name: true,
  type: true,
  status: true,
  evidenceUrl: true,
  lastVerifiedAt: true,
  updatedAt: true,
  rewards: {
    select: {
      curation: true,
      dateOverlay: publicRewardDateOverlaySelect,
      globalBaseline: publicRewardGlobalBaselineSelect,
      reviews: publicRewardReviewSelect,
      rewardSourceId: true,
      id: true,
      itemType: true,
      amount: true,
      expectedAt: true,
      dateBasis: true,
      nature: true,
      eligibility: true,
      storyWarId: true,
      storyReleaseAt: true,
      defaultIncluded: true,
      reviewedAt: true,
    },
    orderBy: [{ expectedAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.RewardSourceSelect;

const incomeContributionSelect = {
  dateOverlay: publicRewardDateOverlaySelect,
  curation: true,
  globalBaseline: publicRewardGlobalBaselineSelect,
  reviews: publicRewardReviewSelect,
  rewardSourceId: true,
  id: true,
  itemType: true,
  amount: true,
  expectedAt: true,
  dateBasis: true,
  nature: true,
  eligibility: true,
  storyWarId: true,
  storyReleaseAt: true,
  defaultIncluded: true,
  reviewedAt: true,
  rewardSource: {
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      evidenceUrl: true,
      event: {
        select: relatedEventSelect,
      },
    },
  },
} satisfies Prisma.RewardDefinitionSelect;

const summonLineupSelect = {
  id: true,
  sourceKey: true,
  name: true,
  startsAt: true,
  endsAt: true,
  evidenceUrl: true,
  sourceRegion: true,
  lastVerifiedAt: true,
  featured: {
    select: {
      soloRateUp: true,
      servant: {
        select: { id: true, name: true, className: true, rarity: true },
      },
    },
    orderBy: [{ servantId: "asc" }],
  },
} satisfies Prisma.SummonLineupSelect;

function eventCategory(eventType: string) {
  return incomeSourceEventTypes.some((type) => type === eventType)
    ? ("INCOME_SOURCE" as const)
    : ("EVENT" as const);
}

type TimelineListInput = z.infer<typeof timelineRangeSchema>;

type TimelineDatabase = Pick<
  typeof db,
  "banner" | "event" | "rewardDefinition" | "storyChapter"
> &
  Partial<Pick<typeof db, "servant">>;

type ServantSummaryRow = Prisma.ServantGetPayload<{
  select: typeof servantSummarySelect;
}>;
type HydratedServant = ReturnType<
  typeof withServantThumbnail<ServantSummaryRow>
>;

async function hydrateBannerServants<
  T extends {
    featured?: readonly { servant: ServantSummaryRow }[];
    summonLineups?: readonly {
      featured: readonly { servantId: number }[];
    }[];
  },
>(
  database: Partial<Pick<typeof db, "servant">>,
  banners: Iterable<T>,
  includeLineups: (banner: T) => boolean = () => true,
) {
  const servantsById = new Map<number, HydratedServant>();
  const lineupIds = new Set<number>();
  for (const banner of banners) {
    for (const { servant } of banner.featured ?? []) {
      if (!servantsById.has(servant.id)) {
        servantsById.set(servant.id, withServantThumbnail(servant));
      }
    }
    if (!includeLineups(banner)) continue;
    for (const lineup of banner.summonLineups ?? []) {
      for (const { servantId } of lineup.featured) {
        lineupIds.add(servantId);
      }
    }
  }
  const missingIds = [...lineupIds].filter((id) => !servantsById.has(id));
  if (missingIds.length > 0 && database.servant) {
    const rows = await database.servant.findMany({
      where: { id: { in: missingIds } },
      select: servantSummarySelect,
    });
    for (const row of rows) {
      servantsById.set(row.id, withServantThumbnail(row));
    }
  }
  return servantsById;
}

function resolveServantsByIds(
  servantsById: ReadonlyMap<number, HydratedServant>,
  featured: readonly { servantId: number }[],
) {
  return featured.flatMap(({ servantId }) => {
    const servant = servantsById.get(servantId);
    return servant ? [servant] : [];
  });
}

type CachedTimelineListInput = Omit<TimelineListInput, "from" | "to"> & {
  from: string;
  to: string;
};

function canonicaliseFilter<T extends string>(
  values: readonly T[] | undefined,
): T[] | undefined {
  if (!values) return undefined;
  return [...new Set(values)].sort();
}

function cacheInput(input: TimelineListInput): CachedTimelineListInput {
  return {
    ...input,
    from: input.from.toISOString(),
    to: input.to.toISOString(),
    ...(input.categories
      ? { categories: canonicaliseFilter(input.categories) }
      : {}),
    ...(input.statuses ? { statuses: canonicaliseFilter(input.statuses) } : {}),
    ...(input.sourceRegions
      ? { sourceRegions: canonicaliseFilter(input.sourceRegions) }
      : {}),
  };
}

function restoreCacheInput(input: CachedTimelineListInput): TimelineListInput {
  return {
    ...input,
    from: new Date(input.from),
    to: new Date(input.to),
  };
}

function regionWhere(regions: string[]) {
  return {
    OR: [
      { sourceRegion: { in: regions } },
      ...(regions.includes("NA")
        ? [
            {
              dateOverlay: {
                is: {
                  OR: [
                    { startStatus: "OFFICIAL" as const },
                    { endStatus: "OFFICIAL" as const },
                  ],
                },
              },
            },
          ]
        : []),
    ],
  };
}

function eventRegionWhere(regions: string[]): Prisma.EventWhereInput {
  const candidates = regionWhere(regions);
  return regions.includes("NA")
    ? {
        OR: [
          ...candidates.OR,
          { globalBaseline: { isNot: null } },
          { dateEvidence: { some: { sourceRegion: "NA" } } },
        ],
      }
    : candidates;
}

function commonWhere(input: TimelineListInput) {
  return {
    hidden: false,
    OR: [
      intervalWhere(input.from, input.to),
      { dateOverlay: { is: intervalWhere(input.from, input.to) } },
    ],
    ...(input.sourceRegions ? { AND: regionWhere(input.sourceRegions) } : {}),
  };
}

function selectedCategory(
  categories: TimelineListInput["categories"],
  category: (typeof timelineCategories)[number],
) {
  return categories === undefined || categories.includes(category);
}

function eventTypeWhere(categories: TimelineListInput["categories"]) {
  const includesEvents = selectedCategory(categories, "EVENT");
  const includesIncome = selectedCategory(categories, "INCOME_SOURCE");

  if (includesEvents === includesIncome) {
    return {};
  }

  return includesIncome
    ? { type: { in: [...incomeSourceEventTypes] } }
    : { type: { notIn: [...incomeSourceEventTypes] } };
}

function compareTimelineEntries(
  left: { startsAt: Date; kind: string; id: string },
  right: { startsAt: Date; kind: string; id: string },
) {
  return (
    left.startsAt.getTime() - right.startsAt.getTime() ||
    left.kind.localeCompare(right.kind) ||
    left.id.localeCompare(right.id)
  );
}

type RelatedScheduleEntry = {
  id: string;
  name: string;
  startsAt: Date;
  startsAtPrecision: "DATE_ONLY" | "EXACT";
  endsAt: Date | null;
  endsAtPrecision: "DATE_ONLY" | "EXACT" | null;
  status: "PROJECTED" | "CURATED" | "OFFICIAL";
  sourceUrl: string | null;
  sourceRegion: string;
  sourceStartsAt?: Date | null;
  sourceEndsAt?: Date | null;
  projectionMethod?: "TWO_CALENDAR_YEARS" | "JP_NA_SCHEDULE_BOUNDARIES" | null;
  lastSyncedAt?: Date | null;
  updatedAt: Date;
  curation?: Prisma.EventCurationGetPayload<Record<string, never>> | null;
  globalBaseline?: Parameters<typeof effectiveEvent>[0]["globalBaseline"];
  dateEvidence?: Parameters<typeof effectiveEvent>[0]["dateEvidence"];
  dateOverlay?: Parameters<typeof effectiveEvent>[0]["dateOverlay"];
};

function relatedEntries(family: {
  events: Array<RelatedScheduleEntry & { type: string }>;
  banners: (RelatedScheduleEntry & {
    featured?: { servant: { name: string; rarity: number | null } }[];
  })[];
}) {
  return [
    ...family.events
      .filter((event) => !eventIsHidden(event))
      .map((event) => ({
        ...effectiveEvent(event),
        key: `event:${event.id}`,
        kind: "EVENT" as const,
        category: eventCategory(event.type),
        confidence: null,
        sourceLastCheckedAt: event.lastSyncedAt ?? null,
      })),
    ...family.banners.map(({ featured, ...banner }) => {
      const effective = effectiveBanner(banner);
      return {
        ...effective,
        name: publicBannerLabel(
          effective,
          (featured ?? []).map(({ servant }) => servant),
        ),
        key: `banner:${banner.id}`,
        kind: "BANNER" as const,
        category: "SUMMONING_CAMPAIGN" as const,
        confidence: null,
        sourceLastCheckedAt: null,
      };
    }),
  ].sort(compareTimelineEntries);
}

async function queryStories(database: Partial<TimelineDatabase>) {
  const chapters = database.storyChapter
    ? await database.storyChapter.findMany({
        orderBy: [{ sortOrder: "asc" }, { warId: "asc" }],
      })
    : [];
  return chapters.length ? chapters : storyChapters;
}

function bannerLineupOffset(banner: {
  startsAt: Date;
  dateOverlay?: { startsAt: Date } | null;
}) {
  return (
    (banner.dateOverlay?.startsAt ?? banner.startsAt).getTime() -
    banner.startsAt.getTime()
  );
}

function shiftLineupRange(
  lineup: { startsAt: Date; endsAt: Date | null },
  offsetMs: number,
) {
  return {
    startsAt: new Date(lineup.startsAt.getTime() + offsetMs),
    endsAt: lineup.endsAt ? new Date(lineup.endsAt.getTime() + offsetMs) : null,
  };
}

const CURATED_EVENT_REWARD_PADDING_MS = 60 * 24 * 60 * 60 * 1000;

async function queryTimelineListWithBanners(
  database: TimelineDatabase,
  input: TimelineListInput,
  options: { hydrateAllLineups?: boolean } = {},
) {
  const includeEvents =
    input.servantId === undefined &&
    (selectedCategory(input.categories, "EVENT") ||
      selectedCategory(input.categories, "INCOME_SOURCE"));
  const includeBanners = selectedCategory(
    input.categories,
    "SUMMONING_CAMPAIGN",
  );
  const [events, banners, stories] = await Promise.all([
    includeEvents
      ? database.event.findMany({
          relationLoadStrategy: "join",
          where: {
            OR: [
              intervalWhere(input.from, input.to),
              { globalBaseline: { is: intervalWhere(input.from, input.to) } },
              { dateOverlay: { is: intervalWhere(input.from, input.to) } },
              {
                curation: {
                  is: {
                    active: true,
                    ...intervalWhere(input.from, input.to),
                  },
                },
              },
              {
                curation: {
                  is: { active: true, startsAt: { lte: input.to } },
                },
                OR: [
                  { endsAt: { gte: input.from } },
                  { globalBaseline: { is: { endsAt: { gte: input.from } } } },
                  { dateOverlay: { is: { endsAt: { gte: input.from } } } },
                ],
              },
              {
                curation: {
                  is: { active: true, endsAt: { gte: input.from } },
                },
                OR: [
                  { startsAt: { lte: input.to } },
                  { globalBaseline: { is: { startsAt: { lte: input.to } } } },
                  { dateOverlay: { is: { startsAt: { lte: input.to } } } },
                ],
              },
            ],
            ...(input.sourceRegions
              ? { AND: eventRegionWhere(input.sourceRegions) }
              : {}),
            ...eventTypeWhere(input.categories),
          },
          select: eventSelect,
          orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        })
      : Promise.resolve([]),
    includeBanners
      ? database.banner.findMany({
          relationLoadStrategy: "join",
          where: {
            ...commonWhere(input),
            ...(input.servantId
              ? { featured: { some: { servantId: input.servantId } } }
              : {}),
          },
          select: bannerSelect,
          orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        })
      : Promise.resolve([]),
    includeEvents ? queryStories(database) : Promise.resolve([]),
  ]);
  const knownStoryWarIds = new Set(stories.map((chapter) => chapter.warId));

  const groupCampaigns = !input.servantId && !input.statuses;
  function campaignFor(banner: (typeof banners)[number]) {
    const key = verifiedBannerCampaign(banner);
    return key
      ? {
          key,
          name: banner.sourceIdentities.find(
            (identity) => identity.campaignKey === key,
          )?.campaign?.name,
          sourceUrl: banner.sourceUrl ?? undefined,
        }
      : null;
  }
  const completeBanners = new Map(banners.map((banner) => [banner.id, banner]));
  const campaignMembership = new Map<
    string,
    NonNullable<ReturnType<typeof campaignFor>>
  >();
  const campaignSources = new Map<
    string,
    { familyId: string; sourceUrl?: string }
  >();
  const numberedFamilies = new Set<string>();
  for (const banner of banners) {
    if (!overlapsRange(effectiveBanner(banner), input.from, input.to)) continue;
    if (numberedBannerSeries(banner)) numberedFamilies.add(banner.family!.id);
    const campaign = campaignFor(banner);
    if (campaign) {
      const offsetMs = bannerLineupOffset(banner);
      if (
        banner._count?.summonLineups &&
        !banner.summonLineups.some((lineup) =>
          overlapsRange(
            shiftLineupRange(lineup, offsetMs),
            input.from,
            input.to,
          ),
        )
      )
        continue;
      campaignMembership.set(banner.id, campaign);
      if (banner.family)
        campaignSources.set(campaign.key, {
          familyId: banner.family.id,
          sourceUrl: campaign.sourceUrl,
        });
    }
  }
  const campaignKeys = new Set(
    [...campaignMembership.values()].map((campaign) => campaign.key),
  );
  if ((campaignKeys.size || numberedFamilies.size) && groupCampaigns) {
    const members = await database.banner.findMany({
      relationLoadStrategy: "join",
      where: {
        hidden: false,
        ...(input.sourceRegions
          ? { AND: regionWhere(input.sourceRegions) }
          : {}),
        OR: [
          {
            sourceIdentities: {
              some: { campaignKey: { in: [...campaignKeys] } },
            },
          },
          ...[...campaignSources.values()].filter((source) => source.sourceUrl),
          ...(numberedFamilies.size
            ? [{ familyId: { in: [...numberedFamilies] } }]
            : []),
        ],
      },
      select: bannerSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: timelineSchedule.maximumCampaignPickups + 1,
    });
    if (members.length > timelineSchedule.maximumCampaignPickups) {
      campaignKeys.clear();
    } else {
      const available = new Map(
        [...banners, ...members].map((banner) => [banner.id, banner]),
      );
      const verified = new Map(
        [...available.values()].flatMap((banner) => {
          const campaign = campaignFor(banner);
          return campaign ? [[banner.id, campaign] as const] : [];
        }),
      );
      const inferred = numberedBannerOccurrences(
        [...available.values()].map(effectiveBanner),
        new Map([...verified].map(([id, { key }]) => [id, key])),
      );
      const numberedNames = new Map<string, Set<string>>();
      const aggregateNames = new Map<string, Set<string>>();
      const campaignNames = new Map<string, string>();
      function addEnglishName(
        namesByKey: Map<string, Set<string>>,
        key: string,
        name: string,
      ) {
        if (!preferEnglishCampaignName(undefined, name)) return;
        const names = namesByKey.get(key) ?? new Set<string>();
        names.add(name);
        namesByKey.set(key, names);
      }
      for (const [id, { key, name }] of inferred) {
        addEnglishName(numberedNames, key, name);
        if (
          overlapsRange(
            effectiveBanner(available.get(id)!),
            input.from,
            input.to,
          )
        )
          campaignKeys.add(key);
      }
      for (const banner of available.values()) {
        const proven = verified.get(banner.id);
        if (proven?.name) campaignNames.set(proven.key, proven.name);
        if (
          proven &&
          banner.sourceIdentities.some(
            ({ aggregate, campaignKey }) =>
              aggregate && campaignKey === proven.key,
          )
        )
          addEnglishName(aggregateNames, proven.key, banner.name);
      }
      for (const [id, banner] of available) {
        const proven = verified.get(id);
        const campaign = proven ?? inferred.get(id);
        if (!campaign || !campaignKeys.has(campaign.key)) continue;
        const english =
          aggregateNames.get(campaign.key) ?? numberedNames.get(campaign.key);
        completeBanners.set(id, banner);
        campaignMembership.set(id, {
          key: campaign.key,
          name: weeklyJpCampaignLabel(
            preferEnglishCampaignName(
              campaignNames.get(campaign.key) ?? campaign.name,
              english?.size === 1 ? [...english][0] : undefined,
            ),
          ),
          sourceUrl: proven?.sourceUrl,
        });
      }
    }
  }

  const knownServantsById = await hydrateBannerServants(
    database,
    completeBanners.values(),
    options.hydrateAllLineups
      ? () => true
      : (banner) => isPaidBannerFormat(banner.format),
  );

  const entries = [
    ...events
      .filter((event) => !eventIsHidden(event))
      .map(effectiveEvent)
      .filter(
        (event) =>
          overlapsRange(event, input.from, input.to) &&
          (!input.sourceRegions ||
            input.sourceRegions.includes(event.sourceRegion)) &&
          (!input.statuses || input.statuses.includes(event.status)),
      )
      .map(({ rewardSources, sourceKey, ...event }) => {
        const displayName = projectedScheduleTitle(event.name, event);
        const classification = classifyEventCategory({
          sourceKey,
          sourceUrl: event.sourceUrl,
          name: displayName,
          hasLottery: event.hasLottery,
          hasRaid: event.hasRaid,
          rewardSources,
          knownStoryWarIds,
        });
        return {
          ...event,
          name: displayName,
          ...(classification.category !== "EVENT"
            ? { eventCategory: classification.category }
            : {}),
          ...(classification.storyWarId !== null
            ? { storyWarId: classification.storyWarId }
            : {}),
          family: event.family ? effectiveFamily(event.family) : null,
          key: `event:${event.id}`,
          kind: "EVENT" as const,
          category: eventCategory(event.type),
          confidence: null,
          sourceLastCheckedAt: event.lastSyncedAt,
        };
      }),
    ...[...completeBanners.values()]
      .map((banner) => {
        const campaign = campaignMembership.get(banner.id);
        const visible =
          groupCampaigns && campaign && campaignKeys.has(campaign.key)
            ? campaign
            : null;
        return {
          ...effectiveBanner(banner),
          lineupOffset: bannerLineupOffset(banner),
          campaignName: visible?.name ?? null,
          campaignKey: visible?.key ?? null,
          usesPublisherLineups: Boolean(
            banner._count?.summonLineups && verifiedBannerCampaign(banner),
          ),
          ...({
            campaignAggregate: banner.sourceIdentities?.some(
              (identity) =>
                identity.aggregate && identity.campaignKey === campaign?.key,
            ),
          } as { campaignAggregate?: boolean }),
        };
      })
      .filter(
        (banner) =>
          (overlapsRange(banner, input.from, input.to) ||
            (banner.campaignKey !== null &&
              campaignKeys.has(banner.campaignKey))) &&
          (!banner.campaignAggregate || groupCampaigns) &&
          (!input.sourceRegions ||
            input.sourceRegions.includes(banner.sourceRegion)) &&
          (!input.statuses || input.statuses.includes(banner.status)),
      )
      .flatMap(
        ({
          featured,
          sourcePublication: _publication,
          sourceIdentities: _identities,
          _count: _counts,
          summonLineups,
          lineupOffset,
          usesPublisherLineups,
          campaignKey,
          format,
          paidSqCost,
          paidMaxSummons,
          siblingGroupKey,
          ...banner
        }) => {
          const featuredServants = (featured ?? []).map(({ servant }) =>
            withServantThumbnail(servant),
          );
          const name = publicBannerLabel(banner, featuredServants);
          const planLineups = summonLineups?.map((lineup) => ({
            sourceKey: lineup.sourceKey,
            startsAt: new Date(lineup.startsAt.getTime() + lineupOffset),
            endsAt: lineup.endsAt
              ? new Date(lineup.endsAt.getTime() + lineupOffset)
              : null,
            servantIds: lineup.featured.map(({ servantId }) => servantId),
          }));
          const paidPools = isPaidBannerFormat(format)
            ? (summonLineups ?? []).map((lineup) => ({
                id: lineup.id,
                sourceKey: lineup.sourceKey,
                label: lineup.name,
                groupTag: lineup.groupTag ?? null,
                slotIndex: lineup.slotIndex ?? null,
                sortOrder: lineup.sortOrder ?? 0,
                servants: resolveServantsByIds(
                  knownServantsById,
                  lineup.featured,
                ),
              }))
            : undefined;
          const base = {
            ...banner,
            name,
            ...(format !== "STANDARD"
              ? { format: format as BannerFormat }
              : {}),
            ...(paidSqCost != null ? { paidSqCost } : {}),
            ...(paidMaxSummons != null && paidMaxSummons > 1
              ? { paidMaxSummons }
              : {}),
            ...(siblingGroupKey ? { siblingGroupKey } : {}),
            ...(paidPools ? { paidPools } : {}),
            campaignName: banner.campaignName
              ? projectedScheduleTitle(banner.campaignName, banner)
              : null,
            ...(name === banner.name
              ? {}
              : { originalBannerName: banner.name }),
            campaignKey,
            ...({
              featuredServants,
            } as {
              featuredServants?: FeaturedServant[];
            }),
            family: banner.family ? effectiveFamily(banner.family) : null,
            key: `banner:${banner.id}`,
            kind: "BANNER" as const,
            category: "SUMMONING_CAMPAIGN" as const,
            confidence: null,
            ...(planLineups?.length ? { planLineups } : {}),
          };
          if (!usesPublisherLineups) return [base];
          return summonLineups.flatMap((lineup, index) => {
            const shifted = shiftLineupRange(lineup, lineupOffset);
            if (
              !shifted.endsAt ||
              (!campaignKey && !overlapsRange(shifted, input.from, input.to))
            )
              return [];
            return [
              {
                ...base,
                planLineups: [planLineups[index]!],
                lineupId: lineup.id,
                key: `banner:${banner.id}:${lineup.id}`,
                campaignKey: campaignKey
                  ? `${campaignKey}:${shifted.startsAt.toISOString()}:${shifted.endsAt.toISOString()}`
                  : null,
                startsAt: shifted.startsAt,
                endsAt: shifted.endsAt,
              },
            ];
          });
        },
      ),
  ].sort(compareTimelineEntries);
  return { entries, completeBanners, knownServantsById };
}

async function queryTimelineList(
  database: TimelineDatabase,
  input: TimelineListInput,
) {
  const { entries } = await queryTimelineListWithBanners(database, input);
  return entries;
}

async function queryIncome(
  database: TimelineDatabase,
  input: TimelineListInput,
) {
  const curatedEventFrom = new Date(
    input.from.getTime() - CURATED_EVENT_REWARD_PADDING_MS,
  );
  const curatedEventTo = new Date(
    input.to.getTime() + CURATED_EVENT_REWARD_PADDING_MS,
  );
  const contributions = await database.rewardDefinition.findMany({
    relationLoadStrategy: "join",
    where: {
      OR: [
        { expectedAt: { gte: input.from, lte: input.to } },
        {
          dateOverlay: {
            is: { expectedAt: { gte: input.from, lte: input.to } },
          },
        },
        {
          globalBaseline: {
            is: { expectedAt: { gte: input.from, lte: input.to } },
          },
        },
        {
          curation: {
            is: {
              active: true,
              expectedAt: { gte: input.from, lte: input.to },
            },
          },
        },
        {
          rewardSource: {
            event: {
              curation: {
                is: {
                  active: true,
                  shiftRewardDates: true,
                  ...intervalWhere(curatedEventFrom, curatedEventTo),
                },
              },
            },
          },
        },
      ],
    },
    select: incomeContributionSelect,
    orderBy: [{ expectedAt: "asc" }, { id: "asc" }],
  });

  return contributions
    .flatMap((contribution) => {
      const event = contribution.rewardSource.event;
      if (event && eventIsHidden(event)) return [];
      const effective = publicReward(
        contribution,
        contribution.rewardSource,
        event,
      );
      if (
        effective.amount <= 0 ||
        !effective.expectedAt ||
        effective.expectedAt < input.from ||
        effective.expectedAt > input.to
      )
        return [];
      return [
        {
          ...effective,
          expectedAt: effective.expectedAt,
          rewardSource: {
            ...effective.rewardSource,
            status: contribution.curation?.active
              ? ("CURATED" as const)
              : contribution.rewardSource.status,
            event: event
              ? {
                  id: event.id,
                  name: effectiveEvent(event).name,
                }
              : null,
          },
        },
      ];
    })
    .sort(
      (a, b) =>
        a.expectedAt.getTime() - b.expectedAt.getTime() ||
        a.id.localeCompare(b.id),
    );
}

type TimelineWindowInput = z.infer<typeof timelineWindowSchema>;

function timelineWindowRange(input: TimelineWindowInput) {
  const definition = timelineWindowAt(input.scheduleStartDay, input.index);
  const from = new Date(`${definition.fromDay}T00:00:00.000Z`);
  from.setUTCDate(
    from.getUTCDate() - timelineSchedule.queryBoundaryPaddingDays,
  );
  const to = new Date(`${definition.throughDay}T23:59:59.999Z`);
  to.setUTCDate(to.getUTCDate() + timelineSchedule.queryBoundaryPaddingDays);
  return { definition, range: { from, to } };
}

export async function queryTimelineWindow(
  database: TimelineDatabase,
  input: TimelineWindowInput,
) {
  const { definition, range } = timelineWindowRange(input);
  const [entries, incomeContributions] = await Promise.all([
    queryTimelineList(database, range),
    queryIncome(database, range),
  ]);

  return { ...definition, entries, incomeContributions };
}

export function encodeCachePayload(value: unknown): string {
  return gzipSync(superjson.stringify(value), { level: 4 }).toString("base64");
}

export function decodeCachePayload<T>(encoded: string): T {
  return superjson.parse<T>(
    gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"),
  );
}

const cachedStoriesPayload = unstable_cache(
  async () => superjson.stringify(await queryStories(db)),
  ["timeline-stories-v1"],
  publicTimelineCacheOptions,
);

const cachedTimelineListPayload = unstable_cache(
  async (input: CachedTimelineListInput, _curatorRevision: number) =>
    encodeCachePayload(await queryTimelineList(db, restoreCacheInput(input))),
  ["timeline-list-v14-compressed"],
  publicTimelineCacheOptions,
);

const cachedIncomePayload = unstable_cache(
  async (input: CachedTimelineListInput, _curatorRevision: number) =>
    encodeCachePayload(await queryIncome(db, restoreCacheInput(input))),
  ["timeline-income-v6-compressed"],
  publicTimelineCacheOptions,
);

const cachedTimelineWindowPayload = unstable_cache(
  async (input: TimelineWindowInput, _curatorRevision: number) =>
    encodeCachePayload(await queryTimelineWindow(db, input)),
  ["timeline-window-v16-compressed"],
  publicTimelineCacheOptions,
);

export async function getCachedTimelineStories() {
  return superjson.parse<Awaited<ReturnType<typeof queryStories>>>(
    await cachedStoriesPayload(),
  );
}

export async function getCachedTimelineList(
  input: TimelineListInput,
  revision?: number,
) {
  return decodeCachePayload<Awaited<ReturnType<typeof queryTimelineList>>>(
    await cachedTimelineListPayload(
      cacheInput(input),
      revision ?? (await getCuratorRevision()),
    ),
  );
}

export async function getCachedTimelineIncome(
  input: TimelineListInput,
  revision?: number,
) {
  return decodeCachePayload<Awaited<ReturnType<typeof queryIncome>>>(
    await cachedIncomePayload(
      cacheInput(input),
      revision ?? (await getCuratorRevision()),
    ),
  );
}

export async function getCachedTimelineWindow(
  input: TimelineWindowInput,
  revision?: number,
) {
  return decodeCachePayload<Awaited<ReturnType<typeof queryTimelineWindow>>>(
    await cachedTimelineWindowPayload(
      input,
      revision ?? (await getCuratorRevision()),
    ),
  );
}

const cachedSearchIndex = unstable_cache(
  async (cachedInput: CachedTimelineListInput, _revision: number) => {
    const input = restoreCacheInput(cachedInput);
    const { entries, completeBanners, knownServantsById } =
      await queryTimelineListWithBanners(db, input, {
        hydrateAllLineups: true,
      });
    const bannerRosters = new Map(
      [...completeBanners.values()].map((banner) => {
        const rosterMap = new Map<number, HydratedServant>();
        for (const { servant } of banner.featured ?? []) {
          const resolved = knownServantsById.get(servant.id);
          if (resolved) rosterMap.set(servant.id, resolved);
        }
        const offsetMs = bannerLineupOffset(banner);
        const lineups = banner.summonLineups ?? [];
        for (const lineup of lineups) {
          for (const resolved of resolveServantsByIds(
            knownServantsById,
            lineup.featured,
          )) {
            rosterMap.set(resolved.id, resolved);
          }
        }
        return [
          banner.id,
          {
            servants: [...rosterMap.values()],
            pickups: lineups.length
              ? lineups
                  .map((lineup) => ({
                    ...lineup,
                    ...shiftLineupRange(lineup, offsetMs),
                  }))
                  .filter(
                    ({ startsAt, endsAt }) =>
                      startsAt <= input.to &&
                      (endsAt ?? startsAt) >= input.from,
                  )
                  .map(
                    ({
                      id,
                      startsAt,
                      endsAt,
                      featured,
                    }): TimelineSearchPickup => ({
                      id,
                      startsAt,
                      endsAt,
                      servants: resolveServantsByIds(
                        knownServantsById,
                        featured,
                      ),
                    }),
                  )
              : undefined,
          },
        ];
      }),
    );
    const campaignCounts = new Map<string, number>();
    for (const entry of entries) {
      if (
        entry.kind === "BANNER" &&
        entry.campaignKey &&
        !entry.campaignAggregate
      ) {
        campaignCounts.set(
          entry.campaignKey,
          (campaignCounts.get(entry.campaignKey) ?? 0) + 1,
        );
      }
    }
    const index: TimelineSearchIndexedEntry[] = entries.map((entry) => ({
      key: entry.key,
      ...(entry.kind === "BANNER" &&
      entry.campaignKey &&
      (campaignCounts.get(entry.campaignKey) ?? 0) >= 2
        ? { wishlistKey: entry.campaignKey }
        : {}),
      name: entry.name,
      ...(entry.kind === "BANNER"
        ? {
            ...(isPaidBannerFormat(entry.format)
              ? {
                  format: entry.format,
                  paidSqCost: entry.paidSqCost ?? null,
                  ...("paidMaxSummons" in entry &&
                  entry.paidMaxSummons &&
                  entry.paidMaxSummons > 1
                    ? { paidMaxSummons: entry.paidMaxSummons }
                    : {}),
                  paidPools:
                    "paidPools" in entry && entry.paidPools
                      ? entry.paidPools.map((pool) => ({
                          id: pool.id,
                          label: pool.label,
                          slotIndex: pool.slotIndex,
                          servantIds: pool.servants.map(
                            (servant) => servant.id,
                          ),
                        }))
                      : undefined,
                }
              : {}),
            alternativeNames: [
              entry.campaignName,
              entry.originalBannerName,
            ].filter((name): name is string => !!name),
          }
        : {}),
      kind: entry.kind,
      startsAt: entry.startsAt,
      endsAt: entry.endsAt,
      startsAtPrecision: entry.startsAtPrecision,
      endsAtPrecision: entry.endsAtPrecision,
      status: entry.status,
      servants: [],
      ...(entry.kind === "BANNER"
        ? {
            ...bannerRosters.get(entry.id),
            ...(isPaidBannerFormat(entry.format)
              ? { pickups: undefined }
              : "lineupId" in entry
                ? {
                    pickups: bannerRosters
                      .get(entry.id)
                      ?.pickups?.filter(({ id }) => id === entry.lineupId),
                  }
                : {}),
          }
        : undefined),
    }));
    return encodeCachePayload(index);
  },
  ["timeline-search-v12-compressed"],
  publicTimelineCacheOptions,
);

export const timelineRouter = createTRPCRouter({
  servants: publicProcedure
    .input(
      z
        .object({
          ids: z
            .array(
              z
                .number()
                .int()
                .positive()
                .max(plannerChangesLimits.maximumServantId),
            )
            .min(1)
            .max(plannerChangesLimits.servantLookupBatchSize),
        })
        .strict(),
    )
    .query(async ({ ctx, input }) => {
      try {
        const servants = await ctx.db.servant.findMany({
          where: { id: { in: [...new Set(input.ids)] } },
          select: {
            id: true,
            name: true,
            className: true,
            rarity: true,
            faceId: true,
            thumbnailPath: true,
            atlasNaAvailable: true,
          },
        });
        return servants.map(withServantThumbnail);
      } catch {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Servant details could not load.",
        });
      }
    }),
  rewardChoices: publicProcedure
    .input(
      z
        .object({
          ids: z
            .array(
              z.string().min(1).max(plannerChangesLimits.maximumRewardIdLength),
            )
            .min(1)
            .max(plannerChangesLimits.rewardLookupBatchSize),
        })
        .strict(),
    )
    .query(async ({ ctx, input }) => {
      const rewards = await ctx.db.rewardDefinition.findMany({
        relationLoadStrategy: "join",
        where: { id: { in: [...new Set(input.ids)] } },
        select: incomeContributionSelect,
      });
      return rewards.flatMap((reward) => {
        const event = reward.rewardSource.event;
        if (event && eventIsHidden(event)) return [];
        const effective = publicReward(reward, reward.rewardSource, event);
        const schedule = event ? effectiveEvent(event) : null;
        return [
          {
            id: effective.id,
            name: reward.rewardSource.name,
            amount: effective.amount,
            itemType: effective.itemType,
            expectedAt: effective.expectedAt,
            expectedAtPrecision: effective.expectedAtPrecision,
            event: schedule
              ? {
                  key: `event:${schedule.id}`,
                  name: schedule.name,
                  startsAt: schedule.startsAt,
                  startsAtPrecision: schedule.startsAtPrecision,
                }
              : null,
          },
        ];
      });
    }),
  search: publicProcedure
    .input(
      z
        .object({
          scheduleStartDay: scheduleStartDaySchema,
          query: z
            .string()
            .trim()
            .min(timelineSearchLimits.minimumQueryCharacters)
            .max(timelineSearchLimits.maximumQueryCharacters),
        })
        .strict(),
    )
    .query(async ({ input }) => {
      const end = timelineWindows(input.scheduleStartDay).at(-1)!.throughDay;
      const range = {
        from: new Date(`${input.scheduleStartDay}T00:00:00Z`),
        to: new Date(`${end}T23:59:59.999Z`),
      };
      const encoded = await cachedSearchIndex(
        cacheInput(range),
        await getCuratorRevision(),
      );
      const entries = decodeCachePayload<TimelineSearchIndexedEntry[]>(encoded);
      const { results, hasMore } = searchTimelineEntries(entries, input.query);
      return {
        hasMore,
        results: results.map(
          ({ alternativeNames: _alternativeNames, ...entry }) => entry,
        ),
      };
    }),
  stories: publicProcedure.query(async ({ ctx }) => {
    return ctx.db === db ? getCachedTimelineStories() : queryStories(ctx.db);
  }),
  list: publicProcedure
    .input(timelineRangeSchema)
    .query(async ({ ctx, input }) => {
      return ctx.db === db
        ? getCachedTimelineList(input)
        : queryTimelineList(ctx.db, input);
    }),
  income: publicProcedure
    .input(timelineRangeSchema)
    .query(async ({ ctx, input }) => {
      return ctx.db === db
        ? getCachedTimelineIncome(input)
        : queryIncome(ctx.db, input);
    }),
  details: publicProcedure
    .input(timelineDetailSchema)
    .query(async ({ ctx, input }) => {
      if (input.kind === "BANNER") {
        const banner = await ctx.db.banner.findUnique({
          where: { id: input.id },
          select: {
            ...relatedBannerSelect,
            family: { select: familyDetailSelect },
            featured: {
              select: {
                soloRateUp: true,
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
              orderBy: [{ servantId: "asc" }],
            },
            summonLineups: {
              select: summonLineupSelect,
              orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            },
          },
        });

        if (!banner || banner.hidden) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Timeline entry not found.",
          });
        }

        const { family, ...schedule } = effectiveBanner(banner);
        const offset = schedule.startsAt.getTime() - banner.startsAt.getTime();

        return {
          ...schedule,
          name: publicBannerLabel(
            schedule,
            schedule.featured.map(({ servant }) => servant),
          ),
          featured: schedule.featured.map((item) => ({
            ...item,
            servant: withServantThumbnail(item.servant),
          })),
          summonLineups: schedule.summonLineups.map((lineup) => ({
            ...lineup,
            startsAt: new Date(lineup.startsAt.getTime() + offset),
            endsAt: lineup.endsAt
              ? new Date(lineup.endsAt.getTime() + offset)
              : null,
          })),
          key: `banner:${banner.id}`,
          kind: "BANNER" as const,
          category: "SUMMONING_CAMPAIGN" as const,
          confidence: null,
          sourceLastCheckedAt: null,
          family: family
            ? {
                id: family.id,
                name: effectiveFamily(family).name,
                artworkUrl: family.artworkUrl,
                artworkSourceUrl: family.artworkSourceUrl,
                artworkAlt: family.artworkAlt,
                artworkReviewedAt: family.artworkReviewedAt,
              }
            : null,
          relatedEntries: family ? relatedEntries(family) : [],
        };
      }

      const [event, stories] = await Promise.all([
        ctx.db.event.findUnique({
          where: { id: input.id },
          select: {
            ...relatedEventSelect,
            sourceKey: true,
            family: { select: familyDetailSelect },
            rewardSources: {
              select: rewardSourceSelect,
              orderBy: [{ name: "asc" }, { id: "asc" }],
            },
          },
        }),
        queryStories(ctx.db),
      ]);

      if (!event || eventIsHidden(event)) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Timeline entry not found.",
        });
      }

      const { family, rewardSources, sourceKey, ...schedule } =
        effectiveEvent(event);
      const displayName = projectedScheduleTitle(schedule.name, schedule);
      const knownStoryWarIds = new Set(stories.map((chapter) => chapter.warId));
      const classification = classifyEventCategory({
        sourceKey,
        sourceUrl: schedule.sourceUrl,
        name: displayName,
        hasLottery: schedule.hasLottery,
        hasRaid: schedule.hasRaid,
        rewardSources,
        knownStoryWarIds,
      });

      const publicRewardSources = rewardSources.flatMap((source) => {
        const rewards = source.rewards
          .map((reward) => publicReward(reward, source, event))
          .filter((reward) => reward.amount > 0);
        if (rewards.length === 0) return [];
        return [
          {
            ...source,
            status: source.rewards.some((reward) => reward.curation?.active)
              ? ("CURATED" as const)
              : source.status,
            rewards,
          },
        ];
      });

      return {
        ...schedule,
        name: displayName,
        ...(classification.category !== "EVENT"
          ? { eventCategory: classification.category }
          : {}),
        ...(classification.storyWarId !== null
          ? { storyWarId: classification.storyWarId }
          : {}),
        key: `event:${event.id}`,
        kind: "EVENT" as const,
        category: eventCategory(event.type),
        confidence: null,
        sourceLastCheckedAt: event.lastSyncedAt,
        deadlines: campaignDeadlinesForEvent(sourceKey),
        rewardDataStatus:
          publicRewardSources.length > 0
            ? ("AVAILABLE" as const)
            : ("UNKNOWN" as const),
        rewardSources: publicRewardSources,
        family: family
          ? {
              id: family.id,
              name: effectiveFamily(family).name,
              artworkUrl: family.artworkUrl,
              artworkSourceUrl: family.artworkSourceUrl,
              artworkAlt: family.artworkAlt,
              artworkReviewedAt: family.artworkReviewedAt,
            }
          : null,
        relatedEntries: family ? relatedEntries(family) : [],
      };
    }),
});
