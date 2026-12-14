const japaneseScript =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const JST_OFFSET_MS = 9 * 60 * 60 * 1_000;
const STANDALONE_YEAR_PATTERN = /(?<![\d\-–—~])(20\d{2})(?![\d\-–—~])/gu;

export function hasJapaneseScheduleTitle(title: string) {
  return japaneseScript.test(title);
}

function jstYear(date: Date): number {
  return new Date(date.getTime() + JST_OFFSET_MS).getUTCFullYear();
}

export function projectedScheduleTitle(
  title: string,
  entry: {
    status: string;
    sourceRegion: string;
    startsAt?: Date;
    sourceStartsAt?: Date | null;
  },
) {
  if (
    entry.status !== "PROJECTED" ||
    !["JP", "JP_PROJECTED"].includes(entry.sourceRegion) ||
    !entry.startsAt
  ) {
    return title;
  }

  const projectedYear = jstYear(entry.startsAt);
  const sourceDate = entry.sourceStartsAt ?? entry.startsAt;
  const sourceJst = new Date(sourceDate.getTime() + JST_OFFSET_MS);
  const sourceYear = entry.sourceStartsAt
    ? sourceJst.getUTCFullYear()
    : projectedYear - 2;
  const sourceMonth = sourceJst.getUTCMonth();
  const yearOffset = projectedYear - sourceYear;
  if (yearOffset <= 0) return title;

  return title.replace(STANDALONE_YEAR_PATTERN, (match, yearText: string) => {
    const year = Number(yearText);
    if (
      year === sourceYear ||
      (sourceMonth === 11 && year === sourceYear + 1)
    ) {
      return String(year + yearOffset);
    }
    return match;
  });
}

function normaliseBannerSegment(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[:：,;\-–—/\s]+/gu, " ")
    .trim();
}

export function cleanBannerTitle(title: string) {
  const trimmed = title
    .trim()
    .replace(/[:：,;\-–—/\s]+$/u, "")
    .trim();
  if (!trimmed) return "";

  const segments = trimmed
    .split(/\s*[:：]\s*/u)
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length < 2) return trimmed;

  const deduped: string[] = [];
  for (const segment of segments) {
    const prev = deduped.at(-1);
    if (!prev) {
      deduped.push(segment);
      continue;
    }
    const prevNorm = normaliseBannerSegment(prev);
    const currNorm = normaliseBannerSegment(segment);
    if (!currNorm || prevNorm === currNorm || prevNorm.startsWith(currNorm)) {
      continue;
    }
    if (currNorm.startsWith(prevNorm)) {
      deduped[deduped.length - 1] = segment;
      continue;
    }
    deduped.push(segment);
  }
  return deduped.join(": ").replace(/[:：,;\-–—/\s]+$/u, "");
}

export function composeBannerTitle(
  banner: { name: string; campaignName?: string | null } | null,
) {
  if (!banner) return null;
  const cleanedName = cleanBannerTitle(banner.name);
  if (!banner.campaignName) return cleanedName;
  const cleanedCampaign = cleanBannerTitle(banner.campaignName);
  const nameNorm = normaliseBannerSegment(cleanedName);
  const campaignNorm = normaliseBannerSegment(cleanedCampaign);
  if (
    cleanedCampaign &&
    !/[:：]/u.test(cleanedName) &&
    !nameNorm.includes(campaignNorm) &&
    !campaignNorm.startsWith(nameNorm)
  ) {
    return cleanBannerTitle(`${cleanedCampaign}: ${cleanedName}`);
  }
  return cleanedName;
}
