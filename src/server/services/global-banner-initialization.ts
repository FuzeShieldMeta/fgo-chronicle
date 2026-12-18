import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import type { PrismaClient } from "../../../generated/prisma";
import {
  GLOBAL_ANNOUNCEMENT_BACKFILL_LIMITS,
  GLOBAL_BANNER_PUBLICATION_LIMITS,
  GLOBAL_SOURCE_LIMITS,
  SERVANT_CATALOGUE_LIMITS,
} from "~/shared/global-reconciliation-config";
import { isImportTransactionConflict } from "./import-progress";
import {
  requireSourceAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";
import {
  previewGlobalBannerPublication,
  publishGlobalBannerSources,
} from "./global-banner-publication";
import {
  automaticGlobalSummonIssues,
  bindGlobalSummonCatalogue,
  isGlobalSummonNotice,
  resolveGlobalSummonServants,
  type GlobalSummonCatalogue,
} from "./global-summon-servants";
import {
  isGlobalUtilityArticleUrl,
  type parsePublisherAnnouncement,
} from "./global-announcement-parser";

function publisherUrlSlug(pathname: string) {
  const match = /^\/(\d{4})\/(?:\d{4}_)?([A-Za-z0-9_-]+)\/$/u.exec(pathname);
  return match ? { year: match[1]!, slug: match[2]! } : null;
}

export function matchesCampaignSlugPrefix(
  articleUrl: string,
  candidateUrl: string,
) {
  if (articleUrl === candidateUrl) return true;
  const articlePath = new URL(articleUrl).pathname;
  const candidatePath = new URL(candidateUrl).pathname;
  if (
    candidatePath.endsWith("/") &&
    articlePath.startsWith(`${candidatePath.slice(0, -1)}_`)
  )
    return true;
  const articleSlug = publisherUrlSlug(articlePath);
  const candidateSlug = publisherUrlSlug(candidatePath);
  return Boolean(
    candidateSlug &&
    articleSlug?.year === candidateSlug.year &&
    articleSlug.slug.startsWith(`${candidateSlug.slug}_`),
  );
}

type Article = ReturnType<typeof parsePublisherAnnouncement>;
export type GlobalBannerInitializationReport = {
  examined: number;
  created: number;
  adopted: number;
  updated: number;
  unchanged: number;
  wouldCreate: number;
  wouldChange: number;
  held: { sourceUrl: string; sectionId: string | null; issues: string[] }[];
  failures: number;
};

export async function initializeGlobalBannerSources(
  database: PrismaClient,
  authority: GlobalSourceAuthority,
  articles: readonly Article[],
  catalogue: GlobalSummonCatalogue | undefined,
  options: { dryRun?: boolean; allowPublication?: boolean } = {},
): Promise<GlobalBannerInitializationReport> {
  await requireSourceAuthority(database, authority);
  if (articles.length > GLOBAL_ANNOUNCEMENT_BACKFILL_LIMITS.maxArticles)
    throw new Error("Automatic Global banner article limit exceeded.");
  const result: GlobalBannerInitializationReport = {
    examined: 0,
    created: 0,
    adopted: 0,
    updated: 0,
    unchanged: 0,
    wouldCreate: 0,
    wouldChange: 0,
    held: [],
    failures: 0,
  };
  for (const article of articles) {
    if (!isGlobalSummonNotice(article)) continue;
    const sections = article.summonSections ?? [];
    result.examined += sections.length || 1;
    const hold = (issues: string[]) => {
      for (const section of sections.length ? sections : [null])
        result.held.push({
          sourceUrl: article.sourceUrl,
          sectionId: section?.sourceSectionId ?? null,
          issues,
        });
    };
    const issues = automaticGlobalSummonIssues(article);
    if (options.allowPublication === false)
      issues.push("GLOBAL_PUBLICATION_DISABLED");
    if (!catalogue?.size) issues.push("CANONICAL_CATALOGUE_REQUIRED");
    if (sections.length > GLOBAL_BANNER_PUBLICATION_LIMITS.maxBindings)
      issues.push("PICKUP_BINDING_LIMIT_EXCEEDED");
    if (issues.length || !catalogue) {
      hold(issues);
      continue;
    }
    for (let attempt = 1; ; attempt++) {
      try {
        const preparation = await database.$transaction(
          async (tx) => {
            await tx.$executeRaw`SET TRANSACTION READ ONLY`;
            const relatedCampaignUrls = (
              article.relatedArticleUrls ?? []
            ).filter((url) => !isGlobalUtilityArticleUrl(url));
            const candidateUrls = [article.sourceUrl, ...relatedCampaignUrls];
            const candidates = await tx.globalEventCandidate.findMany({
              where: {
                sourceKind: "PUBLISHER_ANNOUNCEMENT",
                sourceUrl: {
                  in: candidateUrls,
                },
              },
              select: { id: true, sourceUrl: true },
              take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
            });
            if (candidates.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords)
              throw new Error("Global family candidate limit exceeded.");
            const candidateUrlById = new Map(
              candidates.map((row) => [row.id, row.sourceUrl]),
            );
            const ids = candidates.map((row) => row.id);
            const events = await tx.event.findMany({
              where: {
                OR: [
                  ...(ids.length
                    ? [
                        { dateOverlay: { is: { candidateId: { in: ids } } } },
                        {
                          globalBaseline: { is: { candidateId: { in: ids } } },
                        },
                      ]
                    : []),
                  {
                    status: "OFFICIAL",
                    familyId: { not: null },
                    sourceUrl: { in: candidateUrls },
                  },
                ],
              },
              select: {
                id: true,
                status: true,
                familyId: true,
                sourceUrl: true,
                curation: { select: { active: true, hidden: true } },
                dateOverlay: { select: { candidateId: true } },
                globalBaseline: { select: { candidateId: true } },
              },
              take: GLOBAL_SOURCE_LIMITS.maxBatchRecords + 1,
            });
            if (events.length > GLOBAL_SOURCE_LIMITS.maxBatchRecords)
              throw new Error("Global family target limit exceeded.");
            const anchors = events.flatMap<{
              eventId: string;
              candidateId: string | null;
              sourceUrl: string;
            }>((event) => {
              const matchedCandidateIds = [
                ...new Set(
                  [
                    event.dateOverlay?.candidateId,
                    event.globalBaseline?.candidateId,
                  ].filter(
                    (id): id is string => Boolean(id) && ids.includes(id!),
                  ),
                ),
              ];
              if (matchedCandidateIds.length) {
                return matchedCandidateIds.map((candidateId) => ({
                  eventId: event.id,
                  candidateId,
                  sourceUrl: candidateUrlById.get(candidateId)!,
                }));
              }
              if (
                event.status === "OFFICIAL" &&
                !(event.curation?.active && event.curation.hidden) &&
                event.familyId &&
                event.sourceUrl &&
                candidateUrls.includes(event.sourceUrl)
              ) {
                return [
                  {
                    eventId: event.id,
                    candidateId: null,
                    sourceUrl: event.sourceUrl,
                  },
                ];
              }
              return [];
            });
            let anchor = anchors[0] ?? null;
            if (anchors.length > 1) {
              const slugMatched = anchors.filter((candidate) =>
                matchesCampaignSlugPrefix(
                  article.sourceUrl,
                  candidate.sourceUrl,
                ),
              );
              if (slugMatched.length !== 1) return null;
              anchor = slugMatched[0]!;
            }
            if (!anchor && relatedCampaignUrls.length) return null;
            const stored = await tx.servant.findMany({
              select: {
                id: true,
                name: true,
                className: true,
                rarity: true,
                atlasNaAvailable: true,
              },
              orderBy: { id: "asc" },
              take: SERVANT_CATALOGUE_LIMITS.maxRecords + 1,
            });
            const resolved = resolveGlobalSummonServants(
              sections,
              bindGlobalSummonCatalogue(stored, catalogue),
            );
            const identities = await tx.bannerSourceIdentity.findMany({
              where: { sourceUrl: article.sourceUrl },
              select: { sourceKey: true, periodEvidenceHash: true },
              take: GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets + 1,
            });
            if (identities.length > GLOBAL_BANNER_PUBLICATION_LIMITS.maxTargets)
              throw new Error("Global identity limit exceeded.");
            if (
              resolved.some(
                (section) =>
                  identities.filter(
                    (identity) =>
                      identity.periodEvidenceHash === section.evidenceHash,
                  ).length > 1,
              )
            )
              return { issues: ["AMBIGUOUS_REGISTERED_PICKUP"] };
            const bindings = resolved.map((section) => {
              const existing = identities.filter(
                (identity) =>
                  identity.periodEvidenceHash === section.evidenceHash,
              );
              const key = createHash("sha256")
                .update(
                  `${article.sourceUrl}\0${section.sourceSectionId ?? "single-pickup"}`,
                )
                .digest("hex");
              return {
                sourceKey:
                  existing[0]?.sourceKey ??
                  `publisher:NA:pickup:${section.sourceSectionId ? "auto" : "single"}-${key}`,
                sectionEvidenceHash: section.evidenceHash,
                rosterEvidenceHash: section.rosterProposal.evidenceHash,
                completeRoster: true,
                standardRates: true,
              };
            });
            return {
              version: 1 as const,
              sourceUrl: article.sourceUrl,
              expectedArticleContentHash: article.contentHash.replace(
                /^sha256:/u,
                "",
              ),
              eventId: anchor?.eventId ?? null,
              campaignCandidateId: anchor?.candidateId ?? null,
              acknowledgeUnparsedContexts: true,
              bindings,
            };
          },
          {
            isolationLevel: "RepeatableRead",
            timeout: GLOBAL_SOURCE_LIMITS.transactionTimeoutMs,
          },
        );
        if (!preparation) {
          hold(["UNIQUE_ACCEPTED_GLOBAL_FAMILY_REQUIRED"]);
          break;
        }
        if (preparation.issues) {
          hold(preparation.issues);
          break;
        }
        const preview = await previewGlobalBannerPublication(
          database,
          article,
          catalogue,
          preparation,
          { allowReviewedMode: false },
        );
        const held = preview.rows.filter((row) => row.status === "HELD");
        if (held.length) {
          hold([...new Set(held.flatMap((row) => row.issues))]);
          break;
        }
        if (options.dryRun) {
          result.wouldCreate += preview.rows.filter(
            (row) => row.status === "READY_TO_CREATE",
          ).length;
          result.wouldChange += preview.rows.filter(
            (row) =>
              row.status === "READY_TO_ADOPT" ||
              row.status === "READY_TO_UPDATE",
          ).length;
          result.unchanged += preview.rows.filter(
            (row) => row.status === "UNCHANGED",
          ).length;
        } else {
          const published = await publishGlobalBannerSources(
            database,
            authority,
            article,
            catalogue,
            {
              ...preparation,
              expectedDatabaseFingerprint: preview.databaseFingerprint,
              reason:
                "Imported explicit ordinary NA pickups with verified campaign provenance.",
            },
          );
          result.created += published.created;
          result.adopted += published.adopted;
          result.updated += published.updated;
          result.unchanged += published.unchanged;
        }
        break;
      } catch (error) {
        if (
          (isImportTransactionConflict(error) ||
            (error instanceof TRPCError && error.code === "CONFLICT")) &&
          attempt < GLOBAL_SOURCE_LIMITS.transactionAttempts
        ) {
          await new Promise((resolve) =>
            setTimeout(
              resolve,
              GLOBAL_SOURCE_LIMITS.transactionRetryDelayMs * attempt,
            ),
          );
          continue;
        }
        result.failures++;
        hold(["GLOBAL_BANNER_PUBLICATION_FAILED"]);
        break;
      }
    }
  }
  return result;
}
