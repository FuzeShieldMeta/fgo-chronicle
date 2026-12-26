"use client";

import Image from "next/image";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import {
  memo,
  useCallback,
  useEffect,
  useState,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  defaultPaidSqCost,
  formatPaidBannerCost,
  formatPoolOddsPercent,
  isPaidBannerFormat,
  isStandardPlannableBanner,
} from "~/shared/banner-format";
import { sortFeaturedServants } from "~/shared/featured-servants";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";
import type { TimelineEntry } from "../_lib/timeline-types";
import {
  campaignContainsEntry,
  campaignEntryKeys,
  type campaignAvailability,
  type CampaignEntry,
} from "../_lib/banner-campaign";
import {
  incomeResourceIcons,
  incomeResourceLabels,
  type IncomeLedgerCell,
} from "../_lib/income-ledger";
import type { PersonalChangeMarker } from "../_lib/planner-change-markers";
import type { ForecastResourceType } from "../_lib/player-forecast";
import {
  formatCalendarDay,
  formatInt,
  formatScheduleDate,
  formatShortCalendarDay,
  formatSummonResourceAmounts,
  scheduleStatusNames as statusNames,
} from "../_lib/schedule-date";
import {
  calendarDayDistance,
  calendarDayKey,
  DEFAULT_VISIBLE_LANES,
  laneSharePercent,
  type ScheduleCategoryLayout,
  type ScheduleInterval,
} from "../_lib/schedule-layout";
import {
  buildRibbonSubPath,
  evaluateRibbonBandAtX,
  type RibbonGeometry,
  type TrackRibbonLayout,
} from "../_lib/ribbon-geometry";
import type { SummonSession } from "../_lib/summon-session";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { getScheduleBadges, getTimelineBarTone } from "../_lib/schedule-badges";
import type { WishlistTier } from "../_lib/wishlist";
import {
  artworkUrlAfterFailure,
  railArtworkDimensions,
  railArtworkUrl,
} from "../_lib/timeline-rail-artwork";
import {
  personalChangeDescription,
  personalChangeKind,
} from "./personal-change-markers";
import {
  RailServantThumbnails,
  type StackedGridMode,
} from "./rail-servant-thumbnails";
import { TimelineIncomeLedger } from "./timeline-income-ledger";
import {
  TimelinePullForecast,
  pitySummary,
  pullBreakdown,
  pullForecastHelp,
  type PullBudget,
  type PullDisplay,
  type SummonSessionBalance,
} from "./timeline-pull-forecast";
import { TimelineQuickSetup } from "./timeline-quick-setup";
import { TimelineTooltipHost } from "./timeline-tooltip-host";

export type LedgerEntry = CampaignEntry & ScheduleInterval;

const categoryNames = {
  EVENT: "Events",
  SUMMONING_CAMPAIGN: "Summoning campaigns",
  INCOME_SOURCE: "Income sources",
} as const;

const shortResourceLabels = {
  SAINT_QUARTZ: "SQ",
  SUMMON_TICKET: "Tickets",
  SAINT_QUARTZ_FRAGMENT: "Fragments",
  HOLY_GRAIL: "Grails",
  CRYSTALLIZED_LORE: "Lores",
} as const;

const monthYearFormat = new Intl.DateTimeFormat("en-NZ", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export type EventRewardTotal = {
  quartz: number;
  tickets: number;
};

function buildRailTooltip({
  entry,
  sortedServants,
  badges,
  paidTooltipLine,
  timeZone,
  marker,
  wishlistTier,
  projectedPullsAtStart,
  projectedPullsLiveNow = false,
  eventRewards,
  formatServantName = (name: string) => name,
}: {
  entry: ScheduleCategoryLayout<LedgerEntry>["items"][number];
  sortedServants: ReturnType<typeof sortFeaturedServants>;
  badges: readonly string[];
  paidTooltipLine: string | null;
  timeZone: string;
  marker?: PersonalChangeMarker;
  wishlistTier?: WishlistTier;
  projectedPullsAtStart?: PullBudget;
  projectedPullsLiveNow?: boolean;
  eventRewards?: EventRewardTotal;
  formatServantName?: (name: string) => string;
}) {
  const lines = [
    entry.name,
    `**${entry.mixedStatus ? "Mixed confirmation" : statusNames[entry.status]}**${badges.length ? ` · **${badges.join(" · ")}**` : ""}`,
  ];
  if (paidTooltipLine) {
    lines.push(paidTooltipLine);
  }
  lines.push(
    `${formatScheduleDate(entry.startsAt, entry.startsAtPrecision, timeZone)} – ${formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}`,
  );

  if (entry.kind === "BANNER") {
    if (sortedServants.length > 0) {
      const shown = sortedServants
        .slice(0, 3)
        .map((servant) => formatServantName(servant.name))
        .join(", ");
      const remaining = sortedServants.length - 3;
      lines.push(
        `Featured: ${shown}${remaining > 0 ? ` +${remaining} more` : ""}`,
      );
    }
    if (projectedPullsAtStart && !paidTooltipLine) {
      const pity = pitySummary(projectedPullsAtStart.total);
      const count = formatInt(projectedPullsAtStart.total);
      const unit = projectedPullsAtStart.total === 1 ? "pull" : "pulls";
      const timing = projectedPullsLiveNow ? "available now" : "by start";
      lines.push(
        pity.label
          ? `**${count} ${unit}** ${timing} (${projectedPullsAtStart.multis}m · **${pity.label}**)`
          : `**${count} ${unit}** ${timing} (${pullBreakdown(projectedPullsAtStart)})`,
      );
    }
    const tags: string[] = [];
    if (marker?.summon) tags.push("**Saved plan**");
    if (wishlistTier === "MUST_PULL") tags.push("**Wishlist: Must-Pull**");
    else if (wishlistTier === "MAYBE") tags.push("**Wishlist: Maybe**");
    if (tags.length > 0) {
      lines.push(tags.join(" · "));
    }
  } else if (eventRewards) {
    const rewardSummary = formatSummonResourceAmounts(eventRewards);
    if (rewardSummary) {
      lines.push(`Rewards: **${rewardSummary}**`);
    }
  }

  return lines.join("\n");
}

function intervalLabel(
  entry: CampaignEntry,
  timeZone: string,
  sortedServants: ReturnType<typeof sortFeaturedServants>,
  formatServantName: (name: string) => string = (name) => name,
) {
  const start = calendarDayKey(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  const end = entry.endsAt
    ? calendarDayKey(entry.endsAt, entry.endsAtPrecision ?? "EXACT", timeZone)
    : start;

  const featured = sortedServants.length
    ? ` Featured: ${sortedServants
        .slice(0, timelineLayout.servantSummaryMaximum)
        .map((servant) => formatServantName(servant.name))
        .join(
          ", ",
        )}${sortedServants.length > timelineLayout.servantSummaryMaximum ? ` and ${sortedServants.length - timelineLayout.servantSummaryMaximum} more` : ""}.`
    : "";
  return `${entry.name}. ${entry.mixedStatus ? "Mixed confirmation" : statusNames[entry.status]}. ${start} to ${end}.${featured}`;
}

type StickyRibbonRegistration = {
  ribbon: RibbonGeometry;
  category: "EVENT" | "SUMMONING_CAMPAIGN";
  pillPathEl: SVGPathElement | null;
  pillAccentEl: SVGRectElement | null;
  clipEl: HTMLDivElement | null;
  contentEl: HTMLSpanElement;
  baseMidY: number;
  cachedWidth: number;
  lastTranslateX: number;
  dirty: boolean;
};

function renderCurveChars(text: string) {
  return Array.from(text).map((char, index) =>
    /\s/.test(char) ? (
      <span key={index} className="timeline-ribbon-space">
        {char}
      </span>
    ) : (
      <span key={index} className="timeline-ribbon-char">
        {char}
      </span>
    ),
  );
}

const ClassicRail = memo(function ClassicRail({
  entry,
  categoryLaneCount,
  selected,
  marker,
  wishlistTier,
  projectedPullsAtStart,
  projectedPullsLiveNow,
  eventRewards,
  timeZone,
  onSelect,
  availability,
  onPlan,
}: {
  entry: ScheduleCategoryLayout<LedgerEntry>["items"][number];
  categoryLaneCount: number;
  selected: boolean;
  marker?: PersonalChangeMarker;
  wishlistTier?: WishlistTier;
  projectedPullsAtStart?: PullBudget;
  projectedPullsLiveNow?: boolean;
  eventRewards?: EventRewardTotal;
  timeZone: string;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  onSelect: (entry: TimelineEntry) => void;
  onPlan?: (entry: CampaignEntry) => void;
}) {
  const uniformLaneCount = Math.max(categoryLaneCount, DEFAULT_VISIBLE_LANES);
  const density =
    uniformLaneCount <= timelineLayout.comfortableLaneCount
      ? "comfortable"
      : uniformLaneCount <= timelineLayout.compactLaneCount
        ? "compact"
        : "dense";
  const laneShare = laneSharePercent(uniformLaneCount);
  const laneInset =
    uniformLaneCount <= timelineLayout.maximumInsetLaneCount
      ? timelineLayout.railLaneInset
      : 0;
  const dayWidth = timelineLayout.dayWidth;
  const horizontalInset = timelineLayout.railHorizontalInset;
  let startX =
    Math.round((entry.startRow + entry.startDayFraction) * dayWidth) +
    horizontalInset;
  let endX =
    Math.round((entry.endRow + entry.endDayFraction) * dayWidth) -
    horizontalInset;
  if (endX - startX < timelineLayout.minimumRailWidth) {
    const dayRightLimit = (entry.endRow + 1) * dayWidth - horizontalInset;
    endX = Math.min(dayRightLimit, startX + timelineLayout.minimumRailWidth);
    startX = Math.max(
      entry.startRow * dayWidth + horizontalInset,
      endX - timelineLayout.minimumRailWidth,
    );
  }
  const railWidth = Math.max(0, endX - startX);
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
  const { formatServantName } = useCommunitySpellings();
  const [stackedGridMode, setStackedGridMode] =
    useState<StackedGridMode>("none");
  const [stackedGridRows, setStackedGridRows] = useState(0);
  const labelTrackRef = useRef<HTMLSpanElement>(null);
  const labelTitleRef = useRef<HTMLSpanElement>(null);
  const candidateArtworkUrl = railArtworkUrl(entry, {
    availableWidth: railWidth,
    minimumWidth: timelineLayout.minimumEventArtworkRailWidth,
  });
  const artworkUrl = artworkUrlAfterFailure(
    candidateArtworkUrl,
    failedArtworkUrl,
  );
  const badges = getScheduleBadges(entry);
  const barTone = getTimelineBarTone(entry);
  const innerBarWidth = railWidth - timelineLayout.railLabelHorizontalInset * 2;
  const showInlineBadges =
    innerBarWidth >= timelineLayout.minimumInlineBadgeInnerWidth;
  const paidBanner =
    entry.kind === "BANNER" && isPaidBannerFormat(entry.format);
  const paidPoolCount =
    entry.kind === "BANNER" && "paidPools" in entry && entry.paidPools
      ? entry.paidPools.length
      : 0;
  const paidMaxSummons =
    entry.kind === "BANNER" && "paidMaxSummons" in entry
      ? entry.paidMaxSummons
      : null;
  const paidTooltipLine =
    paidBanner && entry.kind === "BANNER"
      ? entry.format === "DESTINY_ORDER"
        ? `**${formatPaidBannerCost(entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 30, paidMaxSummons)}**${paidPoolCount > 0 ? ` · Pick ${paidPoolCount} SSRs (${formatPoolOddsPercent(paidPoolCount)} each)` : ""}`
        : `**${formatPaidBannerCost(entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 15, paidMaxSummons)}**${paidPoolCount > 0 ? ` · ${paidPoolCount} ${paidPoolCount === 1 ? "pool" : "pools"}` : ""}`
      : null;
  const farmingKind =
    badges.includes("Lotto") && badges.includes("Raid")
      ? "both"
      : badges.includes("Lotto")
        ? "lotto"
        : badges.includes("Raid")
          ? "raid"
          : undefined;
  const sortedServants =
    entry.kind === "BANNER" && entry.featuredServants?.length
      ? sortFeaturedServants(entry.featuredServants)
      : [];
  const style = {
    top: `calc(${entry.lane * laneShare}% + ${laneInset}px)`,
    left: startX,
    width: railWidth,
    height: `calc(${laneShare}% - ${laneInset * 2}px)`,
  } as CSSProperties;

  return (
    <div
      className="timeline-rail"
      data-status={entry.status}
      data-selected={selected ? "true" : "false"}
      data-density={density}
      data-wishlist={wishlistTier}
      data-farming={farmingKind}
      data-tone={barTone}
      style={style}
    >
      <button
        type="button"
        className="timeline-rail-action"
        aria-label={`${intervalLabel(entry, timeZone, sortedServants, formatServantName)}${marker ? `. ${personalChangeDescription(marker)}. See Saved plans for details.` : ""}`}
        aria-pressed={selected}
        data-timeline-tooltip={buildRailTooltip({
          entry,
          sortedServants,
          badges,
          paidTooltipLine,
          timeZone,
          marker,
          wishlistTier,
          projectedPullsAtStart,
          projectedPullsLiveNow,
          eventRewards,
          formatServantName,
        })}
        onClick={() => onSelect(entry)}
      />
      {availability?.campaignKey === entry.key
        ? availability.ranges.map((range) => {
            const first =
              range.start > entry.startDay ? range.start : entry.startDay;
            const last = range.end < entry.endDay ? range.end : entry.endDay;
            if (last < first) return null;
            const firstDayWorldX =
              (entry.startRow + calendarDayDistance(entry.startDay, first)) *
              dayWidth;
            const lastDayWorldX =
              (entry.startRow + calendarDayDistance(entry.startDay, last) + 1) *
              dayWidth;
            const left = Math.max(0, firstDayWorldX - startX);
            const right = Math.min(railWidth, lastDayWorldX - startX);
            return (
              <span
                key={`${first}:${last}`}
                className="timeline-availability-rail-segment"
                data-estimated={range.estimated}
                aria-hidden="true"
                style={{ left, width: right - left }}
              />
            );
          })
        : null}
      <span className="timeline-rail-start" aria-hidden="true" />
      <span
        ref={labelTrackRef}
        className="timeline-rail-label-track"
        aria-hidden="true"
      >
        <span
          className="timeline-rail-name"
          data-has-artwork={artworkUrl ? "true" : undefined}
          data-stacked-grid={stackedGridMode !== "none" ? "true" : undefined}
          data-stacked-single-row={
            stackedGridMode !== "none" && stackedGridRows === 1
              ? "true"
              : undefined
          }
          data-stacked-width={
            stackedGridMode === "narrow" || stackedGridMode === "compact"
              ? stackedGridMode
              : undefined
          }
        >
          {artworkUrl ? (
            <Image
              className="timeline-rail-artwork"
              src={artworkUrl}
              alt=""
              width={timelineLayout.eventBannerIntrinsicWidth}
              height={timelineLayout.eventBannerIntrinsicHeight}
              sizes={timelineLayout.eventRailArtworkSizes}
              loading="lazy"
              onError={() => setFailedArtworkUrl(artworkUrl)}
            />
          ) : null}
          <span ref={labelTitleRef} className="timeline-rail-name-text">
            {wishlistTier ? (
              <span
                className="timeline-rail-wishlist-star"
                data-tier={wishlistTier}
                title={
                  wishlistTier === "MUST_PULL"
                    ? "Wishlist: Must-Pull"
                    : "Wishlist: Maybe"
                }
              >
                {wishlistTier === "MUST_PULL" ? "★ " : "☆ "}
              </span>
            ) : null}
            {showInlineBadges
              ? badges.map((badge) => (
                  <span
                    key={badge}
                    className="timeline-schedule-badge"
                    data-badge={badge}
                  >
                    {badge}
                  </span>
                ))
              : null}
            <span className="timeline-rail-title-label">{entry.name}</span>
            {hasJapaneseScheduleTitle(entry.name) ? (
              <>
                {" "}
                <span className="timeline-jp-title" title="Japanese title">
                  JP
                </span>
              </>
            ) : null}
          </span>
          {entry.kind === "BANNER" && entry.featuredServants?.length ? (
            <RailServantThumbnails
              servants={entry.featuredServants}
              trackRef={labelTrackRef}
              titleRef={labelTitleRef}
              allowStackedGrid
              onStackedGridModeChange={setStackedGridMode}
              onStackedGridRowCountChange={setStackedGridRows}
            />
          ) : null}
        </span>
      </span>
      <span className="timeline-rail-end" aria-hidden="true" />
      {onPlan &&
      entry.kind === "BANNER" &&
      isStandardPlannableBanner(entry.format) &&
      !entry.campaignAggregate &&
      railWidth >=
        timelineLayout.dayWidth * 2 - timelineLayout.railHorizontalInset * 2 ? (
        <button
          type="button"
          className="timeline-rail-plan"
          aria-label={`Plan summons for ${entry.name}`}
          onClick={() => onPlan(entry)}
        >
          Plan
        </button>
      ) : null}
    </div>
  );
});

const Rail = memo(function Rail({
  entry,
  ribbon,
  selected,
  marker,
  wishlistTier,
  projectedPullsAtStart,
  projectedPullsLiveNow,
  eventRewards,
  timeZone,
  onSelect,
  availability,
  onPlan,
  onRegisterStickyRibbon,
}: {
  entry: ScheduleCategoryLayout<LedgerEntry>["items"][number];
  ribbon: RibbonGeometry;
  selected: boolean;
  marker?: PersonalChangeMarker;
  wishlistTier?: WishlistTier;
  projectedPullsAtStart?: PullBudget;
  projectedPullsLiveNow?: boolean;
  eventRewards?: EventRewardTotal;
  timeZone: string;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  onSelect: (entry: TimelineEntry) => void;
  onPlan?: (entry: CampaignEntry) => void;
  onRegisterStickyRibbon?: (
    key: string,
    registration: StickyRibbonRegistration | null,
  ) => void;
}) {
  const railWidth = ribbon.width;
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
  const [stackedGridRows, setStackedGridRows] = useState(0);
  const headRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLDivElement>(null);
  const labelTrackRef = useRef<HTMLSpanElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const labelTitleRef = useRef<HTMLSpanElement>(null);
  const pillPathRef = useRef<SVGPathElement>(null);
  const pillAccentRef = useRef<SVGRectElement>(null);

  const effectiveSlotHeight = ribbon.hasTransitions
    ? ribbon.minSlotHeight
    : ribbon.headHeight;
  const density =
    effectiveSlotHeight <= 28
      ? "dense"
      : effectiveSlotHeight <= 36
        ? "compact"
        : "comfortable";

  const horizontalMargin = timelineLayout.ribbonContentHorizontalMargin;
  const usableWidth = Math.max(0, railWidth - horizontalMargin * 2);
  const verticalInset = ribbon.hasTransitions
    ? effectiveSlotHeight <= 24
      ? 0
      : effectiveSlotHeight <= 28
        ? 1
        : 3
    : effectiveSlotHeight <= 24
      ? 0
      : effectiveSlotHeight <= 28
        ? 1
        : 2;
  const contentHeight = Math.max(14, effectiveSlotHeight - verticalInset * 2);
  const canUseStackedGrid =
    !ribbon.hasTransitions &&
    entry.kind === "BANNER" &&
    Boolean(entry.featuredServants?.length);
  const stackedGridMode: StackedGridMode =
    !canUseStackedGrid ||
    contentHeight < timelineLayout.servantGridStackHeightThreshold
      ? "none"
      : usableWidth < timelineLayout.servantGridCompactWidthThreshold
        ? "compact"
        : usableWidth < timelineLayout.servantGridNarrowWidthThreshold
          ? "narrow"
          : "wide";
  const { formatServantName } = useCommunitySpellings();
  const artworkDimensions =
    entry.category === "EVENT"
      ? railArtworkDimensions(usableWidth, contentHeight)
      : null;
  const candidateArtworkUrl =
    artworkDimensions !== null
      ? railArtworkUrl(entry, {
          availableWidth: usableWidth,
          minimumWidth: timelineLayout.minimumEventArtworkRailWidth,
        })
      : null;
  const artworkUrl = artworkUrlAfterFailure(
    candidateArtworkUrl,
    failedArtworkUrl,
  );
  const badges = getScheduleBadges(entry);
  const barTone = getTimelineBarTone(entry);
  const showInlineBadges =
    usableWidth - timelineLayout.railLabelHorizontalInset * 2 >=
    timelineLayout.minimumInlineBadgeInnerWidth;
  const paidBanner =
    entry.kind === "BANNER" && isPaidBannerFormat(entry.format);
  const paidPoolCount =
    entry.kind === "BANNER" && "paidPools" in entry && entry.paidPools
      ? entry.paidPools.length
      : 0;
  const paidMaxSummons =
    entry.kind === "BANNER" && "paidMaxSummons" in entry
      ? entry.paidMaxSummons
      : null;
  const paidTooltipLine =
    paidBanner && entry.kind === "BANNER"
      ? entry.format === "DESTINY_ORDER"
        ? `**${formatPaidBannerCost(entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 30, paidMaxSummons)}**${paidPoolCount > 0 ? ` · Pick ${paidPoolCount} SSRs (${formatPoolOddsPercent(paidPoolCount)} each)` : ""}`
        : `**${formatPaidBannerCost(entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 15, paidMaxSummons)}**${paidPoolCount > 0 ? ` · ${paidPoolCount} ${paidPoolCount === 1 ? "pool" : "pools"}` : ""}`
      : null;
  const farmingKind =
    badges.includes("Lotto") && badges.includes("Raid")
      ? "both"
      : badges.includes("Lotto")
        ? "lotto"
        : badges.includes("Raid")
          ? "raid"
          : undefined;

  const baseTop = ribbon.hasTransitions
    ? ribbon.startMidY - contentHeight / 2
    : ribbon.headTop + verticalInset;
  const baseMidY = baseTop + contentHeight / 2;

  useEffect(() => {
    if (
      !ribbon.hasTransitions ||
      !onRegisterStickyRibbon ||
      (entry.category !== "EVENT" && entry.category !== "SUMMONING_CAMPAIGN")
    ) {
      return;
    }
    const contentEl = contentRef.current;
    if (!contentEl) return;

    const registration: StickyRibbonRegistration = {
      ribbon,
      category: entry.category,
      pillPathEl: pillPathRef.current,
      pillAccentEl: pillAccentRef.current,
      clipEl: clipRef.current,
      contentEl,
      baseMidY,
      cachedWidth: 0,
      lastTranslateX: Number.NaN,
      dirty: true,
    };
    onRegisterStickyRibbon(entry.key, registration);

    return () => {
      onRegisterStickyRibbon(entry.key, null);
    };
  }, [baseMidY, entry.category, entry.key, onRegisterStickyRibbon, ribbon]);

  const sortedServants =
    entry.kind === "BANNER" && entry.featuredServants?.length
      ? sortFeaturedServants(entry.featuredServants)
      : [];
  const style = {
    top: `${ribbon.bboxTop}px`,
    left: `${ribbon.startX}px`,
    width: `${ribbon.width}px`,
    height: `${ribbon.bboxHeight}px`,
  } as CSSProperties;

  const headStyle = {
    top: `${baseTop}px`,
    left: `${horizontalMargin}px`,
    width: `${usableWidth}px`,
    height: `${contentHeight}px`,
    ...(artworkUrl && artworkDimensions
      ? {
          "--timeline-rail-artwork-width": `${artworkDimensions.width}px`,
          "--timeline-rail-artwork-height": `${artworkDimensions.height}px`,
        }
      : {}),
  } as CSSProperties;

  return (
    <div
      className="timeline-rail timeline-ribbon"
      data-status={entry.status}
      data-selected={selected ? "true" : "false"}
      data-density={density}
      data-wishlist={wishlistTier}
      data-farming={farmingKind}
      data-tone={barTone}
      data-has-transitions={ribbon.hasTransitions ? "true" : undefined}
      style={style}
    >
      <svg
        className="timeline-ribbon-svg"
        width={ribbon.width}
        height={ribbon.bboxHeight}
        viewBox={`0 0 ${ribbon.width} ${ribbon.bboxHeight}`}
        aria-hidden="true"
      >
        <path className="timeline-ribbon-shape" d={ribbon.shapePath} />
        {entry.status === "CURATED" ? (
          <path className="timeline-ribbon-shape-double" d={ribbon.shapePath} />
        ) : null}
        <path
          className="timeline-ribbon-centerline"
          d={ribbon.centerlinePath}
        />
        {entry.status === "CURATED" ? (
          <path
            className="timeline-ribbon-centerline-double"
            d={ribbon.centerlinePath}
          />
        ) : null}
        {ribbon.hasTransitions ? (
          <>
            <path ref={pillPathRef} className="timeline-ribbon-pill-shape" />
            <rect
              ref={pillAccentRef}
              className="timeline-ribbon-pill-accent"
              width={barTone === "paid" ? 4 : 3}
              rx={1}
            />
          </>
        ) : null}
        <rect
          className="timeline-ribbon-diamond"
          x={-3}
          y={ribbon.startMidY - 3}
          width={6}
          height={6}
          transform={`rotate(45 0 ${ribbon.startMidY})`}
        />
        <rect
          className="timeline-ribbon-diamond"
          x={ribbon.width - 3}
          y={ribbon.endMidY - 3}
          width={6}
          height={6}
          transform={`rotate(45 ${ribbon.width} ${ribbon.endMidY})`}
        />
      </svg>
      <button
        type="button"
        className="timeline-rail-action"
        aria-label={`${intervalLabel(entry, timeZone, sortedServants, formatServantName)}${marker ? `. ${personalChangeDescription(marker)}. See Saved plans for details.` : ""}`}
        aria-pressed={selected}
        data-timeline-tooltip={buildRailTooltip({
          entry,
          sortedServants,
          badges,
          paidTooltipLine,
          timeZone,
          marker,
          wishlistTier,
          projectedPullsAtStart,
          projectedPullsLiveNow,
          eventRewards,
          formatServantName,
        })}
        onClick={() => onSelect(entry)}
      />
      {availability?.campaignKey === entry.key
        ? availability.ranges.map((range) => {
            const first =
              range.start > entry.startDay ? range.start : entry.startDay;
            const last = range.end < entry.endDay ? range.end : entry.endDay;
            if (last < first) return null;
            const firstDayWorldX =
              (entry.startRow + calendarDayDistance(entry.startDay, first)) *
              timelineLayout.dayWidth;
            const lastDayWorldX =
              (entry.startRow + calendarDayDistance(entry.startDay, last) + 1) *
              timelineLayout.dayWidth;
            const left = Math.max(0, firstDayWorldX - ribbon.startX);
            const right = Math.min(railWidth, lastDayWorldX - ribbon.startX);
            return (
              <span
                key={`${first}:${last}`}
                className="timeline-availability-rail-segment"
                data-estimated={range.estimated}
                aria-hidden="true"
                style={{ left, width: right - left }}
              />
            );
          })
        : null}
      <div
        ref={clipRef}
        className="timeline-ribbon-clip"
        style={
          ribbon.hasTransitions
            ? { clipPath: `path("${ribbon.shapePath}")` }
            : undefined
        }
      >
        <div
          ref={headRef}
          className="timeline-ribbon-head"
          data-density={density}
          data-curved={ribbon.hasTransitions ? "true" : undefined}
          style={headStyle}
        >
          <span
            ref={labelTrackRef}
            className="timeline-rail-label-track"
            aria-hidden="true"
          >
            <span
              ref={contentRef}
              className="timeline-rail-name"
              data-has-artwork={artworkUrl ? "true" : undefined}
              data-curved={ribbon.hasTransitions ? "true" : undefined}
              data-stacked-grid={
                stackedGridMode !== "none" ? "true" : undefined
              }
              data-stacked-single-row={
                stackedGridMode !== "none" && stackedGridRows === 1
                  ? "true"
                  : undefined
              }
              data-stacked-width={
                stackedGridMode === "narrow" || stackedGridMode === "compact"
                  ? stackedGridMode
                  : undefined
              }
            >
              {artworkUrl ? (
                <Image
                  className="timeline-rail-artwork"
                  data-fade-right={
                    artworkDimensions?.scaled ? "true" : undefined
                  }
                  src={artworkUrl}
                  alt=""
                  width={timelineLayout.eventBannerIntrinsicWidth}
                  height={timelineLayout.eventBannerIntrinsicHeight}
                  sizes={timelineLayout.eventRailArtworkSizes}
                  loading="lazy"
                  onError={() => setFailedArtworkUrl(artworkUrl)}
                />
              ) : null}
              <span ref={labelTitleRef} className="timeline-rail-name-text">
                {wishlistTier ? (
                  <span
                    className="timeline-rail-wishlist-star timeline-ribbon-token"
                    data-tier={wishlistTier}
                    title={
                      wishlistTier === "MUST_PULL"
                        ? "Wishlist: Must-Pull"
                        : "Wishlist: Maybe"
                    }
                  >
                    {wishlistTier === "MUST_PULL" ? "★ " : "☆ "}
                  </span>
                ) : null}
                {showInlineBadges
                  ? badges.map((badge) => (
                      <span
                        key={badge}
                        className="timeline-schedule-badge timeline-ribbon-token"
                        data-badge={badge}
                      >
                        {badge}
                      </span>
                    ))
                  : null}
                {ribbon.hasTransitions ? (
                  renderCurveChars(entry.name)
                ) : (
                  <span className="timeline-rail-title-label">
                    {entry.name}
                  </span>
                )}
                {hasJapaneseScheduleTitle(entry.name) ? (
                  <>
                    {" "}
                    <span
                      className="timeline-jp-title timeline-ribbon-token"
                      title="Japanese title"
                    >
                      JP
                    </span>
                  </>
                ) : null}
              </span>
              {entry.kind === "BANNER" && entry.featuredServants?.length ? (
                <RailServantThumbnails
                  servants={entry.featuredServants}
                  trackRef={labelTrackRef}
                  titleRef={labelTitleRef}
                  allowStackedGrid={!ribbon.hasTransitions}
                  onStackedGridRowCountChange={setStackedGridRows}
                />
              ) : null}
            </span>
          </span>
        </div>
      </div>
      {onPlan &&
      entry.kind === "BANNER" &&
      isStandardPlannableBanner(entry.format) &&
      !entry.campaignAggregate &&
      railWidth >=
        timelineLayout.dayWidth * 2 - timelineLayout.railHorizontalInset * 2 ? (
        <button
          type="button"
          className="timeline-rail-plan"
          style={{
            top: `${ribbon.startMidY}px`,
          }}
          aria-label={`Plan summons for ${entry.name}`}
          onClick={() => onPlan(entry)}
        >
          Plan
        </button>
      ) : null}
    </div>
  );
});

function campaignMarker(
  entry: TimelineEntry,
  markers: ReadonlyMap<string, PersonalChangeMarker>,
) {
  const changes = campaignEntryKeys(entry).flatMap(
    (key) => markers.get(key) ?? [],
  );
  return changes.length
    ? {
        reward: changes.some((change) => change.reward),
        summon: changes.some((change) => change.summon),
      }
    : undefined;
}

const CategoryRow = memo(function CategoryRow({
  layout,
  ribbonLayout,
  classicStacking = false,
  viewportStart,
  viewportEnd,
  selectedKey,
  markers,
  wishlistByKey,
  pullBudgets,
  eventRewardsByKey,
  today,
  timeZone,
  onSelect,
  onPlan,
  availability,
  onRegisterStickyRibbon,
}: {
  layout: ScheduleCategoryLayout<LedgerEntry>;
  ribbonLayout?: TrackRibbonLayout;
  classicStacking?: boolean;
  viewportStart: number;
  viewportEnd: number;
  selectedKey: string | null;
  markers: Map<string, PersonalChangeMarker>;
  wishlistByKey?: ReadonlyMap<string, WishlistTier>;
  pullBudgets?: ReadonlyMap<string, PullBudget>;
  eventRewardsByKey?: ReadonlyMap<string, EventRewardTotal>;
  today?: string;
  timeZone: string;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  onSelect: (entry: TimelineEntry) => void;
  onPlan?: (entry: CampaignEntry) => void;
  onRegisterStickyRibbon?: (
    key: string,
    registration: StickyRibbonRegistration | null,
  ) => void;
}) {
  const minRow = viewportStart - timelineLayout.railOverscanDays;
  const maxRow = viewportEnd + timelineLayout.railOverscanDays;
  return (
    <section
      className="timeline-category"
      data-category={layout.category}
      aria-label={`${categoryNames[layout.category]} timeline`}
    >
      <div className="timeline-rail-canvas">
        {layout.items.map((entry) => {
          const isSelected = campaignContainsEntry(entry, selectedKey);
          if (
            !isSelected &&
            (entry.endRow < minRow || entry.startRow > maxRow)
          ) {
            return null;
          }
          const marker = campaignMarker(entry, markers);
          const wishlistTier =
            wishlistByKey?.get(entry.key) ??
            campaignEntryKeys(entry)
              .map((key) => wishlistByKey?.get(key))
              .find((tier): tier is WishlistTier => Boolean(tier));
          const entryAvailability =
            availability?.campaignKey === entry.key ? availability : undefined;
          const projectedPullsLiveNow = Boolean(
            entry.kind === "BANNER" && today && entry.startDay < today,
          );
          const projectedPullsAtStart =
            entry.kind === "BANNER"
              ? (pullBudgets?.get(entry.startDay) ??
                (projectedPullsLiveNow && today
                  ? pullBudgets?.get(today)
                  : undefined))
              : undefined;
          const eventRewards =
            entry.kind === "EVENT"
              ? eventRewardsByKey?.get(entry.key)
              : undefined;

          if (classicStacking) {
            return (
              <ClassicRail
                key={entry.key}
                entry={entry}
                categoryLaneCount={layout.laneCount}
                selected={isSelected}
                marker={marker}
                wishlistTier={wishlistTier}
                projectedPullsAtStart={projectedPullsAtStart}
                projectedPullsLiveNow={projectedPullsLiveNow}
                eventRewards={eventRewards}
                timeZone={timeZone}
                availability={entryAvailability}
                onSelect={onSelect}
                onPlan={onPlan}
              />
            );
          }

          const ribbon = ribbonLayout?.ribbonsByKey.get(entry.key);
          if (!ribbon) return null;
          return (
            <Rail
              key={entry.key}
              entry={entry}
              ribbon={ribbon}
              selected={isSelected}
              marker={marker}
              wishlistTier={wishlistTier}
              projectedPullsAtStart={projectedPullsAtStart}
              projectedPullsLiveNow={projectedPullsLiveNow}
              eventRewards={eventRewards}
              timeZone={timeZone}
              availability={entryAvailability}
              onSelect={onSelect}
              onPlan={onPlan}
              onRegisterStickyRibbon={onRegisterStickyRibbon}
            />
          );
        })}
      </div>
    </section>
  );
});

const DateAxisTrack = memo(function DateAxisTrack({
  days,
  startIndex,
  dayLabels,
  summonSessionsByDay,
  dayMarkers,
  selectedDay,
  isChoosingSummonDate,
  staleSnapshotDate,
  today,
  onReanchorBalances,
  onSelectDay,
}: {
  days: readonly string[];
  startIndex: number;
  dayLabels: ReadonlyMap<
    string,
    {
      day: string | undefined;
      month: string | undefined;
      weekday: string | undefined;
    }
  >;
  summonSessionsByDay: ReadonlyMap<string, SummonSession[]>;
  dayMarkers: ReadonlyMap<string, PersonalChangeMarker>;
  selectedDay: string | null;
  isChoosingSummonDate: boolean;
  staleSnapshotDate?: string | null;
  today?: string;
  onReanchorBalances?: () => void;
  onSelectDay: (day: string) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  return (
    <header className="timeline-date-axis">
      <div className="timeline-start-cell timeline-start-heading">
        <span>Starting balances</span>
        {staleSnapshotDate ? (
          <button
            type="button"
            className="timeline-stale-snapshot-pill"
            onClick={onReanchorBalances}
            disabled={!onReanchorBalances}
            title={`Balances counted from ${formatCalendarDay(staleSnapshotDate)}. Click to update balances to today.`}
            aria-label={`Balances as of ${formatCalendarDay(staleSnapshotDate)}. Update balances to today.`}
          >
            {formatShortCalendarDay(staleSnapshotDate, today)} · Update
          </button>
        ) : null}
      </div>
      <div
        className="timeline-date-track"
        aria-label="Calendar dates"
        data-choosing-date={isChoosingSummonDate}
      >
        {days.map((day, index) => {
          const label = dayLabels.get(day);
          if (!label) return null;
          const isMonthStart = day.endsWith("-01");
          const daySessions = summonSessionsByDay.get(day) ?? [];
          const hasSessions = daySessions.length > 0;
          const sessionLabel = hasSessions ? " Has a summon plan." : "";
          const marker = dayMarkers.get(day);
          const tooltipLines: string[] = [];
          if (hasSessions) {
            tooltipLines.push(
              daySessions.length === 1
                ? `Saved plan: ${formatServantName(daySessions[0]!.target.name)}`
                : `${daySessions.length} saved plans`,
            );
          }
          if (marker?.reward) {
            tooltipLines.push("Reward overrides saved");
          }
          const dayTooltip = tooltipLines.length
            ? [formatCalendarDay(day), ...tooltipLines].join("\n")
            : undefined;
          return (
            <button
              key={day}
              id={`timeline-day-${day}`}
              type="button"
              className="timeline-day"
              style={{ gridColumn: startIndex + index + 1 }}
              data-today={startIndex + index === 0}
              data-month-start={isMonthStart ? "true" : "false"}
              data-selected={selectedDay === day ? "true" : undefined}
              data-has-sessions={hasSessions ? "true" : undefined}
              data-personal-change={personalChangeKind(marker)}
              data-timeline-tooltip={dayTooltip}
              aria-label={`${label.weekday}, ${label.month} ${label.day}.${sessionLabel}${marker?.reward ? " Has reward overrides. See Saved plans for details." : ""} Select this date to plan summons.`}
              aria-pressed={selectedDay === day}
              onClick={() => onSelectDay(day)}
            >
              <time dateTime={day}>
                <span>{label.month}</span>
                <strong>{label.day}</strong>
                <small>{label.weekday}</small>
              </time>
            </button>
          );
        })}
      </div>
    </header>
  );
});

export interface TimelineGridProps {
  scrollFrameRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  ledgerRef: RefObject<HTMLDivElement | null>;
  gridStyle: CSSProperties;
  loadingWindowIndex: number | null;
  timelineLoadingComplete: boolean;
  onScroll?: () => void;
  mainStoryWarId: number | null;
  totalLogins: number;
  reservePulls: number;
  autoConvertFragments: boolean;
  includeMonthlyTickets: boolean;
  includeWeeklyMissions: boolean;
  onMainStoryChange: (warId: number | null) => void;
  onTotalLoginsChange: (count: number) => void;
  onReservePullsChange: (pulls: number) => void;
  onAutoConvertFragmentsChange: (enabled: boolean) => void;
  onMonthlyTicketsChange: (enabled: boolean) => void;
  onWeeklyMissionsChange: (enabled: boolean) => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  allDays: readonly string[];
  visibleDays: string[];
  viewportStart: number;
  classicStacking?: boolean;
  ribbonLayouts?: Readonly<
    Record<"EVENT" | "SUMMONING_CAMPAIGN", TrackRibbonLayout>
  >;
  dayLabels: ReadonlyMap<
    string,
    {
      day: string | undefined;
      month: string | undefined;
      weekday: string | undefined;
    }
  >;
  changeMarkers: {
    days: Map<string, PersonalChangeMarker>;
    entries: Map<string, PersonalChangeMarker>;
    cells: Map<string, PersonalChangeMarker>;
  };
  selectedDayIndex: number;
  selectedDay: string | null;
  isChoosingSummonDate: boolean;
  onSelectDay: (day: string) => void;
  layouts: readonly ScheduleCategoryLayout<LedgerEntry>[];
  selectedKey: string | null;
  timeZone: string;
  onSelectEntry: (entry: TimelineEntry) => void;
  onOpenRailPlan: (entry: CampaignEntry) => void;
  pullDisplay: PullDisplay;
  pullBudgets: ReadonlyMap<string, PullBudget>;
  startPullBudget: PullBudget;
  forecastSessionsByDay: ReadonlyMap<string, SummonSession[]>;
  sessionBalances?: ReadonlyMap<string, SummonSessionBalance>;
  eventRewardsByKey?: ReadonlyMap<string, EventRewardTotal>;
  planShortfalls: ReadonlySet<string>;
  reserveWarningDays: ReadonlySet<string>;
  onOpenPlan: (session: SummonSession) => void;
  incomeCells: Map<string, IncomeLedgerCell>;
  selectedIncomeKey: string | null;
  visibleResources: readonly ForecastResourceType[];
  startingBalances: Record<ForecastResourceType, number>;
  staleSnapshotDate?: string | null;
  today?: string;
  onReanchorBalances?: () => void;
  onSaveStartingBalance?: (
    resource: ForecastResourceType,
    amount: number,
  ) => void;
  onSelectIncomeCell: (cell: IncomeLedgerCell) => void;
  visibleMonth: string;
  onToggleResourceDetails: (enabled: boolean) => void;
  categoryRailCompact?: boolean;
  onToggleCategoryRailCompact?: () => void;
  wishlistByKey?: ReadonlyMap<string, WishlistTier>;
}

export const TimelineGrid = memo(function TimelineGrid({
  scrollFrameRef,
  scrollRef,
  ledgerRef,
  gridStyle,
  loadingWindowIndex,
  timelineLoadingComplete,
  onScroll,
  mainStoryWarId,
  totalLogins,
  reservePulls,
  autoConvertFragments,
  includeMonthlyTickets,
  includeWeeklyMissions,
  onMainStoryChange,
  onTotalLoginsChange,
  onReservePullsChange,
  onAutoConvertFragmentsChange,
  onMonthlyTicketsChange,
  onWeeklyMissionsChange,
  onOpenSettings,
  onOpenHelp,
  availability,
  allDays,
  visibleDays,
  viewportStart,
  classicStacking = false,
  ribbonLayouts,
  dayLabels,
  changeMarkers,
  selectedDayIndex,
  selectedDay,
  isChoosingSummonDate,
  onSelectDay,
  layouts,
  selectedKey,
  timeZone,
  onSelectEntry,
  onOpenRailPlan,
  pullDisplay,
  pullBudgets,
  startPullBudget,
  forecastSessionsByDay,
  sessionBalances,
  eventRewardsByKey,
  planShortfalls,
  reserveWarningDays,
  onOpenPlan,
  incomeCells,
  selectedIncomeKey,
  visibleResources,
  startingBalances,
  staleSnapshotDate,
  today,
  onReanchorBalances,
  onSaveStartingBalance,
  onSelectIncomeCell,
  visibleMonth,
  onToggleResourceDetails,
  categoryRailCompact = false,
  onToggleCategoryRailCompact,
  wishlistByKey,
}: TimelineGridProps) {
  const stickyRibbonsRef = useRef<Map<string, StickyRibbonRegistration>>(
    new Map(),
  );
  const stickyElToRegRef = useRef<Map<Element, StickyRibbonRegistration>>(
    new Map(),
  );
  const stickyResizeObserverRef = useRef<ResizeObserver | null>(null);
  const stickySyncFrameRef = useRef<number | null>(null);
  const frozenCategoryTrackRef = useRef<HTMLDivElement>(null);

  const syncStickyRibbons = useCallback(() => {
    const scroll = scrollRef.current;
    const ledger = ledgerRef.current;
    if (!scroll || !ledger || stickyRibbonsRef.current.size === 0) return;

    const viewportLeftX =
      scroll.getBoundingClientRect().left -
      ledger.getBoundingClientRect().left +
      timelineLayout.stickyLabelInset;
    const viewportRightX = viewportLeftX + scroll.clientWidth;

    const horizontalMargin = timelineLayout.ribbonContentHorizontalMargin;

    type MeasuredRibbon = {
      reg: StickyRibbonRegistration;
      localLeft: number;
      localRight: number;
      translateX: number;
      items: Array<{ node: HTMLElement; centreOffset: number }>;
    };
    const measured: MeasuredRibbon[] = [];

    for (const reg of stickyRibbonsRef.current.values()) {
      const { ribbon, contentEl } = reg;
      if (
        !reg.dirty &&
        (ribbon.endX < viewportLeftX - 400 ||
          ribbon.startX > viewportRightX + 400)
      ) {
        continue;
      }
      const maxUsableWidth = Math.max(0, ribbon.width - horizontalMargin * 2);
      if (reg.dirty || reg.cachedWidth === 0) {
        reg.cachedWidth = contentEl.offsetWidth || 0;
      }
      const pillWidth = Math.min(maxUsableWidth, reg.cachedWidth);
      if (pillWidth <= 0) continue;

      const minLocalLeft = horizontalMargin;
      const maxLocalLeft = Math.max(
        minLocalLeft,
        ribbon.width - horizontalMargin - pillWidth,
      );
      const localLeft = Math.min(
        maxLocalLeft,
        Math.max(minLocalLeft, viewportLeftX - ribbon.startX),
      );
      const localRight = Math.min(
        ribbon.width - horizontalMargin,
        localLeft + pillWidth,
      );
      const translateX = Math.round((localLeft - horizontalMargin) * 10) / 10;

      if (!reg.dirty && reg.lastTranslateX === translateX) continue;

      const items: Array<{ node: HTMLElement; centreOffset: number }> = [];
      if (ribbon.hasTransitions) {
        const contentBoxLeft = contentEl.getBoundingClientRect().left;
        const followNodes = contentEl.querySelectorAll<HTMLElement>(
          ".timeline-rail-artwork, .timeline-ribbon-char, .timeline-ribbon-token, .timeline-rail-servant-slot:not([hidden]), .timeline-rail-servants-more",
        );
        for (const node of followNodes) {
          const nodeRect = node.getBoundingClientRect();
          if (nodeRect.width <= 0) continue;
          items.push({
            node,
            centreOffset: nodeRect.left - contentBoxLeft + nodeRect.width / 2,
          });
        }
      }

      measured.push({ reg, localLeft, localRight, translateX, items });
    }

    for (const { reg, localLeft, localRight, translateX, items } of measured) {
      const { ribbon, pillPathEl, pillAccentEl, clipEl, contentEl, baseMidY } =
        reg;
      contentEl.style.transform = `translate3d(${translateX.toFixed(1)}px, 0, 0)`;
      reg.lastTranslateX = translateX;
      reg.dirty = false;

      if (!ribbon.hasTransitions) {
        if (clipEl?.style.clipPath) {
          clipEl.style.clipPath = "";
        }
        continue;
      }
      if (!pillPathEl || !pillAccentEl) continue;

      const sub = buildRibbonSubPath({
        ribbon,
        localLeft,
        localRight,
        verticalInset:
          ribbon.minSlotHeight <= 24 ? 0 : ribbon.minSlotHeight <= 28 ? 1 : 2,
      });
      pillPathEl.setAttribute("d", sub.path);
      pillAccentEl.setAttribute("x", String(localLeft));
      pillAccentEl.setAttribute("y", String(sub.leftTop));
      pillAccentEl.setAttribute("height", String(sub.leftHeight));
      if (clipEl) {
        clipEl.style.clipPath = `path("${sub.path}")`;
      }

      const contentWorldLeft = ribbon.startX + localLeft;
      for (const { node, centreOffset } of items) {
        const itemWorldX = contentWorldLeft + centreOffset;
        const band = evaluateRibbonBandAtX(ribbon, itemWorldX);
        const midY = band.midY - ribbon.bboxTop;
        node.style.transform = `translateY(${(midY - baseMidY).toFixed(2)}px)`;
      }
    }
  }, [ledgerRef, scrollRef]);

  const scheduleStickySync = useCallback(() => {
    if (stickySyncFrameRef.current !== null) return;
    stickySyncFrameRef.current = requestAnimationFrame(() => {
      stickySyncFrameRef.current = null;
      syncStickyRibbons();
    });
  }, [syncStickyRibbons]);

  const registerStickyRibbon = useCallback(
    (key: string, registration: StickyRibbonRegistration | null) => {
      const previous = stickyRibbonsRef.current.get(key);
      if (previous) {
        stickyElToRegRef.current.delete(previous.contentEl);
        stickyResizeObserverRef.current?.unobserve(previous.contentEl);
      }
      if (registration) {
        stickyRibbonsRef.current.set(key, registration);
        stickyElToRegRef.current.set(registration.contentEl, registration);
        if (
          !stickyResizeObserverRef.current &&
          typeof ResizeObserver !== "undefined"
        ) {
          stickyResizeObserverRef.current = new ResizeObserver((entries) => {
            let changed = false;
            for (const entry of entries) {
              const reg = stickyElToRegRef.current.get(entry.target);
              if (reg) {
                reg.dirty = true;
                changed = true;
              }
            }
            if (changed) scheduleStickySync();
          });
        }
        stickyResizeObserverRef.current?.observe(registration.contentEl);
        scheduleStickySync();
      } else {
        stickyRibbonsRef.current.delete(key);
      }
    },
    [scheduleStickySync],
  );

  useEffect(() => {
    return () => {
      stickyResizeObserverRef.current?.disconnect();
      stickyResizeObserverRef.current = null;
      if (stickySyncFrameRef.current !== null) {
        cancelAnimationFrame(stickySyncFrameRef.current);
        stickySyncFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    for (const reg of stickyRibbonsRef.current.values()) {
      reg.dirty = true;
    }
    scheduleStickySync();
  }, [categoryRailCompact, ribbonLayouts, scheduleStickySync]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const onPassiveScroll = () => {
      const frozenTrack = frozenCategoryTrackRef.current;
      if (frozenTrack) {
        const top = scroll.scrollTop;
        frozenTrack.style.transform =
          top > 0 ? `translate3d(0, ${-top}px, 0)` : "";
      }
      scheduleStickySync();
    };
    onPassiveScroll();
    scroll.addEventListener("scroll", onPassiveScroll, { passive: true });
    return () => {
      scroll.removeEventListener("scroll", onPassiveScroll);
    };
  }, [scheduleStickySync, scrollRef]);
  const pan = useRef<{
    pointerId: number;
    x: number;
    left: number;
    moved: boolean;
    frame: number | null;
    targetLeft: number;
  } | null>(null);
  useEffect(() => {
    return () => {
      if (pan.current?.frame !== null && pan.current?.frame !== undefined) {
        cancelAnimationFrame(pan.current.frame);
      }
      pan.current = null;
    };
  }, []);
  const stopPan = (element: HTMLDivElement) => {
    const moved = pan.current?.moved === true;
    if (pan.current?.frame !== null && pan.current?.frame !== undefined) {
      cancelAnimationFrame(pan.current.frame);
    }
    pan.current = null;
    delete element.dataset.panning;
    if (moved) {
      const suppressClick = (clickEvent: MouseEvent) => {
        clickEvent.preventDefault();
        clickEvent.stopPropagation();
      };
      window.addEventListener("click", suppressClick, {
        capture: true,
        once: true,
      });
      requestAnimationFrame(() => {
        window.removeEventListener("click", suppressClick, { capture: true });
      });
    }
  };

  return (
    <TimelineTooltipHost
      frameRef={scrollFrameRef}
      scrollRef={scrollRef}
      categoryRailCompact={categoryRailCompact}
    >
      <div
        ref={scrollRef}
        className="timeline-scroll"
        role="region"
        aria-label="Two-year schedule. Scroll horizontally through dates."
        aria-busy={loadingWindowIndex !== null}
        tabIndex={0}
        onScroll={onScroll}
        onPointerDown={(event) => {
          pan.current = null;
          const rect = event.currentTarget.getBoundingClientRect();
          if (
            event.button !== 0 ||
            event.pointerType !== "mouse" ||
            !(event.target instanceof Element) ||
            !event.target.closest(".timeline-ledger") ||
            event.target.closest(
              "a, input, select, textarea, [contenteditable], summary, .timeline-start-cell",
            ) ||
            event.clientX >= rect.left + event.currentTarget.clientWidth ||
            event.clientY >= rect.top + event.currentTarget.clientHeight
          )
            return;
          pan.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            left: event.currentTarget.scrollLeft,
            moved: false,
            frame: null,
            targetLeft: event.currentTarget.scrollLeft,
          };
        }}
        onPointerMove={(event) => {
          const drag = pan.current;
          if (drag?.pointerId !== event.pointerId || !(event.buttons & 1))
            return;
          const distance = drag.x - event.clientX;
          const scroll = event.currentTarget;
          if (!drag.moved) {
            if (Math.abs(distance) <= 6) return;
            drag.moved = true;
            scroll.setPointerCapture(event.pointerId);
            scroll.dataset.panning = "true";
          }
          drag.targetLeft = drag.left + distance;
          drag.frame ??= requestAnimationFrame(() => {
            drag.frame = null;
            scroll.scrollLeft = drag.targetLeft;
          });
        }}
        onPointerUp={(event) => {
          if (pan.current?.pointerId === event.pointerId) {
            stopPan(event.currentTarget);
          }
        }}
        onPointerCancel={(event) => {
          if (pan.current?.pointerId === event.pointerId) {
            stopPan(event.currentTarget);
          }
        }}
        onPointerLeave={(event) => {
          if (
            pan.current?.pointerId === event.pointerId &&
            !event.currentTarget.hasPointerCapture(event.pointerId)
          ) {
            stopPan(event.currentTarget);
          }
        }}
        onLostPointerCapture={(event) => {
          if (pan.current?.pointerId === event.pointerId) {
            stopPan(event.currentTarget);
          }
        }}
      >
        <div ref={ledgerRef} className="timeline-ledger" style={gridStyle}>
          <TimelineQuickSetup
            mainStoryWarId={mainStoryWarId}
            totalLogins={totalLogins}
            reservePulls={reservePulls}
            autoConvertFragments={autoConvertFragments}
            includeMonthlyTickets={includeMonthlyTickets}
            includeWeeklyMissions={includeWeeklyMissions}
            onMainStoryChange={onMainStoryChange}
            onTotalLoginsChange={onTotalLoginsChange}
            onReservePullsChange={onReservePullsChange}
            onAutoConvertFragmentsChange={onAutoConvertFragmentsChange}
            onMonthlyTicketsChange={onMonthlyTicketsChange}
            onWeeklyMissionsChange={onWeeklyMissionsChange}
            onOpenSettings={onOpenSettings}
            onOpenHelp={onOpenHelp}
          />
          {availability?.ranges.map((range) => {
            const first = range.start > allDays[0]! ? range.start : allDays[0]!;
            const last =
              range.end < allDays.at(-1)! ? range.end : allDays.at(-1)!;
            if (last < first) return null;
            return (
              <span
                key={`availability:${first}:${last}`}
                className="timeline-availability-day-column"
                data-estimated={range.estimated}
                aria-hidden="true"
                style={{
                  left:
                    calendarDayDistance(allDays[0]!, first) *
                    timelineLayout.dayWidth,
                  width:
                    (calendarDayDistance(first, last) + 1) *
                    timelineLayout.dayWidth,
                }}
              />
            );
          })}
          {visibleDays.map((day, index) => {
            const marker = changeMarkers.days.get(day);
            return marker ? (
              <span
                key={`change:${day}`}
                className="timeline-personal-day-column"
                data-personal-change={personalChangeKind(marker)}
                style={{
                  left: (index + viewportStart) * timelineLayout.dayWidth,
                  width: timelineLayout.dayWidth,
                }}
                aria-hidden="true"
              />
            ) : null;
          })}
          {!timelineLoadingComplete && loadingWindowIndex !== null ? (
            <span className="timeline-loading-edge" aria-hidden="true" />
          ) : null}
          {selectedDayIndex >= 0 ? (
            <span
              className="timeline-selected-day-column"
              style={{
                left: selectedDayIndex * timelineLayout.dayWidth,
                width: timelineLayout.dayWidth,
              }}
              aria-hidden="true"
            />
          ) : null}
          <DateAxisTrack
            days={visibleDays}
            startIndex={viewportStart}
            dayLabels={dayLabels}
            summonSessionsByDay={forecastSessionsByDay}
            dayMarkers={changeMarkers.days}
            selectedDay={selectedDay}
            isChoosingSummonDate={isChoosingSummonDate}
            staleSnapshotDate={staleSnapshotDate}
            today={today}
            onReanchorBalances={onReanchorBalances}
            onSelectDay={onSelectDay}
          />

          {layouts
            .filter(({ category }) => category !== "INCOME_SOURCE")
            .map((layout) => (
              <CategoryRow
                key={layout.category}
                layout={layout}
                classicStacking={classicStacking}
                ribbonLayout={
                  ribbonLayouts
                    ? layout.category === "EVENT"
                      ? ribbonLayouts.EVENT
                      : layout.category === "SUMMONING_CAMPAIGN"
                        ? ribbonLayouts.SUMMONING_CAMPAIGN
                        : undefined
                    : undefined
                }
                viewportStart={viewportStart}
                viewportEnd={viewportStart + visibleDays.length}
                selectedKey={selectedKey}
                markers={changeMarkers.entries}
                wishlistByKey={wishlistByKey}
                pullBudgets={
                  layout.category === "SUMMONING_CAMPAIGN"
                    ? pullBudgets
                    : undefined
                }
                eventRewardsByKey={
                  layout.category === "EVENT" ? eventRewardsByKey : undefined
                }
                today={today}
                availability={
                  layout.category === "SUMMONING_CAMPAIGN"
                    ? availability
                    : undefined
                }
                timeZone={timeZone}
                onSelect={onSelectEntry}
                onPlan={
                  layout.category === "SUMMONING_CAMPAIGN"
                    ? onOpenRailPlan
                    : undefined
                }
                onRegisterStickyRibbon={registerStickyRibbon}
              />
            ))}
          <TimelinePullForecast
            days={visibleDays}
            startIndex={viewportStart}
            display={pullDisplay}
            budgets={pullBudgets}
            start={startPullBudget}
            selectedDay={selectedDay}
            sessionsByDay={forecastSessionsByDay}
            sessionBalances={sessionBalances}
            incomeCells={incomeCells}
            startingBalances={startingBalances}
            autoConvertFragments={autoConvertFragments}
            dayMarkers={changeMarkers.days}
            shortfallIds={planShortfalls}
            reserveWarningDays={reserveWarningDays}
            onOpenPlan={onOpenPlan}
            onSelect={onSelectDay}
          />
          <TimelineIncomeLedger
            days={visibleDays}
            startIndex={viewportStart}
            cells={incomeCells}
            selectedKey={selectedIncomeKey}
            markers={changeMarkers.cells}
            resources={visibleResources}
            startingBalances={startingBalances}
            onSaveStartingBalance={onSaveStartingBalance}
            onSelect={onSelectIncomeCell}
          />
        </div>
      </div>

      <div className="timeline-frozen-date">
        <span className="timeline-frozen-date-label" aria-hidden="true">
          {monthYearFormat.format(new Date(`${visibleMonth}-01T12:00:00Z`))}
        </span>
        {onToggleCategoryRailCompact ? (
          <button
            id="timeline-rail-toggle"
            type="button"
            className="timeline-rail-compact-btn"
            aria-label={
              categoryRailCompact
                ? "Expand row labels sidebar"
                : "Compact row labels sidebar"
            }
            aria-expanded={!categoryRailCompact}
            data-timeline-tooltip={
              categoryRailCompact
                ? "Expand sidebar\nShow full row labels. Shortcut: ["
                : "Compact sidebar\nFree up space for dates. Shortcut: ["
            }
            onClick={onToggleCategoryRailCompact}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
              <path d="M6 2.5v11" />
              {categoryRailCompact ? (
                <path d="M9.25 6.25 11 8 9.25 9.75" />
              ) : (
                <path d="M11 6.25 9.25 8 11 9.75" />
              )}
            </svg>
            {!categoryRailCompact ? <span>Compact</span> : null}
          </button>
        ) : null}
      </div>
      <div className="timeline-frozen-categories">
        <div
          ref={frozenCategoryTrackRef}
          className="timeline-frozen-category-track"
        >
          {(
            [
              "EVENT",
              "SUMMONING_CAMPAIGN",
              "TOTAL_PULLS",
              "INCOME_SOURCE",
            ] as const
          ).map((category) => (
            <div
              key={category}
              className="timeline-category-label"
              data-category={category}
            >
              {category === "TOTAL_PULLS" ? (
                <div className="timeline-pull-rail-label">
                  <div className="timeline-pull-rail-heading">
                    <span data-short-label="Pulls">Total pulls</span>
                    <button
                      type="button"
                      className="timeline-pull-info"
                      aria-label="About total pulls"
                      aria-describedby="timeline-pull-forecast-help"
                      data-timeline-tooltip={`Total pulls\n${pullForecastHelp}`}
                      data-timeline-tooltip-toggle="true"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        aria-hidden="true"
                      >
                        <circle cx="8" cy="8" r="6.5" />
                        <path d="M8 7.25v4" strokeLinecap="round" />
                        <circle
                          cx="8"
                          cy="4.75"
                          r="0.75"
                          fill="currentColor"
                          stroke="none"
                        />
                      </svg>
                    </button>
                    <span id="timeline-pull-forecast-help" className="sr-only">
                      {pullForecastHelp}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="timeline-rail-resources-toggle"
                    aria-expanded={visibleResources.length > 0}
                    aria-label={
                      visibleResources.length > 0
                        ? "Hide resource details"
                        : "Show resource details"
                    }
                    data-timeline-tooltip={
                      categoryRailCompact
                        ? visibleResources.length > 0
                          ? "Hide resource rows"
                          : "Show resource rows"
                        : undefined
                    }
                    onClick={() =>
                      onToggleResourceDetails(visibleResources.length === 0)
                    }
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 4.5 6 7.5 9 4.5" />
                    </svg>
                    <span>Resources</span>
                  </button>
                </div>
              ) : category === "INCOME_SOURCE" ? (
                <div className="timeline-income-labels">
                  {visibleResources.map((itemType) => (
                    <span key={itemType} data-resource={itemType}>
                      <Image
                        className="timeline-income-resource-icon"
                        src={incomeResourceIcons[itemType]}
                        alt=""
                        width={timelineLayout.incomeResourceIconSize}
                        height={timelineLayout.incomeResourceIconSize}
                        loading="eager"
                      />
                      <b data-short-label={shortResourceLabels[itemType]}>
                        {incomeResourceLabels[itemType]}
                      </b>
                    </span>
                  ))}
                </div>
              ) : (
                <span
                  className="timeline-category-heading-text"
                  data-short-label={
                    category === "SUMMONING_CAMPAIGN" ? "Banners" : undefined
                  }
                >
                  {categoryNames[category]}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </TimelineTooltipHost>
  );
});
