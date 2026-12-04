import type { BannerFormat } from "~/shared/banner-format";

export type ScheduleBadge = "Paid SQ" | "Lotto" | "Raid";

const paidSqPattern =
  /\b(lucky bag|destiny order|gssr|guaranteed\s+ssr|paid\s+sq|beast order)\b|有償|福袋|デスティニーオーダー|ビーストオーダー|確定召喚/i;

export function getScheduleBadges(entry: {
  kind: "EVENT" | "BANNER";
  name: string;
  format?: BannerFormat | null;
  hasLottery?: boolean | null;
  hasRaid?: boolean | null;
}): ScheduleBadge[] {
  const badges: ScheduleBadge[] = [];
  if (
    entry.kind === "BANNER" &&
    (entry.format === "LUCKY_BAG" ||
      entry.format === "DESTINY_ORDER" ||
      paidSqPattern.test(entry.name))
  ) {
    badges.push("Paid SQ");
  }
  if (entry.kind === "EVENT") {
    if (entry.hasLottery) badges.push("Lotto");
    if (entry.hasRaid) badges.push("Raid");
  }
  return badges;
}
