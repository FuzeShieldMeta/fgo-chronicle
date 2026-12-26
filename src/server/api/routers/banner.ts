import { unstable_cache } from "next/cache";
import { z } from "zod";
import { TRPCError } from "@trpc/server";

import type { Prisma } from "../../../../generated/prisma";
import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { db } from "~/server/db";
import { effectiveBanner } from "~/server/services/effective-schedule";
import { publicBannerDateOverlaySelect } from "~/server/services/global-baseline-select";
import {
  decodeCachePayload,
  encodeCachePayload,
  getCachedServantCatalogue,
  getCuratorRevision,
  publicServantCatalogueSelect,
  publicTimelineCacheOptions,
} from "~/server/services/public-schedule";

const MAX_BANNER_RANGE_MS = 3 * 366 * 24 * 60 * 60 * 1000;

const servantSummarySelect =
  publicServantCatalogueSelect satisfies Prisma.ServantSelect;

const bannerRelations = {
  dateOverlay: publicBannerDateOverlaySelect,
  featured: {
    include: {
      servant: { select: servantSummarySelect },
    },
  },
  summonLineups: {
    include: {
      featured: {
        include: { servant: { select: servantSummarySelect } },
        orderBy: [{ servantId: "asc" }],
      },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  },
} satisfies Prisma.BannerInclude;

function effectiveBannerDetails<
  T extends Prisma.BannerGetPayload<{ include: typeof bannerRelations }>,
>(banner: T) {
  const effective = effectiveBanner(banner);
  const offset = effective.startsAt.getTime() - banner.startsAt.getTime();
  return {
    ...effective,
    summonLineups: effective.summonLineups.map((lineup) => ({
      ...lineup,
      startsAt: new Date(lineup.startsAt.getTime() + offset),
      endsAt: lineup.endsAt ? new Date(lineup.endsAt.getTime() + offset) : null,
    })),
  };
}

const bannerRangeSchema = z
  .object({
    from: z.date(),
    to: z.date(),
  })
  .superRefine(({ from, to }, ctx) => {
    if (to < from) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The end date must be on or after the start date.",
        path: ["to"],
      });
    }

    if (to.getTime() - from.getTime() > MAX_BANNER_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The date range cannot exceed three years.",
        path: ["to"],
      });
    }
  });

function getBannerTiming(
  banner: {
    startsAt: Date;
    endsAt: Date | null;
    status: "PROJECTED" | "CURATED" | "OFFICIAL";
  },
  asOf: Date,
) {
  if (banner.endsAt && banner.endsAt <= asOf) {
    return "PAST" as const;
  }

  if (banner.startsAt <= asOf) {
    return "ACTIVE" as const;
  }

  return banner.status === "PROJECTED"
    ? ("PROJECTED_FUTURE" as const)
    : ("CONFIRMED_FUTURE" as const);
}

type BannerDatabase = Pick<typeof db, "banner" | "servant">;

async function queryUpcomingBanners(
  database: BannerDatabase,
  input: { from: Date; to: Date },
) {
  const banners = await database.banner.findMany({
    where: {
      hidden: false,
      OR: [
        { startsAt: { gte: input.from, lte: input.to } },
        {
          dateOverlay: {
            is: { startsAt: { gte: input.from, lte: input.to } },
          },
        },
      ],
    },
    include: {
      ...bannerRelations,
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  });
  return banners
    .map(effectiveBannerDetails)
    .filter(
      (banner) => banner.startsAt >= input.from && banner.startsAt <= input.to,
    )
    .sort(
      (a, b) =>
        a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id),
    );
}

async function queryBannerById(database: BannerDatabase, id: string) {
  const banner = await database.banner.findUnique({
    where: { id },
    include: {
      ...bannerRelations,
    },
  });

  if (!banner || banner.hidden) return null;
  return effectiveBannerDetails(banner);
}

async function queryBannersForServant(
  database: BannerDatabase,
  servantId: number,
) {
  const servant = await database.servant.findUnique({
    where: { id: servantId },
    select: {
      id: true,
      name: true,
      className: true,
    },
  });

  if (!servant) return null;

  const banners = await database.banner.findMany({
    where: {
      hidden: false,
      featured: {
        some: { servantId },
      },
    },
    include: {
      ...bannerRelations,
      family: { select: { name: true } },
      sourceIdentities: {
        select: {
          campaign: { select: { name: true } },
        },
      },
    },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
  });

  return {
    servant,
    banners: banners.map(effectiveBannerDetails),
  };
}

const cachedUpcomingBannersPayload = unstable_cache(
  async (fromIso: string, toIso: string, _revision: number) =>
    encodeCachePayload(
      await queryUpcomingBanners(db, {
        from: new Date(fromIso),
        to: new Date(toIso),
      }),
    ),
  ["banner-upcoming-v1-compressed"],
  publicTimelineCacheOptions,
);

const cachedBannerByIdPayload = unstable_cache(
  async (id: string, _revision: number) =>
    encodeCachePayload(await queryBannerById(db, id)),
  ["banner-by-id-v1-compressed"],
  publicTimelineCacheOptions,
);

const cachedBannersForServantPayload = unstable_cache(
  async (servantId: number, _revision: number) =>
    encodeCachePayload(await queryBannersForServant(db, servantId)),
  ["banner-for-servant-v1-compressed"],
  publicTimelineCacheOptions,
);

export const bannerRouter = createTRPCRouter({
  upcoming: publicProcedure
    .input(bannerRangeSchema)
    .query(async ({ ctx, input }) => {
      if (ctx.db !== db) {
        return queryUpcomingBanners(ctx.db, input);
      }
      const encoded = await cachedUpcomingBannersPayload(
        input.from.toISOString(),
        input.to.toISOString(),
        await getCuratorRevision(),
      );
      return decodeCachePayload<
        Awaited<ReturnType<typeof queryUpcomingBanners>>
      >(encoded);
    }),
  byId: publicProcedure
    .input(
      z.object({
        id: z.string().trim().min(1).max(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      const banner =
        ctx.db === db
          ? decodeCachePayload<Awaited<ReturnType<typeof queryBannerById>>>(
              await cachedBannerByIdPayload(
                input.id,
                await getCuratorRevision(),
              ),
            )
          : await queryBannerById(ctx.db, input.id);

      if (!banner) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Banner not found.",
        });
      }

      return banner;
    }),
  searchServants: publicProcedure
    .input(
      z.object({
        query: z.string().trim().min(1).max(100),
        limit: z.number().int().min(1).max(25).default(10),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (ctx.db === db) {
        const needle = input.query.toLowerCase();
        const servants = await getCachedServantCatalogue();
        return servants
          .filter((servant) => servant.name.toLowerCase().includes(needle))
          .sort((a, b) => a.name.localeCompare(b.name, "en") || a.id - b.id)
          .slice(0, input.limit)
          .map(({ id, name, className }) => ({ id, name, className }));
      }
      return ctx.db.servant.findMany({
        where: {
          name: {
            contains: input.query,
            mode: "insensitive",
          },
        },
        select: {
          id: true,
          name: true,
          className: true,
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: input.limit,
      });
    }),
  bannersForServant: publicProcedure
    .input(
      z.object({
        servantId: z.number().int().positive(),
        asOf: z.date().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const result =
        ctx.db === db
          ? decodeCachePayload<
              Awaited<ReturnType<typeof queryBannersForServant>>
            >(
              await cachedBannersForServantPayload(
                input.servantId,
                await getCuratorRevision(),
              ),
            )
          : await queryBannersForServant(ctx.db, input.servantId);

      if (!result) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Servant not found.",
        });
      }

      const asOf = input.asOf ?? new Date();

      return {
        servant: result.servant,
        banners: result.banners.map((banner) => ({
          ...banner,
          timing: getBannerTiming(banner, asOf),
        })),
      };
    }),
});
