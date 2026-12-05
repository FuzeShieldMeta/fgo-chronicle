import { isPaidBannerFormat, type BannerFormat } from "~/shared/banner-format";
import type { EventClassificationCategory } from "~/shared/event-classification";

export type ScheduleBadge = "Paid SQ" | "Lotto" | "Raid" | "Story";

export type TimelineBarTone =
  | "event"
  | "lotto"
  | "story"
  | "raid"
  | "paid"
  | "standard";

const paidSqPattern =
  /\b(lucky bag|destiny order|gssr|guaranteed\s+ssr|paid\s+sq|beast order)\b|有償|福袋|デスティニーオーダー|ビーストオーダー|確定召喚/i;

export function isPaidScheduleTitle(name: string): boolean {
  return paidSqPattern.test(name);
}

export function getScheduleBadges(entry: {
  kind: "EVENT" | "BANNER";
  name: string;
  format?: BannerFormat | null;
  hasLottery?: boolean | null;
  hasRaid?: boolean | null;
  eventCategory?: EventClassificationCategory | null;
}): ScheduleBadge[] {
  const badges: ScheduleBadge[] = [];
  if (
    entry.kind === "BANNER" &&
    (isPaidBannerFormat(entry.format) || paidSqPattern.test(entry.name))
  ) {
    badges.push("Paid SQ");
  }
  if (entry.kind === "EVENT") {
    if (entry.eventCategory === "LOTTO" || entry.hasLottery) {
      badges.push("Lotto");
    }
    if (entry.eventCategory === "RAID" || entry.hasRaid) {
      badges.push("Raid");
    }
    if (entry.eventCategory === "STORY") {
      badges.push("Story");
    }
  }
  return badges;
}

export function getTimelineBarTone(entry: {
  kind: "EVENT" | "BANNER";
  name: string;
  format?: BannerFormat | null;
  hasLottery?: boolean | null;
  hasRaid?: boolean | null;
  eventCategory?: EventClassificationCategory | null;
}): TimelineBarTone {
  if (entry.kind === "BANNER") {
    return isPaidBannerFormat(entry.format) || paidSqPattern.test(entry.name)
      ? "paid"
      : "standard";
  }
  if (entry.eventCategory === "STORY") return "story";
  if (entry.eventCategory === "LOTTO" || entry.hasLottery) return "lotto";
  if (entry.eventCategory === "RAID" || entry.hasRaid) return "raid";
  return "event";
}
