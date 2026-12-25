import {
  decodeCachePayload,
  encodeCachePayload,
  getCachedServantCatalogue,
  getCuratorRevision,
  publicServantCatalogueSelect,
  publicTimelineCacheOptions,
} from "~/server/services/public-schedule";
export {
  decodeCachePayload,
  encodeCachePayload,
  getCuratorRevision,
  publicTimelineCacheOptions,
};
import { classifyEventCategory } from "~/shared/event-classification";
import { plannerChangesLimits } from "~/shared/planner-changes";
import { TRPCError } from "@trpc/server";
import { unstable_cache } from "next/cache";
import { projectedScheduleTitle } from "~/shared/schedule-display-title";
import { campaignDeadlinesForEvent } from "~/shared/campaign-deadlines";
import { publicBannerLabel } from "~/server/services/banner-campaign";
import { isPaidBannerFormat } from "~/shared/banner-format";
import { resolveEffectiveEventWikiUrl } from "~/shared/fandom-wiki.mjs";
import { withServantThumbnail } from "~/server/services/servant-thumbnails";
import superjson from "superjson";
import { z } from "zod";
import { timelineWindows } from "~/app/timeline/_lib/progressive-timeline";
import {
  searchTimelineEntries,
  timelineSearchLimits,
  type TimelineSearchIndexedEntry,
  type TimelineSearchPickup,
} from "~/shared/timeline-search";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { db } from "~/server/db";
import { publicReward } from "~/server/services/public-reward-review";
import {
  effectiveEvent,
  effectiveBanner,
  effectiveFamily,
  eventIsHidden,
} from "~/server/services/effective-schedule";
import {
  bannerLineupOffset,
  cacheInput,
  eventCategory,
  familyDetailSelect,
  fullTimelineSnapshotRange,
  incomeContributionSelect,
  parseTimelineWindowInput,
  queryIncome,
  queryStories,
  queryTimelineList,
  queryTimelineListWithBanners,
  queryTimelineWindow,
  relatedBannerSelect,
  relatedEntries,
  relatedEventSelect,
  resolveBannerWikiUrls,
  resolveServantsByIds,
  restoreCacheInput,
  rewardSourceSelect,
  scheduleStartDaySchema,
  shiftLineupRange,
  sliceTimelineWindow,
  summonLineupSelect,
  timelineDetailSchema,
  timelineRangeSchema,
  type CachedTimelineListInput,
  type HydratedServant,
  type TimelineListInput,
  type TimelineWindowInput,
} from "~/server/services/timeline-queries";
export { parseTimelineWindowInput, queryTimelineWindow };

const cachedStoriesPayload = unstable_cache(
  async () => superjson.stringify(await queryStories(db)),
  ["timeline-stories-v1"],
  publicTimelineCacheOptions,
);

const cachedTimelineListPayload = unstable_cache(
  async (input: CachedTimelineListInput, _curatorRevision: number) =>
    encodeCachePayload(await queryTimelineList(db, restoreCacheInput(input))),
  ["timeline-list-v15-compressed"],
  publicTimelineCacheOptions,
);

const cachedIncomePayload = unstable_cache(
  async (input: CachedTimelineListInput, _curatorRevision: number) =>
    encodeCachePayload(await queryIncome(db, restoreCacheInput(input))),
  ["timeline-income-v6-compressed"],
  publicTimelineCacheOptions,
);

const cachedTimelineWindowPayload = unstable_cache(
  async (input: TimelineWindowInput, curatorRevision: number) => {
    const fullRange = fullTimelineSnapshotRange(input.scheduleStartDay);
    const [entries, incomeContributions] = await Promise.all([
      getCachedTimelineList(fullRange, curatorRevision),
      getCachedTimelineIncome(fullRange, curatorRevision),
    ]);
    return encodeCachePayload(
      sliceTimelineWindow(input, entries, incomeContributions),
    );
  },
  ["timeline-window-v18-compressed"],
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
  ["timeline-search-v13-compressed"],
  publicTimelineCacheOptions,
);

type TimelineDetailInput = z.infer<typeof timelineDetailSchema>;

async function queryRewardChoices(
  database: Pick<typeof db, "rewardDefinition">,
  ids: readonly string[],
) {
  const rewards = await database.rewardDefinition.findMany({
    relationLoadStrategy: "join",
    where: { id: { in: [...ids] } },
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
}

async function queryTimelineDetails(
  database: Pick<typeof db, "banner" | "event" | "storyChapter">,
  input: TimelineDetailInput,
) {
  if (input.kind === "BANNER") {
    const banner = await database.banner.findUnique({
      where: { id: input.id },
      select: {
        ...relatedBannerSelect,
        sourceIdentities: {
          select: {
            campaign: {
              select: {
                wikiUrl: true,
                event: {
                  select: {
                    wikiUrl: true,
                    wikiUrlLocked: true,
                    sourceUrl: true,
                  },
                },
              },
            },
          },
        },
        family: { select: familyDetailSelect },
        featured: {
          select: {
            soloRateUp: true,
            servant: {
              select: publicServantCatalogueSelect,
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

    if (!banner || banner.hidden) return null;

    const { family, sourceIdentities, ...schedule } = effectiveBanner(banner);
    const offset = schedule.startsAt.getTime() - banner.startsAt.getTime();
    const { wikiUrl } = resolveBannerWikiUrls(
      schedule.wikiUrl,
      sourceIdentities,
    );

    return {
      ...schedule,
      wikiUrl,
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
    database.event.findUnique({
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
    database === db ? getCachedTimelineStories() : queryStories(database),
  ]);

  if (!event || eventIsHidden(event)) return null;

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
    wikiUrl: resolveEffectiveEventWikiUrl({
      wikiUrl: schedule.wikiUrl,
      wikiUrlLocked: schedule.wikiUrlLocked,
      sourceUrl: schedule.sourceUrl,
    }),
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
}

const cachedRewardChoicesPayload = unstable_cache(
  async (sortedIds: string[], _revision: number) =>
    encodeCachePayload(await queryRewardChoices(db, sortedIds)),
  ["timeline-reward-choices-v1-compressed"],
  publicTimelineCacheOptions,
);

const cachedTimelineDetailsPayload = unstable_cache(
  async (kind: "EVENT" | "BANNER", id: string, _revision: number) =>
    encodeCachePayload(await queryTimelineDetails(db, { kind, id })),
  ["timeline-details-v2-compressed"],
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
        const uniqueIds = new Set(input.ids);
        const servants =
          ctx.db === db
            ? (await getCachedServantCatalogue()).filter((servant) =>
                uniqueIds.has(servant.id),
              )
            : await ctx.db.servant.findMany({
                where: { id: { in: [...uniqueIds] } },
                select: publicServantCatalogueSelect,
                orderBy: { id: "asc" },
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
      const sortedIds = [...new Set(input.ids)].sort();
      if (ctx.db !== db) {
        return queryRewardChoices(ctx.db, sortedIds);
      }
      const encoded = await cachedRewardChoicesPayload(
        sortedIds,
        await getCuratorRevision(),
      );
      return decodeCachePayload<Awaited<ReturnType<typeof queryRewardChoices>>>(
        encoded,
      );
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
      const details =
        ctx.db === db
          ? decodeCachePayload<
              Awaited<ReturnType<typeof queryTimelineDetails>>
            >(
              await cachedTimelineDetailsPayload(
                input.kind,
                input.id,
                await getCuratorRevision(),
              ),
            )
          : await queryTimelineDetails(ctx.db, input);

      if (!details) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Timeline entry not found.",
        });
      }

      return details;
    }),
});
