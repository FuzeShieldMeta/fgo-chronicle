import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import { GLOBAL_SOURCE_LIMITS } from "~/shared/global-reconciliation-config";
import {
  prepareGlobalBannerCampaign,
  globalBannerReviewSchema,
} from "./global-banner-publication";
import {
  prepareJpBannerCampaign,
  jpBannerCampaignReviewSchema,
  type JpBannerCampaignReview,
} from "./jp-banner-roster";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import type { parsePublisherAnnouncement } from "./global-announcement-parser";
import type { GlobalSummonCatalogue } from "./global-summon-servants";
import { effectiveEvent, eventIsHidden } from "./effective-schedule";
import { bannerAnchorSourceFactsHash } from "./banner-family-timing-reference";
import {
  applyBannerCampaignImport,
  previewBannerCampaignImport,
} from "./banner-import-execution";
import { bannerImportFields, bannerImportValues } from "./banner-import-engine";

export type BannerCampaignSource =
  | {
      region: "JP";
      report: Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
      review: JpBannerCampaignReview;
    }
  | {
      region: "NA";
      article: ReturnType<typeof parsePublisherAnnouncement>;
      catalogue: GlobalSummonCatalogue;
      review: unknown;
    };
const reviewedPolicy = {
  mode: "REVIEWED",
  operations: ["CREATE", "ADOPT", "UPDATE"],
  fields: bannerImportFields,
} as const;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

async function prepare(
  tx: Prisma.TransactionClient,
  source: BannerCampaignSource,
) {
  if (source.region === "NA")
    return prepareGlobalBannerCampaign(
      tx,
      source.article,
      source.catalogue,
      source.review,
      reviewedPolicy,
    );
  const review = jpBannerCampaignReviewSchema.parse(source.review);
  const stored = review.familyId
    ? await tx.bannerFamilyTimingAnchor.findUnique({
        where: { familyId: review.familyId },
        include: {
          event: {
            include: {
              curation: true,
              globalBaseline: true,
              dateOverlay: true,
            },
          },
        },
      })
    : null;
  const event = stored?.event;
  const valid =
    stored?.referenceStartsAt &&
    event?.sourceStartsAt &&
    event.sourceStartsAtPrecision === "EXACT" &&
    effectiveEvent(event).startsAtPrecision === "EXACT" &&
    !eventIsHidden(event) &&
    event.familyId === review.familyId &&
    stored.sourceFactsHash === bannerAnchorSourceFactsHash(event);
  const partial = review.pickups.filter(
    (pickup) => pickup.fields && !pickup.fields.includes("TIMING"),
  );
  const targets = partial.length
    ? await tx.banner.findMany({
        where: {
          OR: [
            {
              id: {
                in: partial.flatMap((pickup) =>
                  pickup.targetId ? [pickup.targetId] : [],
                ),
              },
            },
            { sourceKey: { in: partial.map((pickup) => pickup.sourceKey) } },
            {
              sourceIdentities: {
                some: {
                  sourceKey: { in: partial.map((pickup) => pickup.sourceKey) },
                },
              },
            },
          ],
        },
        include: {
          featured: { orderBy: { servantId: "asc" } },
          sourceIdentities: true,
        },
      })
    : [];
  const current = new Map(
    partial.flatMap((pickup) => {
      const target = targets.find((target) =>
        pickup.targetId
          ? target.id === pickup.targetId
          : target.sourceKey === pickup.sourceKey ||
            target.sourceIdentities.some(
              (identity) => identity.sourceKey === pickup.sourceKey,
            ),
      );
      return target
        ? [[pickup.sourceKey, bannerImportValues(target)] as const]
        : [];
    }),
  );
  const prepared = prepareJpBannerCampaign(
    source.report,
    review,
    valid
      ? {
          revision: stored.revision,
          jpResetDay: stored.jpResetDay,
          naResetDay: stored.naResetDay,
          referenceStartsAt: stored.referenceStartsAt!,
          sourceStartsAt: event.sourceStartsAt!,
          effectiveStartsAt: effectiveEvent(event).startsAt,
        }
      : null,
    current,
  );
  return {
    ...prepared,
    ...(event?.familyId === review.familyId ? { eventId: event.id } : {}),
  };
}

export async function previewBannerCampaignSource(
  database: PrismaClient,
  source: BannerCampaignSource,
) {
  const campaign = await database.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return prepare(tx, source);
    },
    {
      isolationLevel: "RepeatableRead",
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
  const preview = await previewBannerCampaignImport(
    database,
    campaign,
    reviewedPolicy,
  );
  return { campaign, ...preview };
}

export async function publishBannerCampaignSource(
  database: PrismaClient,
  actorId: string,
  source: BannerCampaignSource,
  acceptance: { expectedFingerprint: string; reason: string },
) {
  const preview = await previewBannerCampaignSource(database, source);
  return applyBannerCampaignImport(
    database,
    actorId,
    preview.campaign,
    reviewedPolicy,
    acceptance,
    {
      lockEvidence: async (tx) => {
        if (source.region === "NA") {
          const review = globalBannerReviewSchema.parse(source.review);
          if (review.eventId)
            await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id"=${review.eventId} FOR UPDATE`;
        }
      },
      validate: async (tx) => {
        const checked = await prepare(tx, source);
        if (digest(checked) !== digest(preview.campaign))
          throw new TRPCError({
            code: "CONFLICT",
            message: "Campaign evidence changed. Refresh the preview.",
          });
      },
    },
  );
}
