import {
  bannerEventCampaignKey,
  bannerCampaignKeySchema,
} from "./banner-campaign";
import { sha256Json as hash } from "./evidence-hash";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { Prisma, PrismaClient } from "../../../generated/prisma";
import {
  GLOBAL_BANNER_PUBLICATION_LIMITS as LIMITS,
  GLOBAL_SOURCE_LIMITS,
  SERVANT_CATALOGUE_LIMITS,
} from "~/shared/global-reconciliation-config";
import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import { bannerIdentitySnapshotInclude } from "./banner-source-identity";
import {
  planBannerPickupImport,
  matchAutomaticBannerTarget,
  matchBannerAggregateAliases,
  bannerImportFields,
  bannerImportFieldSelectionSchema,
} from "./banner-import-engine";
import {
  applyBannerCampaignImport,
  automaticBannerImportPolicy,
  previewBannerCampaignImport,
} from "./banner-import-execution";
import type {
  BannerImportCampaign,
  BannerImportPolicy,
  BannerImportPickup,
  BannerImportValues,
} from "./banner-import-engine";
import { bannerDatasetSchema } from "./banner-dataset";
import {
  requireSourceAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";
import { eventIsHidden } from "./effective-schedule";
import { announcementEventTypes } from "./global-announcement-match";
import { verifiedAtlasAlias } from "./global-announcement-alias";
import {
  publisherArticleUrl,
  type parsePublisherAnnouncement,
} from "./global-announcement-parser";
import {
  bindGlobalSummonCatalogue,
  automaticGlobalSummonIssues,
  globalSummonFormatIssues,
  resolveGlobalSummonServants,
  type GlobalSummonCatalogue,
} from "./global-summon-servants";

type Article = ReturnType<typeof parsePublisherAnnouncement>;
const campaignPeriodSchema = z.object({
  kind: z.enum(["CAMPAIGN", "EVENT", "QUEST"]),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().nullable(),
  issues: z.array(z.string()).length(0),
});
const acceptedCampaignTitleSchema = z.object({
  articleName: z.string(),
  matching: z.object({
    targetEventId: z.string(),
    reason: z.literal("UNIQUE_EVENT_MATCH"),
  }),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const id = z.string().min(1).max(LIMITS.maxIdentifierCharacters);
const binding = z
  .object({
    sourceKey: z
      .string()
      .max(BANNER_SYNC_LIMITS.maxTextCharacters)
      .regex(/^publisher:NA:pickup:[a-z0-9][a-z0-9_-]*$/u),
    sectionEvidenceHash: digest,
    rosterEvidenceHash: digest,
    fields: bannerImportFieldSelectionSchema.optional(),
    completeRoster: z.boolean(),
    standardRates: z.boolean(),
    targetId: id.optional(),
    counterpartSourceKey: id.optional(),
    acknowledgeRemovedTargets: z.boolean().optional(),
  })
  .strict();
export const globalBannerReviewSchema = z
  .object({
    version: z.literal(1),
    sourceUrl: z.url().refine((value) => {
      try {
        return publisherArticleUrl(value) === value;
      } catch {
        return false;
      }
    }),
    expectedArticleContentHash: digest,
    eventId: id.nullable(),
    campaignCandidateId: id.nullable(),
    acknowledgeUnparsedContexts: z.boolean(),
    campaign: z
      .object({
        sourceKey: bannerCampaignKeySchema,
        name: z
          .string()
          .trim()
          .min(1)
          .max(BANNER_SYNC_LIMITS.maxTextCharacters),
      })
      .strict()
      .optional(),
    bindings: z.array(binding).min(1).max(LIMITS.maxBindings),
  })
  .strict()
  .superRefine((input, ctx) => {
    if ((input.eventId === null) !== (input.campaignCandidateId === null))
      ctx.addIssue({
        code: "custom",
        message:
          "Select both the event and its accepted candidate, or neither for a standalone notice.",
      });
    if (
      new Set(input.bindings.map((row) => row.sourceKey)).size !==
        input.bindings.length ||
      new Set(input.bindings.map((row) => row.sectionEvidenceHash)).size !==
        input.bindings.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Duplicate source binding or pickup section.",
      });
  });
export const globalBannerAcceptanceSchema = globalBannerReviewSchema.safeExtend(
  {
    reason: z
      .string()
      .trim()
      .min(GLOBAL_SOURCE_LIMITS.minPublicationReasonLength)
      .max(GLOBAL_SOURCE_LIMITS.maxPublicationReasonLength),
    expectedDatabaseFingerprint: digest,
  },
);
type Review = z.infer<typeof globalBannerReviewSchema>;
const include = {
  ...bannerIdentitySnapshotInclude,
  sourceIdentities: { orderBy: { sourceKey: "asc" } },
} satisfies Prisma.BannerInclude;

function globalBannerPickup(
  row: {
    selected: Review["bindings"][number];
    publicValues: BannerImportValues | null;
    familyId: string | null;
    rosterProposal: { featured: BannerImportPickup["roster"] } | null;
    issues: readonly string[];
  },
  review: Review,
): BannerImportPickup {
  return {
    sourceKey: row.selected.sourceKey,
    sourceUrl: review.sourceUrl,
    articleContentHash: review.expectedArticleContentHash,
    periodEvidenceHash: row.selected.sectionEvidenceHash,
    fields: row.selected.fields ?? bannerImportFields,
    values: row.publicValues,
    familyId: row.familyId,
    roster: row.rosterProposal?.featured ?? [],
    issues: row.issues,
    targetId: row.selected.targetId,
    counterpartSourceKey: row.selected.counterpartSourceKey,
    acknowledgeRemovedTargets: row.selected.acknowledgeRemovedTargets,
  };
}

type Database = Prisma.TransactionClient;
async function publicationPlan(
  tx: Database,
  article: Article,
  catalogue: GlobalSummonCatalogue,
  review: Review,
  policy: BannerImportPolicy = automaticBannerImportPolicy(),
) {
  if (!catalogue.size || catalogue.size > SERVANT_CATALOGUE_LIMITS.maxRecords)
    throw new Error("Global servant catalogue exceeds its limit.");
  const standalone = review.eventId === null;
  const event = review.eventId
    ? await tx.event.findUnique({
        where: { id: review.eventId },
        include: {
          curation: true,
          bannerCampaign: true,
          globalBaseline: true,
          dateOverlay: true,
          family: { include: { curation: true } },
        },
      })
    : null;
  const [stored, candidate, aliases, targets] = await Promise.all([
    tx.servant.findMany({
      select: {
        id: true,
        name: true,
        className: true,
        rarity: true,
        atlasNaAvailable: true,
      },
      orderBy: { id: "asc" },
      take: SERVANT_CATALOGUE_LIMITS.maxRecords + 1,
    }),
    review.campaignCandidateId
      ? tx.globalEventCandidate.findUnique({
          where: { id: review.campaignCandidateId },
        })
      : Promise.resolve(null),
    review.eventId
      ? tx.globalEventCandidate.findMany({
          where: {
            sourceKind: "GLOBAL_GAME_DATA",
            targetEventId: review.eventId,
          },
          distinct: ["sourceRecordId"],
          orderBy: [
            { sourceRecordId: "asc" },
            { retrievedAt: "desc" },
            { createdAt: "desc" },
            { id: "desc" },
          ],
          take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
        })
      : Promise.resolve([]),
    tx.banner.findMany({
      where: {
        OR: [
          { sourceKey: { in: review.bindings.map((row) => row.sourceKey) } },
          {
            sourceIdentities: {
              some: {
                OR: [
                  { sourceUrl: review.sourceUrl },
                  {
                    sourceKey: {
                      in: review.bindings.map((row) => row.sourceKey),
                    },
                  },
                ],
              },
            },
          },
          { sourceUrl: review.sourceUrl },
          ...(event?.familyId ? [{ familyId: event.familyId }] : []),
          {
            featured: {
              some: {
                servantId: {
                  in: [...catalogue.keys()],
                },
              },
            },
          },
        ],
      },
      include,
      orderBy: { id: "asc" },
      take: LIMITS.maxTargets + 1,
    }),
  ]);
  if (
    stored.length > SERVANT_CATALOGUE_LIMITS.maxRecords ||
    targets.length > LIMITS.maxTargets ||
    aliases.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords
  )
    throw new Error("Global banner publication inventory exceeds its limit.");
  const sections = resolveGlobalSummonServants(
    article.summonSections ?? [],
    bindGlobalSummonCatalogue(stored, catalogue),
  );
  const servantNames = new Map(stored.map(({ id, name }) => [id, name]));
  const names = [
    ...new Set(
      event
        ? aliases.flatMap((row) => {
            const name = verifiedAtlasAlias(row, event);
            return name ? [name] : [];
          })
        : [],
    ),
  ];
  const commonIssues = globalSummonFormatIssues(article);
  if (standalone) {
    if (article.relatedArticleUrls?.length)
      commonIssues.push("VERIFIED_GLOBAL_FAMILY_REQUIRED");
    const acceptedEvent = await tx.event.findFirst({
      where: {
        OR: [
          {
            globalBaseline: {
              is: {
                sourceUrl: {
                  in: [
                    article.sourceUrl,
                    ...(article.relatedArticleUrls ?? []),
                  ],
                },
              },
            },
          },
          {
            dateOverlay: {
              is: {
                sourceUrl: {
                  in: [
                    article.sourceUrl,
                    ...(article.relatedArticleUrls ?? []),
                  ],
                },
              },
            },
          },
        ],
      },
      select: { id: true },
    });
    if (
      acceptedEvent ||
      targets.some(
        (target) =>
          target.familyId &&
          (target.sourceUrl === article.sourceUrl ||
            target.sourceIdentities.some(
              (identity) => identity.sourceUrl === article.sourceUrl,
            )),
      )
    )
      commonIssues.push("EXISTING_EVENT_ASSOCIATION_REQUIRED");
  }
  if (
    article.sourceUrl !== review.sourceUrl ||
    article.contentHash !== `sha256:${review.expectedArticleContentHash}`
  )
    commonIssues.push("ARTICLE_EVIDENCE_CHANGED");
  if (
    article.issues.some((issue) => issue !== "UNEXTRACTED_DATE_CONTEXT") ||
    (article.unsupportedDateContexts.length &&
      !review.acknowledgeUnparsedContexts)
  )
    commonIssues.push("ARTICLE_REVIEW_REQUIRED");
  const overlay = event?.dateOverlay;
  const baseline = event?.globalBaseline;
  const campaignPeriod = campaignPeriodSchema.safeParse(candidate?.snapshot);
  const candidateWindowMatches =
    campaignPeriod.success &&
    candidate?.startsAt?.toISOString() === campaignPeriod.data.startsAt &&
    (candidate?.endsAt?.toISOString() ?? null) === campaignPeriod.data.endsAt &&
    event &&
    announcementEventTypes[campaignPeriod.data.kind]?.includes(event.type);
  const officialAnchor =
    event &&
    candidate?.sourceKind === "PUBLISHER_ANNOUNCEMENT" &&
    candidateWindowMatches &&
    ((overlay?.candidateId === candidate.id &&
      overlay.anchorEventId === event.id &&
      overlay.startStatus === "OFFICIAL" &&
      overlay.endStatus === "OFFICIAL" &&
      overlay.startsAt.toISOString() === campaignPeriod.data.startsAt &&
      (overlay.endsAt?.toISOString() ?? null) === campaignPeriod.data.endsAt) ||
      (baseline?.candidateId === candidate.id &&
        baseline.startsAt.toISOString() === campaignPeriod.data.startsAt &&
        (baseline.endsAt?.toISOString() ?? null) ===
          campaignPeriod.data.endsAt));
  const acceptedCampaignTitle = acceptedCampaignTitleSchema.safeParse(
    candidate?.snapshot,
  );
  const acceptedName =
    baseline && candidate?.id === baseline.candidateId
      ? baseline.name.trim()
      : officialAnchor &&
          campaignPeriod.success &&
          campaignPeriod.data.kind === "CAMPAIGN" &&
          acceptedCampaignTitle.success &&
          acceptedCampaignTitle.data.matching.targetEventId === event?.id
        ? acceptedCampaignTitle.data.articleName
            .replace(/^(?:\[[^\]]+\]\s*)+/u, "")
            .trim()
        : undefined;
  if (
    !standalone &&
    (!officialAnchor ||
      !event?.familyId ||
      eventIsHidden(event) ||
      (names.length !== 1 && !(names.length === 0 && acceptedName)) ||
      !candidate ||
      (candidate.sourceUrl !== article.sourceUrl &&
        !article.relatedArticleUrls?.includes(candidate.sourceUrl)))
  )
    commonIssues.push("VERIFIED_GLOBAL_FAMILY_REQUIRED");
  const existingKeys = [
    ...new Set(
      targets.flatMap((target) =>
        target.familyId === (event?.familyId ?? null)
          ? target.sourceIdentities.flatMap((identity) =>
              identity.sourceUrl === article.sourceUrl && identity.campaignKey
                ? [identity.campaignKey]
                : [],
            )
          : [],
      ),
    ),
  ];
  const campaignKey =
    review.campaign?.sourceKey ??
    event?.bannerCampaign?.sourceKey ??
    (existingKeys.length === 1
      ? existingKeys[0]!
      : review.eventId
        ? bannerEventCampaignKey(review.eventId)
        : `publisher:NA:campaign:${hash(article.sourceUrl)}`);
  const campaignName = names[0] ?? acceptedName ?? article.name;
  const rows = review.bindings.map((selected) => {
    const issues = [...commonIssues];
    const matched = sections.filter(
      (section) => section.evidenceHash === selected.sectionEvidenceHash,
    );
    const section = matched.length === 1 ? matched[0] : undefined;
    if (
      section?.rosterProposal.evidenceHash !== selected.rosterEvidenceHash ||
      section.rosterProposal.status === "HELD"
    )
      issues.push("ROSTER_EVIDENCE_CHANGED_OR_HELD");
    if (
      (selected.fields ?? bannerImportFields).includes("ROSTER") &&
      (!selected.completeRoster || !selected.standardRates)
    )
      issues.push("ROSTER_REVIEW_REQUIRED");
    const name = `${campaignName}: ${section?.rawServants.map((member) => member.name).join(" / ") ?? ""}`;
    const proposed =
      section?.startsAt && section.endsAt && (standalone || event?.familyId)
        ? {
            name,
            sourceKey: selected.sourceKey,
            sourceUrl: review.sourceUrl,
            startsAt: section.startsAt,
            endsAt: section.endsAt,
            timePrecision: "EXACT" as const,
            status: "OFFICIAL" as const,
            sourceSchedule: "NA" as const,
            servants: section.rosterProposal.featured.map((member) => {
              const identity = stored.find(
                (row) => row.id === member.servantId,
              )!;
              return {
                id: member.servantId,
                name: identity.name,
                class: identity.className,
                rarity: member.rarity,
                soloRateUp: member.soloRateUp,
              };
            }),
          }
        : null;
    const publicValues = proposed
      ? {
          name: proposed.name,
          sourceUrl: proposed.sourceUrl,
          startsAt: proposed.startsAt,
          endsAt: proposed.endsAt,
          startsAtPrecision: "EXACT" as const,
          endsAtPrecision: "EXACT" as const,
          status: "OFFICIAL" as const,
          sourceRegion: "NA",
          familyId: event?.familyId ?? null,
          featured: proposed.servants.map((member) => ({
            servantId: member.id,
            soloRateUp: member.soloRateUp,
          })),
        }
      : null;
    const publishedContentHash = hash(publicValues);
    if (
      !proposed ||
      !bannerDatasetSchema.safeParse({ banners: [proposed] }).success
    )
      issues.push("INVALID_PROPOSED_BANNER");
    const automaticTarget =
      policy.mode === "AUTOMATIC" && !selected.targetId
        ? matchAutomaticBannerTarget(
            {
              sourceKey: selected.sourceKey,
              familyId: event?.familyId ?? null,
              roster: section?.rosterProposal.featured ?? [],
              values: publicValues,
            },
            targets,
            servantNames,
          )
        : null;
    const selection = {
      ...selected,
      ...(automaticTarget
        ? {
            targetId: automaticTarget.id,
            counterpartSourceKey:
              automaticTarget.sourceRegion === "JP_PROJECTED"
                ? automaticTarget.sourcePublication?.sourceKey
                : undefined,
          }
        : {}),
    };
    const decision = planBannerPickupImport(
      {
        sourceKey: selected.sourceKey,
        sourceUrl: review.sourceUrl,
        articleContentHash: review.expectedArticleContentHash,
        periodEvidenceHash: selected.sectionEvidenceHash,
        fields: selected.fields ?? bannerImportFields,
        values: publicValues,
        familyId: event?.familyId ?? null,
        roster: section?.rosterProposal.featured ?? [],
        issues,
        targetId: selection.targetId,
        counterpartSourceKey: selection.counterpartSourceKey,
        acknowledgeRemovedTargets: selected.acknowledgeRemovedTargets,
      },
      targets,
      policy,
    );
    return {
      selected: selection,
      sourceSectionId: section?.sourceSectionId ?? null,
      rosterProposal: section?.rosterProposal ?? null,
      sourceIssues: issues,
      issues: decision.issues,
      status: decision.status,
      proposed,
      publicValues,
      publishedContentHash,
      candidateIds: decision.candidateIds,
      bannerId: decision.bannerId,
      familyId: event?.familyId ?? null,
    };
  });
  const aggregate = matchBannerAggregateAliases(
    {
      sourceKey: campaignKey,
      sourceRegion: "NA",
      name: campaignName,
      pickups: rows.map((row) =>
        globalBannerPickup({ ...row, issues: row.sourceIssues }, review),
      ),
    },
    targets,
    review.bindings.length === sections.length
      ? new Map([[review.sourceUrl, sections.length]])
      : new Map(),
  );
  if (aggregate.aliases.length || aggregate.issues.length) {
    const aliasIds = new Set(aggregate.aliases.map((alias) => alias.bannerId));
    const candidates = targets.filter((target) => !aliasIds.has(target.id));
    for (const row of rows) {
      const source = globalBannerPickup(
        { ...row, issues: [...row.sourceIssues, ...aggregate.issues] },
        review,
      );
      const target =
        policy.mode === "AUTOMATIC" && !source.targetId
          ? matchAutomaticBannerTarget(source, candidates, servantNames)
          : null;
      if (target) {
        source.targetId = target.id;
        source.counterpartSourceKey =
          target.sourceRegion === "JP_PROJECTED"
            ? target.sourcePublication?.sourceKey
            : undefined;
        row.selected = {
          ...row.selected,
          targetId: source.targetId,
          counterpartSourceKey: source.counterpartSourceKey,
        };
      }
      const decision = planBannerPickupImport(source, candidates, policy);
      row.issues = decision.issues;
      row.status = decision.status;
      row.candidateIds = decision.candidateIds;
      row.bannerId = decision.bannerId;
    }
  }
  const databaseFingerprint = hash({
    review,
    rows: rows.map((row) => ({
      sourceKey: row.selected.sourceKey,
      publicValues: row.publicValues,
      issues: row.issues,
    })),
    event: event
      ? {
          id: event.id,
          sourceKey: event.sourceKey,
          familyId: event.familyId,
          curation: event.curation,
          dateOverlay: overlay
            ? { ...overlay, retrievedAt: undefined, updatedAt: undefined }
            : null,
          baseline: baseline
            ? { ...baseline, retrievedAt: undefined, updatedAt: undefined }
            : null,
          familyCuration: event.family?.curation,
        }
      : null,
    candidate: candidate
      ? {
          id: candidate.id,
          contentHash: candidate.contentHash,
          assessmentHash: candidate.assessmentHash,
          sourceUrl: candidate.sourceUrl,
        }
      : null,
    targets,
  });
  return {
    rows,
    databaseFingerprint,
    campaignKey,
    aggregateAliases: aggregate.aliases,
    unsupportedDateContexts: article.unsupportedDateContexts,
    campaignName,
  };
}

function globalBannerCampaign(
  article: Article,
  review: Review,
  plan: Awaited<ReturnType<typeof publicationPlan>>,
) {
  const campaign: BannerImportCampaign = {
    sourceKey: plan.campaignKey,
    ...(review.eventId ? { eventId: review.eventId } : {}),
    sourceRegion: "NA",
    name: review.campaign?.name ?? plan.campaignName,
    pickups: plan.rows.map((row) => globalBannerPickup(row, review)),
    aggregateAliases: plan.aggregateAliases,
  };
  return campaign;
}

export async function prepareGlobalBannerCampaign(
  tx: Prisma.TransactionClient,
  article: Article,
  catalogue: GlobalSummonCatalogue,
  rawReview: unknown,
  policy: BannerImportPolicy,
) {
  const review = globalBannerReviewSchema.parse(rawReview);
  const plan = await publicationPlan(tx, article, catalogue, review, policy);
  return globalBannerCampaign(article, review, plan);
}

export async function previewGlobalBannerPublication(
  database: PrismaClient,
  article: Article,
  catalogue: GlobalSummonCatalogue,
  rawReview: unknown,
) {
  const review = globalBannerReviewSchema.parse(rawReview);
  return database.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const plan = await publicationPlan(tx, article, catalogue, review);
      return {
        scope: "GLOBAL_BANNER_PUBLICATION_PREVIEW" as const,
        databaseWrites: 0,
        ...plan,
      };
    },
    {
      isolationLevel: "RepeatableRead",
      timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
    },
  );
}

export async function publishGlobalBannerSources(
  database: PrismaClient,
  authorization: string | GlobalSourceAuthority,
  article: Article,
  catalogue: GlobalSummonCatalogue,
  rawAcceptance: unknown,
) {
  if (typeof authorization !== "string") {
    await requireSourceAuthority(database, authorization);
    if (automaticGlobalSummonIssues(article).length)
      throw new TRPCError({
        code: "CONFLICT",
        message: "Automatic Global pickup evidence requires review.",
      });
  }
  const { reason, expectedDatabaseFingerprint, ...review } =
    globalBannerAcceptanceSchema.parse(rawAcceptance);
  const initial = await previewGlobalBannerPublication(
    database,
    article,
    catalogue,
    review,
  );
  if (initial.rows.some((row) => row.status === "HELD"))
    throw new TRPCError({
      code: "CONFLICT",
      message: "Global banner source or target is held. Refresh the preview.",
    });
  const campaign = globalBannerCampaign(article, review, initial);
  const policy = automaticBannerImportPolicy();
  const preview = await previewBannerCampaignImport(database, campaign, policy);
  const result = await applyBannerCampaignImport(
    database,
    authorization,
    campaign,
    policy,
    { reason, expectedFingerprint: preview.fingerprint },
    {
      lockEvidence: async (tx) => {
        if (review.eventId)
          await tx.$queryRaw`SELECT "id" FROM "Event" WHERE "id"=${review.eventId} FOR UPDATE`;
      },
      validate: async (tx, unchanged) => {
        const checked = await publicationPlan(tx, article, catalogue, review);
        if (
          checked.rows.some((row) => row.status === "HELD") ||
          (unchanged
            ? checked.rows.some((row) => row.status !== "UNCHANGED")
            : checked.databaseFingerprint !== expectedDatabaseFingerprint ||
              checked.databaseFingerprint !== initial.databaseFingerprint)
        )
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "Global banner evidence or database state changed. Refresh the preview.",
          });
      },
      audit: (sourceKey) => {
        const row = initial.rows.find(
          (row) => row.selected.sourceKey === sourceKey,
        )!;
        return {
          after: JSON.parse(
            JSON.stringify({
              sourceKey,
              values: row.publicValues,
              articleContentHash: review.expectedArticleContentHash,
              sectionEvidenceHash: row.selected.sectionEvidenceHash,
              rosterEvidenceHash: row.selected.rosterEvidenceHash,
              completeRoster: true,
              standardRates: true,
              ...(typeof authorization !== "string"
                ? { automaticPolicyRevision: LIMITS.automaticPolicyRevision }
                : {}),
              databaseFingerprint: initial.databaseFingerprint,
            }),
          ) as Prisma.InputJsonValue,
        };
      },
    },
  );
  return {
    created: result.created,
    adopted: result.adopted,
    updated: result.updated,
    unchanged: result.unchanged,
  };
}
