import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import { requireCurator } from "~/server/auth/curator";
import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import {
  GLOBAL_BANNER_PUBLICATION_LIMITS as LIMITS,
  GLOBAL_SOURCE_LIMITS,
} from "~/shared/global-reconciliation-config";
import { bannerCampaignKeySchema } from "./banner-campaign";
import {
  bannerWindowFromEventStart,
  deriveBannerFamilyTimingAnchor,
} from "./banner-family-timing-reference";
import {
  bannerImportFields,
  type BannerImportCampaign,
  type BannerImportPickup,
} from "./banner-import-engine";
import {
  applyBannerCampaignImport,
  automaticBannerImportPolicy,
  previewBannerCampaignImport,
} from "./banner-import-execution";
import { previewStandardBannerRoster } from "./banner-roster";
import { effectiveEvent, eventIsHidden } from "./effective-schedule";
import { sha256Json as hash } from "./evidence-hash";
import {
  requireSourceAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";
import type { parseJpBannerArticle } from "./jp-banner-inventory";
import { projectJpNoticeWindow } from "./jp-banner-projection";
import { jpBannerArticleUrl } from "./jp-banner-source-url";
import type { ServantCatalogueEntry } from "./servant-name-lookup";

type JpArticle = ReturnType<typeof parseJpBannerArticle>;

const MAX_REVIEWED_PICKUPS = 100;
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const id = z.string().min(1).max(LIMITS.maxIdentifierCharacters);

const reviewedProjectionSchema = z
  .object({
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    startsAtPrecision: z.enum(["EXACT", "DATE_ONLY"]).optional(),
    endsAtPrecision: z.enum(["EXACT", "DATE_ONLY"]).optional(),
  })
  .strict()
  .refine(
    (projection) =>
      Date.parse(projection.endsAt) > Date.parse(projection.startsAt),
    {
      message: "Reviewed JP projection end time must be after its start time.",
    },
  );

export const reviewedJpPickupSchema = z
  .object({
    sourceKey: z
      .string()
      .max(BANNER_SYNC_LIMITS.maxTextCharacters)
      .regex(/^publisher:JP:pickup:[a-z0-9][a-z0-9_-]*$/u),
    name: z.string().trim().min(1).max(BANNER_SYNC_LIMITS.maxTextCharacters),
    scheduleImageUrl: z.url().optional(),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    reviewedProjection: reviewedProjectionSchema.optional(),
    servantIds: z
      .array(z.number().int().positive())
      .min(1)
      .max(LIMITS.maxIdentifierCharacters),
    completeRoster: z.literal(true),
    standardRates: z.literal(true),
    targetId: id.optional(),
    acknowledgeRemovedTargets: z.boolean().optional(),
  })
  .strict()
  .superRefine((pickup, ctx) => {
    if (Date.parse(pickup.endsAt) <= Date.parse(pickup.startsAt))
      ctx.addIssue({
        code: "custom",
        message: "Reviewed JP pickup end time must be after its start time.",
      });
    if (new Set(pickup.servantIds).size !== pickup.servantIds.length)
      ctx.addIssue({
        code: "custom",
        message: "Duplicate servant in reviewed JP pickup.",
      });
  });

export const reviewedJpBannerSchema = z
  .object({
    version: z.literal(1),
    sourceUrl: z.url().refine((value) => {
      try {
        return jpBannerArticleUrl(value) === value;
      } catch {
        return false;
      }
    }),
    expectedArticleContentHash: digest,
    familyId: id.nullable(),
    campaignKey: bannerCampaignKeySchema,
    campaignName: z
      .string()
      .trim()
      .min(1)
      .max(BANNER_SYNC_LIMITS.maxTextCharacters)
      .optional(),
    reviewedPickups: z
      .array(reviewedJpPickupSchema)
      .min(1)
      .max(MAX_REVIEWED_PICKUPS),
  })
  .strict()
  .superRefine((review, ctx) => {
    const keys = review.reviewedPickups.map((pickup) => pickup.sourceKey);
    if (new Set(keys).size !== keys.length)
      ctx.addIssue({
        code: "custom",
        message: "Duplicate reviewed JP pickup source key.",
      });
  });

export type ReviewedJpBannerInput = z.infer<typeof reviewedJpBannerSchema>;

export type ReviewedJpFamilyAnchorContext = {
  familyId: string;
  eventId: string;
  revision: number;
  jpResetDay: Date;
  naResetDay: Date;
  referenceStartsAt: Date;
  sourceStartsAt: Date;
  effectiveStartsAt: Date;
  existingCampaign?: { sourceKey: string; name: string } | undefined;
  proposed?: ReturnType<typeof deriveBannerFamilyTimingAnchor> | undefined;
};

export type ReviewedJpUnanchoredFamilyContext = {
  familyId: string;
  eventId?: string;
  existingCampaign?: { sourceKey: string; name: string } | undefined;
};

export type ReviewedJpFamilyContext =
  ReviewedJpFamilyAnchorContext | ReviewedJpUnanchoredFamilyContext;

function hasFamilyAnchor(
  context: ReviewedJpFamilyContext | null,
): context is ReviewedJpFamilyAnchorContext {
  return Boolean(
    context &&
    "jpResetDay" in context &&
    "naResetDay" in context &&
    "referenceStartsAt" in context,
  );
}

async function requireCuratorAuthorization(
  database: PrismaClient | Prisma.TransactionClient,
  authorization: string | GlobalSourceAuthority,
) {
  if (typeof authorization === "string") {
    await requireCurator(database, authorization);
    return;
  }
  if (authorization.kind !== "CURATOR")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Reviewed JP banner publication requires curator authority.",
    });
  await requireSourceAuthority(database, authorization);
}

async function loadFamilyAnchorContext(
  database: PrismaClient | Prisma.TransactionClient,
  familyId: string,
  allowUnanchored = false,
): Promise<ReviewedJpFamilyContext> {
  const family = await database.eventFamily.findUnique({
    where: { id: familyId },
    include: {
      bannerTimingAnchor: {
        include: {
          event: {
            include: {
              curation: true,
              globalBaseline: true,
              dateOverlay: true,
              bannerCampaign: true,
            },
          },
        },
      },
      events: {
        where: { sourceRegion: "JP" },
        include: {
          curation: true,
          globalBaseline: true,
          dateOverlay: true,
          bannerCampaign: true,
        },
      },
    },
  });
  if (!family)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: `EventFamily ${familyId} was not found.`,
    });
  if (family.bannerTimingAnchor) {
    const stored = family.bannerTimingAnchor;
    const event = stored.event;
    if (
      !stored.referenceStartsAt ||
      !event.sourceStartsAt ||
      event.sourceStartsAtPrecision !== "EXACT" ||
      eventIsHidden(event)
    )
      throw new TRPCError({
        code: "CONFLICT",
        message: `EventFamily ${familyId} anchor event does not have an exact visible start.`,
      });
    return {
      familyId,
      eventId: event.id,
      revision: stored.revision,
      jpResetDay: stored.jpResetDay,
      naResetDay: stored.naResetDay,
      referenceStartsAt: stored.referenceStartsAt,
      sourceStartsAt: event.sourceStartsAt,
      effectiveStartsAt: effectiveEvent(event).startsAt,
      ...(event.bannerCampaign
        ? {
            existingCampaign: {
              sourceKey: event.bannerCampaign.sourceKey,
              name: event.bannerCampaign.name,
            },
          }
        : {}),
    };
  }
  const candidates = family.events.flatMap((event) => {
    const anchor = deriveBannerFamilyTimingAnchor(event);
    return anchor ? [{ event, anchor }] : [];
  });
  if (candidates.length === 1) {
    const { event, anchor } = candidates[0]!;
    return {
      familyId,
      eventId: event.id,
      revision: 1,
      jpResetDay: new Date(anchor.jpResetDay),
      naResetDay: new Date(anchor.naResetDay),
      referenceStartsAt: new Date(anchor.referenceStartsAt),
      sourceStartsAt: event.sourceStartsAt!,
      effectiveStartsAt: effectiveEvent(event).startsAt,
      ...(event.bannerCampaign
        ? {
            existingCampaign: {
              sourceKey: event.bannerCampaign.sourceKey,
              name: event.bannerCampaign.name,
            },
          }
        : {}),
      proposed: anchor,
    };
  }
  if (!allowUnanchored)
    throw new TRPCError({
      code: "CONFLICT",
      message: `EventFamily ${familyId} does not have a unique exact timing anchor.`,
    });
  const visibleEvents = family.events.filter((event) => !eventIsHidden(event));
  if (visibleEvents.length !== 1)
    throw new TRPCError({
      code: "CONFLICT",
      message: `EventFamily ${familyId} does not have a unique visible JP event.`,
    });
  const event = visibleEvents[0]!;
  return {
    familyId,
    eventId: event.id,
    ...(event.bannerCampaign
      ? {
          existingCampaign: {
            sourceKey: event.bannerCampaign.sourceKey,
            name: event.bannerCampaign.name,
          },
        }
      : {}),
  };
}

/** Validate and project reviewed JP summon entries without DB side effects. */
export function buildReviewedJpBannerCampaign(
  article: JpArticle,
  rawReview: unknown,
  catalogue: readonly ServantCatalogueEntry[],
  familyContext: ReviewedJpFamilyContext | null,
): BannerImportCampaign {
  const review = reviewedJpBannerSchema.parse(rawReview);
  const familyAnchor = hasFamilyAnchor(familyContext) ? familyContext : null;
  if (article.url !== review.sourceUrl)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Reviewed JP banner sourceUrl does not match article.",
    });
  if (article.contentHash !== review.expectedArticleContentHash)
    throw new TRPCError({
      code: "CONFLICT",
      message: "Reviewed JP banner contentHash does not match article.",
    });
  if (article.kind !== "SUMMON_CONTENT" || article.restrictionEvidence)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Reviewed JP banner article is not an eligible SUMMON_CONTENT notice.",
    });
  if (
    review.familyId !== null &&
    (!familyContext ||
      (!familyAnchor &&
        review.reviewedPickups.some((pickup) => !pickup.reviewedProjection)))
  )
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Family-anchored reviewed JP banner requires an exact family anchor.",
    });

  const articleImageUrls = new Set(
    article.imageReferences.map((image) => image.url),
  );
  const envelopes = article.schedule.periods.filter(
    (period) => period.scope === "ARTICLE_ENVELOPE" && !period.issues.length,
  );
  const cleanEnvelope =
    envelopes.length === 1 && envelopes[0]!.startsAt && envelopes[0]!.endsAt
      ? { startsAt: envelopes[0]!.startsAt, endsAt: envelopes[0]!.endsAt }
      : null;

  const servantsById = new Map<number, ServantCatalogueEntry>();
  for (const servant of catalogue) {
    if (!servantsById.has(servant.collectionNo))
      servantsById.set(servant.collectionNo, servant);
  }

  const pickups: BannerImportPickup[] = review.reviewedPickups.map((pickup) => {
    if (
      pickup.scheduleImageUrl &&
      !articleImageUrls.has(pickup.scheduleImageUrl)
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Schedule image URL is not present in JP article: ${pickup.scheduleImageUrl}`,
      });
    if (
      cleanEnvelope &&
      (Date.parse(pickup.startsAt) < Date.parse(cleanEnvelope.startsAt) ||
        Date.parse(pickup.endsAt) > Date.parse(cleanEnvelope.endsAt))
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Reviewed pickup window for ${pickup.sourceKey} falls outside the article envelope.`,
      });

    const members = pickup.servantIds.map((servantId) => {
      const entry = servantsById.get(servantId);
      if (!entry)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Unknown JP servant collectionNo: ${servantId}`,
        });
      return {
        servantId,
        rarity: entry.rarity,
        className: entry.className,
      };
    });
    const roster = previewStandardBannerRoster(members);
    if (roster.issues.length)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Reviewed pickup ${pickup.sourceKey} failed standard roster check: ${roster.issues.join(", ")}`,
      });

    const anchorWindow = cleanEnvelope ?? {
      startsAt: pickup.startsAt,
      endsAt: pickup.endsAt,
    };
    const override = pickup.reviewedProjection;
    const noticeProjection =
      !override && review.familyId === null
        ? {
            sourceStartsAt: pickup.startsAt,
            sourceEndsAt: pickup.endsAt,
            anchorStartsAt: anchorWindow.startsAt,
            anchorEndsAt: anchorWindow.endsAt,
          }
        : undefined;

    const projected = override
      ? {
          startsAt: new Date(override.startsAt),
          endsAt: new Date(override.endsAt),
        }
      : familyAnchor
        ? bannerWindowFromEventStart(
            {
              sourceStartsAt: new Date(pickup.startsAt),
              sourceEndsAt: new Date(pickup.endsAt),
            },
            familyAnchor,
            familyAnchor.sourceStartsAt,
            familyAnchor.effectiveStartsAt,
          )
        : projectJpNoticeWindow(noticeProjection!);

    if (!projected?.endsAt)
      throw new TRPCError({
        code: "CONFLICT",
        message: `Unable to project dates for reviewed JP pickup ${pickup.sourceKey}.`,
      });

    const periodEvidenceHash = hash({
      version: 2,
      sourceUrl: article.url,
      articleContentHash: article.contentHash,
      sourceKey: pickup.sourceKey,
      startsAt: pickup.startsAt,
      endsAt: pickup.endsAt,
      scheduleImageUrl: pickup.scheduleImageUrl ?? null,
      ...(override ? { reviewedProjection: override } : {}),
    });

    return {
      sourceKey: pickup.sourceKey,
      sourceUrl: article.url,
      articleContentHash: article.contentHash,
      periodEvidenceHash,
      fields: bannerImportFields,
      familyId: review.familyId,
      targetId: pickup.targetId,
      acknowledgeRemovedTargets: pickup.acknowledgeRemovedTargets,
      values: {
        name: pickup.name,
        sourceUrl: article.url,
        startsAt: projected.startsAt.toISOString(),
        endsAt: projected.endsAt.toISOString(),
        startsAtPrecision: override
          ? (override.startsAtPrecision ?? "DATE_ONLY")
          : "EXACT",
        endsAtPrecision: override
          ? (override.endsAtPrecision ?? "DATE_ONLY")
          : "EXACT",
        status: "PROJECTED",
        sourceRegion: "JP_PROJECTED",
        familyId: review.familyId,
        featured: roster.featured
          .map(({ servantId, soloRateUp }) => ({ servantId, soloRateUp }))
          .sort((a, b) => a.servantId - b.servantId),
      },
      roster: members,
      issues: [],
      ...(override
        ? {
            reviewedProjection: {
              sourceStartsAt: pickup.startsAt,
              sourceEndsAt: pickup.endsAt,
            },
          }
        : {}),
      ...(noticeProjection ? { noticeProjection } : {}),
      ...(!override && familyAnchor
        ? {
            timing: {
              familyId: familyAnchor.familyId,
              revision: familyAnchor.revision,
              sourceStartsAt: pickup.startsAt,
              sourceEndsAt: pickup.endsAt,
              appliedAnchorStartsAt:
                familyAnchor.effectiveStartsAt.toISOString(),
            },
          }
        : {}),
    };
  });

  return {
    sourceKey: familyContext?.existingCampaign?.sourceKey ?? review.campaignKey,
    ...(familyContext?.eventId ? { eventId: familyContext.eventId } : {}),
    sourceRegion: "JP",
    name:
      familyContext?.existingCampaign?.name ??
      review.campaignName ??
      article.title ??
      review.campaignKey,
    ...(familyAnchor?.proposed
      ? { projectionAnchor: familyAnchor.proposed }
      : {}),
    pickups,
  };
}

/** Publish curator-reviewed JP banners using the common campaign import engine. */
export async function publishReviewedJpBannerCampaign(
  database: PrismaClient,
  authorization: string | GlobalSourceAuthority,
  article: JpArticle,
  rawReview: unknown,
  catalogue: readonly ServantCatalogueEntry[],
  options: { dryRun?: boolean; reason?: string } = {},
) {
  await requireCuratorAuthorization(database, authorization);
  const review = reviewedJpBannerSchema.parse(rawReview);
  const allowUnanchored = review.reviewedPickups.every((pickup) =>
    Boolean(pickup.reviewedProjection),
  );
  const familyAnchor =
    review.familyId !== null
      ? await loadFamilyAnchorContext(
          database,
          review.familyId,
          allowUnanchored,
        )
      : null;
  const campaign = buildReviewedJpBannerCampaign(
    article,
    review,
    catalogue,
    familyAnchor,
  );
  const policy =
    typeof authorization === "string"
      ? {
          mode: "REVIEWED" as const,
          operations: ["CREATE", "ADOPT", "UPDATE"] as const,
          fields: bannerImportFields,
        }
      : automaticBannerImportPolicy();
  const preview = await previewBannerCampaignImport(database, campaign, policy);
  if (options.dryRun)
    return {
      mode: "DRY_RUN" as const,
      campaignKey: preview.campaignKey,
      fingerprint: preview.fingerprint,
      rows: preview.rows,
      wouldChange: preview.rows.filter((row) => row.status !== "UNCHANGED")
        .length,
    };

  const trimmedReason = options.reason?.trim();
  const reason =
    trimmedReason && trimmedReason.length > 0
      ? trimmedReason
      : `Curator-reviewed JP summon publication (${review.sourceUrl})`;
  if (
    reason.length < GLOBAL_SOURCE_LIMITS.minPublicationReasonLength ||
    reason.length > GLOBAL_SOURCE_LIMITS.maxPublicationReasonLength
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Reviewed JP banner publication reason length is invalid.",
    });

  const result = await applyBannerCampaignImport(
    database,
    authorization,
    campaign,
    policy,
    { reason, expectedFingerprint: preview.fingerprint },
  );
  return {
    mode: "APPLIED" as const,
    campaignKey: review.campaignKey,
    created: result.created,
    adopted: result.adopted,
    updated: result.updated,
    unchanged: result.unchanged,
  };
}
