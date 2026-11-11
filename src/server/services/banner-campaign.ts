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
    sourceUrl: string;
    articleContentHash: string;
  }[];
  _count?: { summonLineups: number };
};

export function verifiedBannerCampaign(banner: CampaignEvidence) {
  const publication = banner.sourcePublication;
  const dates = banner.dateOverlay ?? banner;
  if (
    !banner.family ||
    banner.sourceRegion !== "NA" ||
    !banner.sourceUrl ||
    !publication ||
    dates.startsAtPrecision !== "EXACT" ||
    !dates.endsAt ||
    dates.endsAtPrecision !== "EXACT" ||
    !["NAME", "SOURCE", "TIMING", "ROSTER"].every((field) =>
      publication.ownedFields.includes(field),
    ) ||
    banner._count?.summonLineups !== 0
  )
    return null;

  const identity = banner.sourceIdentities?.find(
    (identity) =>
      identity.sourceKey === publication.sourceKey &&
      identity.articleContentHash === publication.articleContentHash &&
      identity.sourceUrl === banner.sourceUrl,
  );
  if (!identity) return null;
  try {
    const sourceUrl = publisherArticleUrl(identity.sourceUrl);
    return sourceUrl === identity.sourceUrl
      ? `campaign:${banner.family.id}:${sourceUrl}`
      : null;
  } catch {
    return null;
  }
}
