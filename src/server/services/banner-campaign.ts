import { sha256Json, sha256Text } from "./evidence-hash";
import { z } from "zod";
import { GLOBAL_BANNER_PUBLICATION_LIMITS } from "~/shared/global-reconciliation-config";
import type { inventoryJpBannerAnnouncements } from "./jp-banner-inventory";
import { publisherArticleUrl } from "./global-announcement-parser";
import { normaliseBannerTitle } from "./banner-family-association";
import { jpServantClass } from "./servant-name-lookup";
import { servantClassLabel } from "~/shared/servant-class.mjs";
import { isJpBannerPickupUrl } from "./jp-banner-source-url";
import { UNKNOWN_RARITY_RANK } from "~/shared/featured-servants";
import { projectedScheduleTitle } from "~/shared/schedule-display-title";

const japaneseScript =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

function usesEnglishLabel(value: string) {
  return /[A-Za-z]/u.test(value) && !japaneseScript.test(value);
}

export function preferEnglishCampaignName(
  name: string | undefined,
  english: string | undefined,
) {
  return english &&
    usesEnglishLabel(english) &&
    (!name || japaneseScript.test(name))
    ? english
    : name;
}

function publisherTitleStem(value: string) {
  return value
    .normalize("NFKC")
    .replace(/^(?:【[^】]+】\s*)+/u, "")
    .replace(/[^\p{L}\p{N}]/gu, "")
    .toLowerCase();
}

export function publisherCampaignTitleMatchesPickup(
  campaign: string,
  pickup: string,
) {
  const campaignStem = publisherTitleStem(campaign)
    .replace(/(?:キャンペーン)?開催$/u, "")
    .replace(/キャンペーン$/u, "")
    .replace(/開幕直前$/u, "");
  const pickupStem = publisherTitleStem(pickup)
    .replace(/(?:ピックアップ)?召喚$/u, "")
    .replace(/キャンペーン$/u, "");
  return Boolean(campaignStem && campaignStem === pickupStem);
}

export function pickupIntroducesPublisherEvent(
  eventTitle: string,
  blocks: readonly string[],
) {
  const event = publisherTitleStem(eventTitle).replace(/開幕$/u, "");
  return Boolean(
    event &&
    blocks.some((block) => {
      const claim =
        /^期間限定イベント\s*「([^「」]+)」の開幕を記念して、/u.exec(block);
      return claim && publisherTitleStem(claim[1]!) === event;
    }),
  );
}

export function pickupMatchesPublisherCampaign(
  campaignTitle: string,
  pickupTitle: string | null | undefined,
  blocks: readonly string[],
) {
  if (!campaignTitle.normalize("NFKC").includes("キャンペーン")) return false;
  const campaignStem = publisherTitleStem(campaignTitle).replace(
    /(?:開催|開幕)$/u,
    "",
  );
  if (!campaignStem) return false;
  if (
    pickupTitle &&
    publisherCampaignTitleMatchesPickup(campaignTitle, pickupTitle)
  )
    return true;
  for (const block of blocks) {
    const normalizedBlock = block.normalize("NFKC").trim();
    const match =
      /^(?:期間限定\s*)?(?:『([^』]+)』|「([^「」]+)」)の(?:開催|開幕)を記念して/u.exec(
        normalizedBlock,
      );
    const claim = match?.[1] ?? match?.[2];
    if (!claim) continue;
    const claimStem = publisherTitleStem(claim);
    if (
      claimStem.length >= 6 &&
      (claimStem === campaignStem || campaignStem.includes(claimStem))
    )
      return true;
  }
  if (pickupTitle) {
    const normalizedTitle = pickupTitle.normalize("NFKC");
    for (const [, quoted] of normalizedTitle.matchAll(/「([^「」]+)」/gu)) {
      const quotedStem = publisherTitleStem(quoted!);
      if (quotedStem.length >= 6 && campaignStem.includes(quotedStem))
        return true;
    }
    const anniversary = /(\d+)thanniversary/u.exec(campaignStem);
    if (anniversary && normalizedTitle.includes(`${anniversary[1]}周年`))
      return true;
  }
  return false;
}

export function weeklyJpCampaignLabel(title: string | undefined) {
  if (!title) return title;
  const match =
    /^(?:【期間限定】)?[「『]?【週替(?:わ)?り】([ァ-ヺー]+(?:[&・][ァ-ヺー]+)*)ピックアップ(\d*)召喚[」』]?!?$/u.exec(
      title.normalize("NFKC").replace(/\s+/gu, ""),
    );
  if (!match) return title;
  const classes = match[1]!.split(/[&・]/u).map(jpServantClass);
  if (classes.some((className) => !className)) return title;
  const label = classes
    .map((className) => servantClassLabel(className!))
    .join(" & ");
  const number = match[2];
  return `${label} Weekly Summoning Campaign${number ? ` ${number}` : ""}`;
}

export function publicBannerLabel(
  banner: {
    name: string;
    status: string;
    sourceRegion: string;
    sourceUrl: string | null;
    startsAt?: Date;
    sourceStartsAt?: Date | null;
    campaignName?: string | null;
  },
  servants: readonly { id?: number; name: string; rarity: number | null }[],
) {
  if (!japaneseScript.test(banner.name)) {
    return projectedScheduleTitle(banner.name, banner);
  }
  if (
    banner.status !== "PROJECTED" ||
    !["JP", "JP_PROJECTED"].includes(banner.sourceRegion)
  ) {
    return projectedScheduleTitle(banner.name, banner);
  }

  const hasEnglishServants =
    servants.length > 0 && servants.every(({ name }) => usesEnglishLabel(name));
  const englishServantList = hasEnglishServants
    ? [...servants]
        .sort(
          (a, b) =>
            (b.rarity ?? UNKNOWN_RARITY_RANK) -
              (a.rarity ?? UNKNOWN_RARITY_RANK) ||
            (a.id !== undefined && b.id !== undefined
              ? a.id - b.id
              : a.name.localeCompare(b.name, "en")),
        )
        .map(({ name }) => name)
        .join(" / ")
    : "";

  const colonIndex = banner.name.search(/[:：]/u);
  if (colonIndex > 0) {
    const prefix = banner.name.slice(0, colonIndex).trim();
    const suffix = banner.name.slice(colonIndex + 1).trim();
    if (
      prefix &&
      !japaneseScript.test(prefix) &&
      japaneseScript.test(suffix) &&
      englishServantList
    ) {
      return `${projectedScheduleTitle(prefix, banner)}: ${englishServantList}`;
    }
  }

  const campaignName = banner.campaignName?.trim();
  if (campaignName && !japaneseScript.test(campaignName)) {
    const shiftedCampaign = projectedScheduleTitle(campaignName, banner);
    return englishServantList
      ? `${shiftedCampaign}: ${englishServantList}`
      : shiftedCampaign;
  }

  const cleanedTitle = banner.name
    .replace(/^(?:【[^】]+】\s*)+/u, "")
    .replace(/[『』「」！!]/gu, "")
    .trim();
  const grandDuelMatch =
    /冠位戴冠戦[:：]\s*([A-Za-z0-9\s]+).*?ピックアップ召喚/u.exec(cleanedTitle);
  if (grandDuelMatch?.[1]) {
    const grandDuelTitle = `Grand Duel: ${grandDuelMatch[1].trim()} Pickup Summon`;
    return englishServantList
      ? `${grandDuelTitle}: ${englishServantList}`
      : grandDuelTitle;
  }

  if (
    englishServantList &&
    banner.sourceUrl &&
    isJpBannerPickupUrl(banner.sourceUrl)
  ) {
    return englishServantList;
  }

  return projectedScheduleTitle(banner.name, banner);
}

export function numberedBannerSeries(banner: {
  name: string;
  family: { id: string } | null;
  sourceRegion: string;
  status: string;
  _count: { summonLineups: number };
}) {
  if (
    !banner.family ||
    banner.sourceRegion !== "JP_PROJECTED" ||
    banner.status !== "PROJECTED" ||
    banner._count.summonLineups
  )
    return null;
  const label = /^(.*?)\s+Banner\s+(\d+)(?:\s*\((EN|JP)\))?$/iu.exec(
    banner.name,
  );
  if (!label) return null;
  const name = label[1]!.trim();
  const stem = normaliseBannerTitle(name);
  if (
    !stem ||
    /\b(?:fp|friend point|pre release|backup|paid|guaranteed|lucky bag)\b/u.test(
      stem,
    )
  )
    return null;
  const number = Number(label[2]);
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return {
    name,
    number,
    key: JSON.stringify([
      banner.family.id,
      stem,
      label[3]?.toUpperCase() ?? "",
    ]),
  };
}

export function numberedBannerOccurrences<
  T extends Parameters<typeof numberedBannerSeries>[0] & {
    id: string;
    startsAt: Date;
    endsAt: Date | null;
  },
>(banners: readonly T[], verifiedKeys: ReadonlyMap<string, string>) {
  const bySeries = new Map<
    string,
    {
      banner: T;
      series: NonNullable<ReturnType<typeof numberedBannerSeries>>;
      start: string;
      end: string;
    }[]
  >();
  for (const banner of banners) {
    const series = numberedBannerSeries(banner);
    if (!series || !banner.endsAt) continue;
    const start = banner.startsAt.toISOString().slice(0, 10);
    const end = banner.endsAt.toISOString().slice(0, 10);
    if (end < start) continue;
    const members = bySeries.get(series.key) ?? [];
    members.push({ banner, series, start, end });
    bySeries.set(series.key, members);
  }
  const groups = new Map<string, { key: string; name: string }>();
  for (const members of bySeries.values()) {
    members.sort((a, b) => a.start.localeCompare(b.start));
    for (let i = 0; i < members.length;) {
      const first = members[i++]!;
      const occurrence = [first];
      let end = first.end;
      while (i < members.length && members[i]!.start <= end) {
        const member = members[i++]!;
        occurrence.push(member);
        if (member.end > end) end = member.end;
      }
      const keys = new Set(
        occurrence.flatMap(({ banner }) => {
          const key = verifiedKeys.get(banner.id);
          return key ? [key] : [];
        }),
      );
      if (
        occurrence.length < 2 ||
        keys.size > 1 ||
        new Set(occurrence.map(({ series }) => series.number)).size !==
          occurrence.length
      )
        continue;
      const key =
        [...keys][0] ??
        `campaign:legacy:${sha256Json([first.series.key, first.start])}`;
      for (const { banner } of occurrence)
        groups.set(banner.id, { key, name: first.series.name });
    }
  }
  return groups;
}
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
  summonLineups?: readonly { sourceKey: string }[];
};

export function verifiedBannerCampaign(banner: CampaignEvidence) {
  const publication = banner.sourcePublication;
  if (!publication) {
    if (banner._count?.summonLineups !== 0) return null;
    const keys = new Set(
      banner.sourceIdentities?.flatMap((identity) =>
        identity.campaignKey ? [identity.campaignKey] : [],
      ) ?? [],
    );
    return keys.size === 1 ? [...keys][0]! : null;
  }
  const dates = banner.dateOverlay ?? banner;
  const publicationIdentity = banner.sourceIdentities?.find(
    (identity) => identity.sourceKey === publication.sourceKey,
  );
  if (!publicationIdentity) return null;
  const urlMatches = publicationIdentity.sourceUrl === banner.sourceUrl;
  const promotedOfficialNaUrl = (() => {
    if (urlMatches || banner.sourceRegion !== "NA" || !banner.sourceUrl)
      return false;
    try {
      return publisherArticleUrl(banner.sourceUrl) === banner.sourceUrl;
    } catch {
      return false;
    }
  })();
  if (!urlMatches && !promotedOfficialNaUrl) return null;
  if (banner._count?.summonLineups !== 0) {
    if (!urlMatches) return null;
    const lineups = banner.summonLineups;
    return !banner.dateOverlay &&
      lineups &&
      lineups.length > 1 &&
      lineups.every(({ sourceKey }) =>
        sourceKey.startsWith(`${publication.sourceKey}:window:`),
      )
      ? (publicationIdentity.campaignKey ?? null)
      : null;
  }
  if (publicationIdentity.campaignKey) return publicationIdentity.campaignKey;
  if (!urlMatches) return null;
  const identity = publicationIdentity;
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
type JpNotice = NonNullable<Report["articles"][number]["inspection"]>;
export function bannerEventCampaignKey(eventId: string) {
  return `campaign:event:${sha256Text(eventId)}`;
}

export function jpBannerOccurrences(reports: readonly Report[]) {
  const notices = new Map<string, JpNotice>();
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
  const isPickupDetail = (notice: JpNotice) =>
    notice.kind === "SUMMON_CONTENT" &&
    /クラスのピックアップ内容をご紹介[！!。]?$/u.test(notice.title ?? "");
  const roots = [...notices.values()].filter(
    (notice) =>
      !notice.reasons.some((reason) => reason !== "IMAGE_REFERENCE_LIMIT") &&
      !(notice.title ?? "").includes("召喚") &&
      !isPickupDetail(notice),
  );
  return [...notices.values()]
    .filter(
      (notice) =>
        (notice.title ?? "").includes("召喚") || isPickupDetail(notice),
    )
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
