const japaneseScript =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const seasonalTitle =
  /\b(?:new year|christmas|summer|halloween|anniversary)\b/iu;

export function hasJapaneseScheduleTitle(title: string) {
  return japaneseScript.test(title);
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
    !entry.startsAt ||
    !seasonalTitle.test(title)
  )
    return title;
  const projectedYear = entry.startsAt.getUTCFullYear();
  const sourceYear =
    entry.sourceStartsAt?.getUTCFullYear() ?? projectedYear - 2;
  return title.replace(
    new RegExp(`\\b${sourceYear}\\b`, "u"),
    String(projectedYear),
  );
}
