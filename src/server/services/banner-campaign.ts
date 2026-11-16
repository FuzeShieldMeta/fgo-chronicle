import { createHash } from "node:crypto";
import { z } from "zod";
import { GLOBAL_BANNER_PUBLICATION_LIMITS } from "~/shared/global-reconciliation-config";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import { publisherArticleUrl } from "./global-announcement-parser";
type CampaignEvidence = {
  family: { id: string } | null;
  sourceRegion: string;
  sourceUrl: string | null;
  startsAtPrecision: "EXACT" | "DATE_ONLY";
  endsAt: Date | null;
  endsAtPrecision: "EXACT" | "DATE_ONLY" | null;
  dateOverlay?: {
    startsAtPrecision: "EXACT" | "DATE_ONLY";
    endsAt: Date | null;
    endsAtPrecision: "EXACT" | "DATE_ONLY" | null;
  } | null;
  sourcePublication?: {
    sourceKey: string;
    ownedFields: string[];
    articleContentHash: string;
  } | null;
  sourceIdentities?: {
    sourceKey: string;
    campaignKey?: string | null;
    sourceUrl: string;
    articleContentHash: string;
  }[];
  _count?: { summonLineups: number };
};

export function verifiedBannerCampaign(banner: CampaignEvidence) {
  if (banner._count?.summonLineups !== 0) return null;
  const publication = banner.sourcePublication;
  if (!publication) {
    const keys = new Set(
      banner.sourceIdentities?.flatMap((identity) =>
        identity.campaignKey ? [identity.campaignKey] : [],
      ) ?? [],
    );
    return keys.size === 1 ? [...keys][0]! : null;
  }
  const dates = banner.dateOverlay ?? banner;
  const identity = banner.sourceIdentities?.find(
    (identity) =>
      identity.sourceKey === publication.sourceKey &&
      identity.sourceUrl === banner.sourceUrl,
  );
  if (!identity) return null;
  if (identity.campaignKey) return identity.campaignKey;
  if (
    !banner.family ||
    banner.sourceRegion !== "NA" ||
    identity.articleContentHash !== publication.articleContentHash ||
    dates.startsAtPrecision !== "EXACT" ||
    !dates.endsAt ||
    dates.endsAtPrecision !== "EXACT" ||
    !["NAME", "SOURCE", "TIMING", "ROSTER"].every((field) =>
      publication.ownedFields.includes(field),
    )
  )
    return null;

  try {
    const sourceUrl = publisherArticleUrl(identity.sourceUrl);
    return sourceUrl === identity.sourceUrl
      ? `campaign:${banner.family.id}:${sourceUrl}`
      : null;
  } catch {
    return null;
  }
}

export const bannerCampaignKeySchema = z
  .string()
  .min(1)
  .max(GLOBAL_BANNER_PUBLICATION_LIMITS.maxIdentifierCharacters)
  .regex(
    /^(?:publisher:(?:JP|NA):campaign:[a-z0-9][a-z0-9_-]*|campaign:event:[a-f0-9]{64})$/u,
  );

type Report = Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
export function bannerEventCampaignKey(eventId: string) {
  return `campaign:event:${createHash("sha256").update(eventId).digest("hex")}`;
}

export function jpBannerOccurrences(reports: readonly Report[]) {
  const notices = new Map<
    string,
    NonNullable<Report["articles"][number]["inspection"]>
  >();
  for (const report of reports) {
    if (report.status !== "succeeded" || report.articleFailures.length)
      throw Error("Campaign source collection is incomplete.");
    for (const article of report.articles) {
      if (!article.inspection) continue;
      const previous = notices.get(article.url);
      if (previous && previous.contentHash !== article.inspection.contentHash)
        throw Error("Conflicting campaign source copies.");
      notices.set(article.url, article.inspection);
    }
  }
  const roots = [...notices.values()].filter(
    (notice) =>
      !notice.reasons.some((reason) => reason !== "IMAGE_REFERENCE_LIMIT") &&
      !(notice.title ?? "").includes("召喚"),
  );
  return [...notices.values()]
    .filter((notice) => (notice.title ?? "").includes("召喚"))
    .map((notice) => {
      const parents = roots.filter(
        (parent) =>
          parent.linkedArticles.includes(notice.url) &&
          notice.linkedArticles.includes(parent.url),
      );
      // Equivalent event/campaign notices must reference the same summon set.
      const signatures = new Set(
        parents.map((parent) =>
          parent.linkedArticles
            .filter((url) => !roots.some((root) => root.url === url))
            .sort()
            .join("\n"),
        ),
      );
      return {
        article: notice,
        parentUrls: parents.map((parent) => parent.url).sort(),
        sourceUrl:
          parents.length && signatures.size === 1
            ? parents.map((parent) => parent.url).sort()[0]!
            : parents.length
              ? null
              : notice.url,
        issues: signatures.size > 1 ? ["CAMPAIGN_PARENT_AMBIGUOUS"] : [],
      };
    });
}
