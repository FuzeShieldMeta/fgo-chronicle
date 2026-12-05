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
