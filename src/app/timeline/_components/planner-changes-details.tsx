"use client";
import { Fragment, useMemo, useRef, useState } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { useServantLinkPreference } from "~/app/_components/servant-link-preference-provider";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { servantThumbnailSizes } from "../_lib/timeline-layout-config";
import { ResourceIcon, ResourceLabel } from "./resource-label";
import { SummonBalanceRows } from "./summon-balance-rows";
import {
  formatCalendarDay,
  formatInt,
  formatShortCalendarDay,
  shortTimeZoneLabel,
} from "../_lib/schedule-date";
import {
  excludedGroupResourceTotals,
  filterExcludedRewardGroups,
  groupExcludedRewards,
  type ExcludedRewardFilter,
  type ExcludedRewardSort,
} from "../_lib/excluded-rewards";
import type { RewardPreferences } from "../_lib/reward-preferences";
import {
  compareSummonSessions,
  type SummonSession,
} from "../_lib/summon-session";
import {
  calculateSummonCost,
  forecastPullBudget,
  formatSummonRollBreakdown,
  paidSummonsPerMulti,
  standardSsrOdds,
  summonPityThreshold,
} from "../_lib/summon-cost";
import {
  findEarliestAffordableSummonDay,
  summonSessionBalances,
} from "../_lib/income-ledger";
import type { IncomeLedgerCell } from "../_lib/income-ledger";
import { englishRewardLabel } from "../_lib/reward-labels";
import {
  calendarDayDistance,
  calendarDayKey,
  calendarDays,
} from "../_lib/schedule-layout";
import type { RewardChoiceDetails } from "./use-reward-choice-details";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
import {
  formatDisambiguatedServantLabel,
  normaliseServantClassName,
  servantExternalLink,
  type FeaturedServant,
} from "~/shared/featured-servants";
import {
  defaultPaidSqCost,
  isPaidBannerFormat,
  type BannerFormat,
} from "~/shared/banner-format";
import type { PlayerForecastProfile } from "../_lib/player-forecast";
import { ServantThumbnail } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import type { PullDisplay } from "./timeline-pull-forecast";
import { formatCanvasExportError } from "../_lib/canvas-export-utils";
import { exportPullRoadmapPng } from "../_lib/roadmap-export";
import { isPaidScheduleTitle } from "../_lib/schedule-badges";
import {
  normaliseWishlistKey,
  type WishlistItem,
  type WishlistTier,
} from "../_lib/wishlist";

type PlansSectionFilter = "all" | "summons" | "wishlist" | "rewards";
type SessionHealth =
  | "outside-timeline"
  | "muted"
  | "unavailable"
  | "shortfall"
  | "below-reserve"
  | "pity"
  | "on-track";
type SessionSpine = "on-track" | "shortfall" | "below-reserve" | "muted";
type SessionBadge = {
  label: string;
  tone: "shortfall" | "reserve" | "pity" | "muted";
} | null;

type InterPlanGap =
  | { kind: "saving"; dayGap: number; earnedPulls: number | null }
  | { kind: "overlap" };

type PlansEntry = Pick<
  TimelineSearchEntry,
  "key" | "name" | "startsAt" | "startsAtPrecision"
> & {
  format?: BannerFormat | null;
  featuredServants?: readonly FeaturedServant[];
  campaignAggregate?: boolean;
};

type SessionBalanceSummary =
  ReturnType<typeof summonSessionBalances> extends Map<string, infer V>
    ? V
    : never;

type SessionViewModel = {
  session: SummonSession;
  cost: ReturnType<typeof calculateSummonCost>;
  singles: number;
  outsideTimeline: boolean;
  isMuted: boolean;
  unavailable: boolean;
  isActive: boolean;
  nextPickup?: { day: string; name: string };
  balances?: SessionBalanceSummary;
  hasShortfall: boolean;
  remainingPulls: number | null;
  belowReserve: boolean;
  reachesPity: boolean;
  np1OddsPercent: number;
  earliestAffordableDay: string | null;
  banner?: PlansEntry;
  servant?: FeaturedServant;
  spine: SessionSpine;
  badge: SessionBadge;
};

const WISHLIST_SERVANTS_CAP = 3;

function resolveSessionHealth(flags: {
  outsideTimeline: boolean;
  isMuted: boolean;
  unavailable: boolean;
  hasShortfall: boolean;
  belowReserve: boolean;
  reachesPity: boolean;
}): SessionHealth {
  if (flags.outsideTimeline) return "outside-timeline";
  if (flags.isMuted) return "muted";
  if (flags.unavailable) return "unavailable";
  if (flags.hasShortfall) return "shortfall";
  if (flags.belowReserve) return "below-reserve";
  if (flags.reachesPity) return "pity";
  return "on-track";
}

function resolveSessionPresentation(health: SessionHealth): {
  spine: SessionSpine;
  badge: SessionBadge;
} {
  switch (health) {
    case "outside-timeline":
      return {
        spine: "muted",
        badge: { label: "Outside timeline", tone: "muted" },
      };
    case "muted":
      return { spine: "muted", badge: { label: "Muted", tone: "muted" } };
    case "unavailable":
      return {
        spine: "muted",
        badge: { label: "Unavailable", tone: "muted" },
      };
    case "shortfall":
      return {
        spine: "shortfall",
        badge: { label: "Shortfall", tone: "shortfall" },
      };
    case "below-reserve":
      return {
        spine: "below-reserve",
        badge: { label: "Below reserve", tone: "reserve" },
      };
    case "pity":
    case "on-track":
      return { spine: "on-track", badge: null };
  }
}

function computeInterPlanGap(
  prev: SessionViewModel,
  curr: SessionViewModel,
  autoConvertFragments: boolean,
): InterPlanGap | null {
  const dayGap = calendarDayDistance(prev.session.day, curr.session.day);
  if (dayGap === 0) return { kind: "overlap" };
  if (dayGap < 1) return null;

  let earnedPulls: number | null = null;
  if (prev.balances && curr.balances) {
    if (prev.hasShortfall) {
      const earnedSq = Math.max(
        0,
        curr.balances.before.SAINT_QUARTZ - prev.balances.after.SAINT_QUARTZ,
      );
      const earnedTickets = Math.max(
        0,
        curr.balances.before.SUMMON_TICKET - prev.balances.after.SUMMON_TICKET,
      );
      const earnedFragments = autoConvertFragments
        ? Math.max(
            0,
            curr.balances.before.SAINT_QUARTZ_FRAGMENT -
              prev.balances.after.SAINT_QUARTZ_FRAGMENT,
          )
        : 0;
      earnedPulls = forecastPullBudget(
        earnedSq,
        earnedTickets,
        earnedFragments,
      ).total;
    } else {
      const prevAfterPulls = forecastPullBudget(
        prev.balances.after.SAINT_QUARTZ,
        prev.balances.after.SUMMON_TICKET,
        autoConvertFragments ? prev.balances.after.SAINT_QUARTZ_FRAGMENT : 0,
      ).total;
      const nextBeforePulls = forecastPullBudget(
        curr.balances.before.SAINT_QUARTZ,
        curr.balances.before.SUMMON_TICKET,
        autoConvertFragments ? curr.balances.before.SAINT_QUARTZ_FRAGMENT : 0,
      ).total;
      earnedPulls = Math.max(0, nextBeforePulls - prevAfterPulls);
    }
  }
  return { kind: "saving", dayGap, earnedPulls };
}

function formatPlannedRollCount(
  totalPulls: number,
  spending: SummonSession["spending"],
  startingBonusCount: number,
  pullDisplay: PullDisplay,
): string {
  const pullWord = totalPulls === 1 ? "pull" : "pulls";
  const singleBonuses = Math.floor(
    (spending.quartzSingles + spending.tickets + startingBonusCount) /
      paidSummonsPerMulti,
  );
  const breakdown = formatSummonRollBreakdown({
    multis: spending.multis,
    quartzSingles: spending.quartzSingles,
    tickets: spending.tickets,
    singleBonuses,
  });
  if (pullDisplay === "total") return `${formatInt(totalPulls)} ${pullWord}`;
  if (pullDisplay === "multis") return breakdown;
  return `${formatInt(totalPulls)} ${pullWord} (${breakdown})`;
}

function formatDateGutter(
  day: string,
  fromDay: string,
  throughDay: string,
  outsideTimeline = false,
) {
  const monthDay = formatShortCalendarDay(day);
  const year = day.slice(0, 4);
  const delta = calendarDayDistance(fromDay, day);
  let relative: string;
  if (outsideTimeline) {
    relative = day < fromDay ? "Ended" : "Outside range";
  } else if (delta < 0) {
    relative = "Ended";
  } else if (delta === 0) {
    relative = "Today";
  } else if (day > throughDay) {
    relative = "Outside range";
  } else {
    relative = `In ${formatInt(delta)}d`;
  }
  return { monthDay, year, relative };
}

function formatShortfallSummary(after: {
  SAINT_QUARTZ: number;
  SUMMON_TICKET: number;
  SAINT_QUARTZ_FRAGMENT: number;
}): string {
  const parts: string[] = [];
  if (after.SAINT_QUARTZ < 0) {
    parts.push(`−${formatInt(Math.abs(after.SAINT_QUARTZ))} SQ`);
  }
  if (after.SUMMON_TICKET < 0) {
    const count = Math.abs(after.SUMMON_TICKET);
    parts.push(`−${formatInt(count)} ${count === 1 ? "ticket" : "tickets"}`);
  }
  if (after.SAINT_QUARTZ_FRAGMENT < 0) {
    const count = Math.abs(after.SAINT_QUARTZ_FRAGMENT);
    parts.push(
      `−${formatInt(count)} ${count === 1 ? "fragment" : "fragments"}`,
    );
  }
  return parts.length > 0 ? `Shortfall (${parts.join(", ")})` : "Shortfall";
}

function SummonPlanRow({
  model,
  gap,
  fromDay,
  throughDay,
  effectiveDate,
  pullDisplay,
  reservePulls,
  opening,
  confirmingDelete,
  onArmDelete,
  onCancelDelete,
  onOpenSession,
  onOpenSessionBanner,
  onDeleteSession,
  onOpenNextPickup,
  onToggleMuted,
}: {
  model: SessionViewModel;
  gap: InterPlanGap | null;
  fromDay: string;
  throughDay: string;
  effectiveDate: string;
  pullDisplay: PullDisplay;
  reservePulls: number;
  opening: boolean;
  confirmingDelete: boolean;
  onArmDelete: (sessionId: string) => void;
  onCancelDelete: () => void;
  onOpenSession: (session: SummonSession) => void;
  onOpenSessionBanner?: (session: SummonSession) => void;
  onDeleteSession?: (sessionId: string) => void;
  onOpenNextPickup?: (session: SummonSession) => void;
  onToggleMuted?: (session: SummonSession, muted: boolean) => void;
}) {
  const {
    session,
    cost,
    outsideTimeline,
    isMuted,
    unavailable,
    nextPickup,
    balances,
    hasShortfall,
    remainingPulls,
    belowReserve,
    reachesPity,
    np1OddsPercent,
    earliestAffordableDay,
    banner,
    servant,
    spine,
    badge,
  } = model;

  const rail = formatDateGutter(
    session.day,
    fromDay,
    throughDay,
    outsideTimeline,
  );
  const rollCountText = formatPlannedRollCount(
    cost.totalResults,
    session.spending,
    session.startingBonusCount,
    pullDisplay,
  );
  const pityCount = Math.floor(
    (cost.totalResults + session.startingGuaranteedCount) / summonPityThreshold,
  );
  const { formatServantName } = useCommunitySpellings();
  const { preference: servantLinkPreference } = useServantLinkPreference();
  const displayTargetName = formatServantName(session.target.name);
  const externalLink = servant
    ? servantExternalLink(
        servant,
        formatServantName(servant.name),
        servantLinkPreference,
      )
    : null;
  const displayClassName = normaliseServantClassName(servant?.className);
  const rarity = servant?.rarity ?? null;

  const servantIdentityContent = (
    <>
      <ServantThumbnail
        url={servant?.thumbnailUrl}
        name={displayTargetName}
        size={servantThumbnailSizes.card}
        responsive
      />
      <span className="timeline-plans-servant-body">
        <span className="timeline-plans-servant-name">{displayTargetName}</span>
        {rarity !== null || displayClassName ? (
          <span className="timeline-plans-servant-meta">
            {rarity !== null ? (
              <span className="timeline-rarity-tag" data-rarity={rarity}>
                ★{rarity}
              </span>
            ) : null}
            {displayClassName ? (
              <span className="timeline-plans-servant-class">
                {displayClassName}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <Fragment>
      {gap ? (
        <li className="timeline-plans-gap-row" data-gap-kind={gap.kind}>
          <div aria-hidden="true" />
          <div className="timeline-plans-spine-col" aria-hidden="true">
            <span
              className="timeline-plans-gap-dot"
              data-gap-kind={gap.kind === "overlap" ? "overlap" : undefined}
            />
          </div>
          <div className="timeline-plans-gap-label">
            {gap.kind === "overlap"
              ? "Same day"
              : `+${formatInt(gap.dayGap)} ${gap.dayGap === 1 ? "day" : "days"} between plans${
                  gap.earnedPulls !== null
                    ? ` · +${formatInt(gap.earnedPulls)} ${gap.earnedPulls === 1 ? "pull" : "pulls"} earned`
                    : ""
                }`}
          </div>
        </li>
      ) : null}
      <li
        className="timeline-plans-swiss-row"
        data-change="summon"
        data-spine={spine}
        data-muted={isMuted ? "true" : undefined}
      >
        <div className="timeline-plans-date-rail">
          <time dateTime={session.day} className="timeline-plans-rail-day">
            {rail.monthDay}
          </time>
          <span className="timeline-plans-rail-year">{rail.year}</span>
          <span className="timeline-plans-rail-rel">{rail.relative}</span>
        </div>
        <div className="timeline-plans-spine-col" aria-hidden="true">
          <span className="timeline-plans-spine-dot" data-spine={spine} />
        </div>
        <div className="timeline-plans-content-col">
          <div className="timeline-plans-card-body">
            <div className="timeline-plans-card-header">
              {onOpenSessionBanner && !outsideTimeline ? (
                <button
                  type="button"
                  className="timeline-plans-card-title-btn"
                  disabled={opening}
                  onClick={() => onOpenSessionBanner(session)}
                >
                  {session.banner.name}
                </button>
              ) : (
                <span className="timeline-plans-card-title">
                  {session.banner.name}
                </span>
              )}
              {badge ? (
                <span
                  className="timeline-plans-health-badge"
                  data-tone={badge.tone}
                  data-below-reserve={
                    badge.tone === "reserve" ? "true" : undefined
                  }
                >
                  {badge.label}
                </span>
              ) : null}
            </div>

            <div className="timeline-plans-metrics-line">
              <strong className="timeline-plans-rolls-count">
                {rollCountText}
              </strong>
              {!isMuted && !unavailable && !outsideTimeline ? (
                <>
                  <span
                    className="timeline-plans-metric-sep"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  {reachesPity ? (
                    <span
                      className={
                        hasShortfall || belowReserve
                          ? "timeline-plans-metric-neutral"
                          : "timeline-plans-metric-pity"
                      }
                    >
                      {pityCount >= 2
                        ? `Pity ×${pityCount}`
                        : "100% NP1 (Pity)"}
                    </span>
                  ) : (
                    <span className="timeline-plans-metric-muted">
                      ~{np1OddsPercent}% NP1
                    </span>
                  )}
                </>
              ) : null}
              {hasShortfall && balances ? (
                <>
                  <span
                    className="timeline-plans-metric-sep"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="timeline-plans-metric-shortfall">
                    {formatShortfallSummary(balances.after)}
                  </span>
                  {earliestAffordableDay ? (
                    <>
                      <span
                        className="timeline-plans-metric-sep"
                        aria-hidden="true"
                      >
                        ·
                      </span>
                      <span className="timeline-plans-metric-muted">
                        Affordable {formatCalendarDay(earliestAffordableDay)}
                      </span>
                    </>
                  ) : null}
                </>
              ) : belowReserve && remainingPulls !== null ? (
                <>
                  <span
                    className="timeline-plans-metric-sep"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span
                    className="timeline-plans-metric-reserve"
                    data-below-reserve="true"
                  >
                    {formatInt(remainingPulls)}{" "}
                    {remainingPulls === 1 ? "pull" : "pulls"} left (below{" "}
                    {formatInt(reservePulls)} reserve)
                  </span>
                </>
              ) : !isMuted &&
                !unavailable &&
                !outsideTimeline &&
                remainingPulls !== null ? (
                <>
                  <span
                    className="timeline-plans-metric-sep"
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className="timeline-plans-metric-muted">
                    {formatInt(remainingPulls)}{" "}
                    {remainingPulls === 1 ? "pull" : "pulls"} left
                  </span>
                </>
              ) : null}
            </div>

            <div className="timeline-plans-servant-row">
              {onOpenSessionBanner && !outsideTimeline ? (
                <button
                  type="button"
                  className="timeline-plans-servant-trigger"
                  disabled={opening}
                  onClick={() => onOpenSessionBanner(session)}
                  aria-label={`Jump to ${session.banner.name} (${displayTargetName})`}
                >
                  {servantIdentityContent}
                </button>
              ) : (
                <div className="timeline-plans-servant-trigger">
                  {servantIdentityContent}
                </div>
              )}

              {(session.target.servantId !== null && servant) ||
              externalLink ? (
                <div className="timeline-plans-servant-utils">
                  {session.target.servantId !== null && servant ? (
                    <ServantShareButton
                      servantId={servant.id}
                      servantName={servant.name}
                      displayName={formatDisambiguatedServantLabel(
                        formatServantName(servant.name),
                        servant.className,
                      )}
                      variant="pill"
                      className="timeline-plans-util-btn"
                    />
                  ) : null}
                  {externalLink ? (
                    <a
                      className="timeline-plans-util-btn btn-external-quiet"
                      href={externalLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={externalLink.ariaLabel}
                    >
                      {externalLink.label} <span aria-hidden="true">↗</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="timeline-plans-ledger-slot">
              {banner?.campaignAggregate ? (
                <p className="timeline-plans-notice">
                  This plan uses a combined campaign. Check the pickup dates
                  before editing.
                </p>
              ) : null}

              {isMuted ? (
                <p className="timeline-plans-muted-ledger">
                  Excluded from forecast · {rollCountText} planned
                </p>
              ) : balances ? (
                <SummonBalanceRows
                  before={balances.before}
                  after={balances.after}
                  cost={cost}
                  ariaLabel={`Resources for ${displayTargetName}`}
                  includeSrLabels
                />
              ) : unavailable ? (
                <div className="timeline-plans-unavailable-block">
                  <p className="timeline-plans-notice">
                    Pickup unavailable on this date. Excluded from the forecast.
                  </p>
                  {nextPickup && onOpenNextPickup ? (
                    <button
                      type="button"
                      className="timeline-plans-action-btn"
                      disabled={opening}
                      aria-label={`Jump to next available pickup for ${displayTargetName} on ${nextPickup.day}`}
                      onClick={() => onOpenNextPickup(session)}
                    >
                      Next pickup ({formatCalendarDay(nextPickup.day)})
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="timeline-plans-fallback-ledger">
                  <p className="timeline-plans-notice">
                    {formatInt(cost.quartzSpent)} SQ ·{" "}
                    {formatInt(cost.ticketsSpent)}{" "}
                    {cost.ticketsSpent === 1 ? "ticket" : "tickets"}
                    {cost.fragmentsConverted
                      ? ` · ${formatInt(cost.fragmentsConverted)} fragments converted`
                      : ""}
                  </p>
                  <p className="timeline-plans-notice">
                    {outsideTimeline
                      ? session.day < fromDay
                        ? "Outside the current timeline. Before/after balances are unavailable before the forecast starting point."
                        : "Outside the current timeline. Before/after balances are outside the current forecast."
                      : session.day < effectiveDate
                        ? "Before/after balances are unavailable before the forecast starting point."
                        : "Before/after balances will appear when forecast income has loaded."}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="timeline-plans-card-footer">
            <div className="timeline-plans-footer-left">
              {session.status === "PLANNED" && onToggleMuted ? (
                <label className="summon-checkbox-field timeline-plans-count-toggle">
                  <input
                    type="checkbox"
                    checked={!session.muted}
                    aria-label={`Count ${displayTargetName} plan on ${session.day} in forecast`}
                    onChange={(event) =>
                      onToggleMuted(session, !event.target.checked)
                    }
                  />
                  Count in forecast
                </label>
              ) : null}
            </div>
            <div className="timeline-plans-footer-actions">
              {outsideTimeline && onDeleteSession ? (
                confirmingDelete ? (
                  <>
                    <button
                      type="button"
                      className="timeline-plans-action-btn timeline-danger-button"
                      data-confirm-danger="true"
                      aria-label={`Confirm remove plan for ${displayTargetName} on ${session.day}`}
                      onClick={() => {
                        onDeleteSession(session.id);
                        onCancelDelete();
                      }}
                    >
                      Confirm remove
                    </button>
                    <button
                      type="button"
                      className="timeline-plans-action-btn"
                      onClick={onCancelDelete}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="timeline-plans-action-btn timeline-danger-button"
                    aria-label={`Remove plan for ${displayTargetName} on ${session.day}`}
                    onClick={() => onArmDelete(session.id)}
                  >
                    Remove
                  </button>
                )
              ) : confirmingDelete && onDeleteSession ? (
                <>
                  <button
                    type="button"
                    className="timeline-plans-action-btn timeline-danger-button"
                    data-confirm-danger="true"
                    aria-label={`Confirm delete plan for ${displayTargetName} on ${session.day}`}
                    onClick={() => {
                      onDeleteSession(session.id);
                      onCancelDelete();
                    }}
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    className="timeline-plans-action-btn"
                    onClick={onCancelDelete}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="timeline-plans-action-btn timeline-plans-action-primary"
                    disabled={opening || outsideTimeline}
                    aria-label={`Edit plan for ${displayTargetName} on ${session.day}`}
                    onClick={() => onOpenSession(session)}
                  >
                    Edit plan
                  </button>
                  {onDeleteSession ? (
                    <button
                      type="button"
                      className="timeline-plans-action-btn timeline-danger-button"
                      aria-label={`Delete plan for ${displayTargetName} on ${session.day}`}
                      onClick={() => onArmDelete(session.id)}
                    >
                      Delete
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      </li>
    </Fragment>
  );
}

function WishlistPlanRow({
  item,
  entry,
  fromDay,
  throughDay,
  pullEstimateForEntry,
  opening,
  planned = false,
  confirmingRemove,
  onArmRemove,
  onCancelRemove,
  onOpenWishlistItem,
  onPlanWishlistItem,
  onRemoveWishlistItem,
}: {
  item: WishlistItem;
  entry?: PlansEntry;
  fromDay: string;
  throughDay: string;
  pullEstimateForEntry?: (
    entry: Pick<TimelineSearchEntry, "startsAt" | "startsAtPrecision">,
  ) => string | undefined;
  opening: boolean;
  planned?: boolean;
  confirmingRemove: boolean;
  onArmRemove: (key: string) => void;
  onCancelRemove: () => void;
  onOpenWishlistItem?: (item: WishlistItem) => void;
  onPlanWishlistItem?: (item: WishlistItem) => void;
  onRemoveWishlistItem?: (key: string) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const isPaidWishlist =
    isPaidScheduleTitle(item.name) || isPaidBannerFormat(entry?.format);
  const startDay = item.startsAtIso.slice(0, 10);
  const rail = formatDateGutter(startDay, fromDay, throughDay, false);
  const paidSqCost = entry?.format ? defaultPaidSqCost(entry.format) : null;
  const pullEstimate =
    !isPaidWishlist && entry && pullEstimateForEntry
      ? pullEstimateForEntry(entry)
      : undefined;
  const featuredServants = entry?.featuredServants ?? [];
  const visibleServants = featuredServants.slice(0, WISHLIST_SERVANTS_CAP);
  const extraServantCount = Math.max(
    0,
    featuredServants.length - visibleServants.length,
  );

  return (
    <li
      className="timeline-plans-swiss-row"
      data-spine={isPaidWishlist ? "paid" : "on-track"}
      data-paid={isPaidWishlist ? "true" : undefined}
    >
      <div className="timeline-plans-date-rail">
        <time dateTime={startDay} className="timeline-plans-rail-day">
          {rail.monthDay}
        </time>
        <span className="timeline-plans-rail-year">{rail.year}</span>
        <span className="timeline-plans-rail-rel">{rail.relative}</span>
      </div>
      <div className="timeline-plans-spine-col" aria-hidden="true">
        <span
          className="timeline-plans-spine-dot"
          data-spine={isPaidWishlist ? "paid" : "on-track"}
        />
      </div>
      <div className="timeline-plans-content-col">
        <div className="timeline-plans-card-header">
          {onOpenWishlistItem ? (
            <button
              type="button"
              className="timeline-plans-card-title-btn"
              disabled={opening}
              onClick={() => onOpenWishlistItem(item)}
            >
              {item.name}
            </button>
          ) : (
            <span className="timeline-plans-card-title">{item.name}</span>
          )}
          <span className="timeline-plans-wishlist-chip" data-tier={item.tier}>
            {item.tier === "MUST_PULL" ? "★ Must-Pull" : "☆ Maybe"}
          </span>
        </div>
        {visibleServants.length > 0 ? (
          <ul className="timeline-plans-wishlist-servants">
            {visibleServants.map((servant) => {
              const displayName = formatServantName(servant.name);
              const displayClass = normaliseServantClassName(servant.className);
              const servantBody = (
                <>
                  <ServantThumbnail
                    url={servant.thumbnailUrl}
                    name={displayName}
                    size={servantThumbnailSizes.row}
                  />
                  <span className="timeline-plans-wishlist-servant-body">
                    <span className="timeline-plans-wishlist-servant-name">
                      {displayName}
                    </span>
                    <span className="timeline-plans-servant-meta">
                      {servant.rarity ? (
                        <span
                          className="timeline-rarity-tag"
                          data-rarity={servant.rarity}
                        >
                          ★{servant.rarity}
                        </span>
                      ) : null}
                      {displayClass ? (
                        <span className="timeline-plans-servant-class">
                          {displayClass}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </>
              );
              return (
                <li
                  key={servant.id}
                  className="timeline-plans-wishlist-servant"
                >
                  {onOpenWishlistItem ? (
                    <button
                      type="button"
                      className="timeline-plans-wishlist-servant-btn"
                      disabled={opening}
                      aria-label={`Jump to ${item.name} (${displayName})`}
                      onClick={() => onOpenWishlistItem(item)}
                    >
                      {servantBody}
                    </button>
                  ) : (
                    servantBody
                  )}
                </li>
              );
            })}
            {extraServantCount > 0 ? (
              <li className="timeline-plans-wishlist-more">
                +{formatInt(extraServantCount)} more featured
              </li>
            ) : null}
          </ul>
        ) : null}
        <div className="timeline-plans-card-footer">
          <div className="timeline-plans-footer-left">
            {isPaidWishlist ? (
              <span className="timeline-plans-paid-chip">
                {paidSqCost ? `${paidSqCost} Paid SQ` : "Paid SQ"}
              </span>
            ) : pullEstimate ? (
              <span className="timeline-plans-wishlist-estimate">
                {pullEstimate}
              </span>
            ) : null}
          </div>
          <div className="timeline-plans-footer-actions">
            {!isPaidWishlist && onPlanWishlistItem ? (
              <button
                type="button"
                className="timeline-plans-action-btn timeline-plans-action-primary"
                disabled={opening}
                aria-label={
                  planned
                    ? `Edit summon plan for ${item.name}`
                    : `Plan summons for ${item.name}`
                }
                onClick={() => onPlanWishlistItem(item)}
              >
                {planned ? "Edit plan" : "Plan"}
              </button>
            ) : null}
            {onOpenWishlistItem ? (
              <button
                type="button"
                className={
                  !isPaidWishlist && onPlanWishlistItem
                    ? "timeline-plans-action-btn"
                    : "timeline-plans-action-btn timeline-plans-action-primary"
                }
                disabled={opening}
                aria-label={`Open ${item.name}`}
                onClick={() => onOpenWishlistItem(item)}
              >
                Open
              </button>
            ) : null}
            {onRemoveWishlistItem ? (
              confirmingRemove ? (
                <>
                  <button
                    type="button"
                    className="timeline-plans-action-btn timeline-danger-button"
                    data-confirm-danger="true"
                    aria-label={`Confirm remove ${item.name} from wishlist`}
                    onClick={() => {
                      onRemoveWishlistItem(item.key);
                      onCancelRemove();
                    }}
                  >
                    Confirm remove
                  </button>
                  <button
                    type="button"
                    className="timeline-plans-action-btn"
                    onClick={onCancelRemove}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="timeline-plans-action-btn timeline-danger-button"
                  aria-label={`Remove ${item.name} from wishlist`}
                  onClick={() => onArmRemove(item.key)}
                >
                  Remove
                </button>
              )
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}

export function PlannerChangesDetails({
  sessions,
  unavailableSessionIds,
  nextPickupBySessionId,
  autoConvertFragments = true,
  pullDisplay = "hybrid",
  preferences,
  rewards,
  ledgerCells,
  entries = [],
  servants = [],
  servantLookupFailed = false,
  onRetryServants,
  forecast,
  status,
  timeZone,
  fromDay,
  throughDay,
  onRetry,
  onOpenSession,
  onOpenSessionBanner,
  onDeleteSession,
  onOpenNextPickup,
  onToggleMuted,
  onOpenReward,
  onResetReward,
  onSetRewardInclusions,
  wishlist = [],
  pullEstimateForEntry,
  onOpenWishlistItem,
  onPlanWishlistItem,
  onRemoveWishlistItem,
  onClose,
}: {
  sessions: readonly SummonSession[];
  unavailableSessionIds?: ReadonlySet<string>;
  nextPickupBySessionId?: ReadonlyMap<string, { day: string; name: string }>;
  autoConvertFragments?: boolean;
  pullDisplay?: PullDisplay;
  preferences: RewardPreferences;
  rewards: readonly RewardChoiceDetails[];
  ledgerCells: ReadonlyMap<string, IncomeLedgerCell>;
  entries?: readonly PlansEntry[];
  servants?: readonly FeaturedServant[];
  servantLookupFailed?: boolean;
  onRetryServants?: () => void;
  forecast?: {
    ready: boolean;
    throughDay: string;
    profile: PlayerForecastProfile | null;
  };
  status: "loading" | "ready" | "error";
  timeZone: string;
  fromDay: string;
  throughDay: string;
  onRetry: () => void;
  onOpenSession: (session: SummonSession) => Promise<void>;
  onOpenSessionBanner?: (session: SummonSession) => Promise<void>;
  onDeleteSession?: (sessionId: string) => void;
  onOpenNextPickup?: (session: SummonSession) => Promise<void>;
  onToggleMuted?: (session: SummonSession, muted: boolean) => void;
  onOpenReward: (
    event: NonNullable<RewardChoiceDetails["event"]>,
  ) => Promise<void>;
  onResetReward: (id: string) => void;
  onSetRewardInclusions?: (
    updates: ReadonlyArray<{ rewardId: string; included: boolean | null }>,
  ) => void;
  wishlist?: readonly WishlistItem[];
  pullEstimateForEntry?: (
    entry: Pick<TimelineSearchEntry, "startsAt" | "startsAtPrecision">,
  ) => string | undefined;
  onOpenWishlistItem?: (item: WishlistItem) => Promise<void>;
  onPlanWishlistItem?: (item: WishlistItem) => Promise<void>;
  onRemoveWishlistItem?: (key: string) => void;
  onSearchServant?: (query: string) => void;
  onClose: () => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const [sectionFilter, setSectionFilter] = useState<PlansSectionFilter>("all");
  const [bodyScrolled, setBodyScrolled] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [wishlistFilter, setWishlistFilter] = useState<"ALL" | WishlistTier>(
    "ALL",
  );
  const [excludedSort, setExcludedSort] =
    useState<ExcludedRewardSort>("pending");
  const [excludedFilter, setExcludedFilter] =
    useState<ExcludedRewardFilter>("all");
  const [excludedOrderEpoch, setExcludedOrderEpoch] = useState(0);
  const excludedOrderRef = useRef<{
    epoch: number;
    groupIds: string[];
    itemIdsByGroup: Record<string, string[]>;
  } | null>(null);
  const [pendingDeleteSessionId, setPendingDeleteSessionId] = useState<
    string | null
  >(null);
  const [pendingRemoveWishlistKey, setPendingRemoveWishlistKey] = useState<
    string | null
  >(null);

  const sessionBalances = useMemo(
    () =>
      forecast?.ready
        ? summonSessionBalances({
            cells: ledgerCells,
            sessions: sessions.filter(
              ({ id, status: sessionStatus, muted }) =>
                !unavailableSessionIds?.has(id) &&
                (sessionStatus !== "PLANNED" || !muted),
            ),
            profile: forecast.profile,
            fromDay,
            throughDay: forecast.throughDay,
          })
        : new Map<string, SessionBalanceSummary>(),
    [
      ledgerCells,
      sessions,
      unavailableSessionIds,
      forecast?.ready,
      forecast?.profile,
      forecast?.throughDay,
      fromDay,
    ],
  );

  const excludedGroups = useMemo(
    () => groupExcludedRewards(ledgerCells, preferences, excludedSort),
    [excludedSort, ledgerCells, preferences],
  );

  const visibleExcludedGroups = useMemo(() => {
    const filtered = filterExcludedRewardGroups(excludedGroups, excludedFilter);
    const snapshot = excludedOrderRef.current;
    if (snapshot?.epoch !== excludedOrderEpoch) {
      excludedOrderRef.current = {
        epoch: excludedOrderEpoch,
        groupIds: filtered.map((group) => group.id),
        itemIdsByGroup: Object.fromEntries(
          filtered.map((group) => [
            group.id,
            group.items.map((item) => item.id),
          ]),
        ),
      };
      return filtered;
    }

    const byGroupId = new Map(filtered.map((group) => [group.id, group]));
    const ordered: typeof excludedGroups = [];
    for (const groupId of snapshot.groupIds) {
      const liveGroup = byGroupId.get(
        groupId as (typeof excludedGroups)[number]["id"],
      );
      if (!liveGroup) continue;
      const itemById = new Map(liveGroup.items.map((item) => [item.id, item]));
      const orderedIds = snapshot.itemIdsByGroup[groupId] ?? [];
      const seen = new Set<string>();
      const items = orderedIds
        .map((id) => {
          seen.add(id);
          return itemById.get(id);
        })
        .filter((item): item is NonNullable<typeof item> => item !== undefined);
      for (const item of liveGroup.items) {
        if (!seen.has(item.id)) items.push(item);
      }
      if (items.length > 0) ordered.push({ ...liveGroup, items });
    }
    for (const group of filtered) {
      if (!snapshot.groupIds.includes(group.id)) ordered.push(group);
    }
    return ordered;
  }, [excludedFilter, excludedGroups, excludedOrderEpoch]);

  const totalPendingExcludedCount = excludedGroups.reduce(
    (sum, group) => sum + group.pendingCount,
    0,
  );
  const totalPendingExcludedSq = excludedGroups.reduce(
    (sum, group) => sum + group.pendingSq,
    0,
  );

  const events = useMemo(() => {
    const map = new Map<string, PlansEntry>();
    for (const entry of entries) {
      map.set(entry.key, entry);
      const normalised = normaliseWishlistKey(entry.key);
      if (normalised !== entry.key && !map.has(normalised)) {
        map.set(normalised, entry);
      }
    }
    return map;
  }, [entries]);

  const servantById = useMemo(
    () => new Map(servants.map((servant) => [servant.id, servant])),
    [servants],
  );

  const { metadata, choices } = useMemo(() => {
    const meta = new Map(rewards.map((reward) => [reward.id, reward]));
    // Keep loaded rewards readable even when the metadata request fails.
    for (const cell of ledgerCells.values()) {
      for (const reward of cell.contributions) {
        if (
          !Object.hasOwn(preferences.includedByRewardId, reward.id) ||
          meta.has(reward.id)
        )
          continue;
        meta.set(reward.id, {
          id: reward.id,
          name: reward.rewardSource.name,
          amount: reward.amount,
          itemType: reward.itemType,
          expectedAt: reward.expectedAt,
          expectedAtPrecision: reward.expectedAtPrecision ?? "EXACT",
          event: reward.rewardSource.event
            ? (events.get(`event:${reward.rewardSource.event.id}`) ?? null)
            : null,
        });
      }
    }
    const sortedChoices = Object.entries(preferences.includedByRewardId).sort(
      ([a], [b]) => {
        const first = meta.get(a)?.expectedAt?.getTime() ?? Infinity;
        const second = meta.get(b)?.expectedAt?.getTime() ?? Infinity;
        return first - second || a.localeCompare(b);
      },
    );
    return { metadata: meta, choices: sortedChoices };
  }, [rewards, ledgerCells, preferences.includedByRewardId, events]);

  const reservePulls = forecast?.profile?.reservePulls ?? 0;

  const sessionModels = useMemo<SessionViewModel[]>(() => {
    const sorted = [...sessions].sort(compareSummonSessions);
    const forecastDays = forecast?.ready
      ? calendarDays(fromDay, forecast.throughDay)
      : [];
    return sorted.map((session) => {
      const cost = calculateSummonCost({
        ...session.spending,
        startingBonusCount: session.startingBonusCount,
      });
      const singles = session.spending.quartzSingles + session.spending.tickets;
      const outsideTimeline = session.day < fromDay || session.day > throughDay;
      const isMuted = session.status === "PLANNED" && Boolean(session.muted);
      const unavailable = Boolean(unavailableSessionIds?.has(session.id));
      const isActive = !isMuted && !unavailable && !outsideTimeline;
      const nextPickup = nextPickupBySessionId?.get(session.id);
      const balances = sessionBalances.get(session.id);
      const hasShortfall = balances
        ? balances.after.SAINT_QUARTZ < 0 ||
          balances.after.SUMMON_TICKET < 0 ||
          balances.after.SAINT_QUARTZ_FRAGMENT < 0
        : false;
      const remainingPulls = balances
        ? forecastPullBudget(
            balances.after.SAINT_QUARTZ,
            balances.after.SUMMON_TICKET,
            autoConvertFragments ? balances.after.SAINT_QUARTZ_FRAGMENT : 0,
          ).total
        : null;
      const belowReserve =
        balances !== undefined &&
        !hasShortfall &&
        reservePulls > 0 &&
        remainingPulls !== null &&
        remainingPulls < reservePulls;
      const reachesPity =
        session.target.guaranteedEligible &&
        cost.totalResults + session.startingGuaranteedCount >=
          summonPityThreshold;
      const rawOddsPercent = reachesPity
        ? 100
        : standardSsrOdds(
            cost.totalResults,
            session.target.rate,
            Number.POSITIVE_INFINITY,
          ) * 100;
      const np1OddsPercent = reachesPity
        ? 100
        : Math.min(99.9, Number(rawOddsPercent.toFixed(1)));
      const earliestAffordableDay =
        hasShortfall && forecast?.ready && forecastDays.length > 0
          ? findEarliestAffordableSummonDay(
              ledgerCells,
              forecast.profile,
              fromDay,
              forecastDays,
              session.day,
              {
                ...session.spending,
                startingBonusCount: session.startingBonusCount,
                autoConvertFragments,
              },
              session,
            )
          : null;
      const banner = events.get(`banner:${session.banner.id}`);
      const servant =
        (session.target.servantId === null
          ? undefined
          : servantById.get(session.target.servantId)) ??
        banner?.featuredServants?.find(
          (candidate) => candidate.id === session.target.servantId,
        );
      const health = resolveSessionHealth({
        outsideTimeline,
        isMuted,
        unavailable,
        hasShortfall,
        belowReserve,
        reachesPity,
      });
      const { spine, badge } = resolveSessionPresentation(health);
      return {
        session,
        cost,
        singles,
        outsideTimeline,
        isMuted,
        unavailable,
        isActive,
        nextPickup,
        balances,
        hasShortfall,
        remainingPulls,
        belowReserve,
        reachesPity,
        np1OddsPercent,
        earliestAffordableDay,
        banner,
        servant,
        spine,
        badge,
      };
    });
  }, [
    sessions,
    forecast?.ready,
    forecast?.throughDay,
    forecast?.profile,
    fromDay,
    throughDay,
    unavailableSessionIds,
    nextPickupBySessionId,
    sessionBalances,
    autoConvertFragments,
    reservePulls,
    ledgerCells,
    events,
    servantById,
  ]);

  const sessionRows = useMemo(() => {
    let prevActive: SessionViewModel | null = null;
    return sessionModels.map((model) => {
      let gap: InterPlanGap | null = null;
      if (model.isActive) {
        if (prevActive) {
          gap = computeInterPlanGap(prevActive, model, autoConvertFragments);
        }
        prevActive = model;
      }
      return { model, gap };
    });
  }, [sessionModels, autoConvertFragments]);

  const filteredWishlist = useMemo(
    () =>
      wishlistFilter === "ALL"
        ? wishlist
        : wishlist.filter((item) => item.tier === wishlistFilter),
    [wishlist, wishlistFilter],
  );

  const timeZoneLabel = useMemo(
    () => shortTimeZoneLabel(timeZone, new Date(`${fromDay}T12:00:00Z`)),
    [timeZone, fromDay],
  );
  const rewardsTabCount = choices.length;
  const showSummons = sectionFilter === "all" || sectionFilter === "summons";
  const showWishlist = sectionFilter === "all" || sectionFilter === "wishlist";
  const showRewards = sectionFilter === "all" || sectionFilter === "rewards";
  const effectiveDate = forecast?.profile?.snapshot.effectiveDate ?? fromDay;

  async function open(action: () => Promise<void>) {
    if (opening) return;
    setOpening(true);
    setError(false);
    try {
      await action();
    } catch {
      setError(true);
    } finally {
      setOpening(false);
    }
  }

  function handleExportImage() {
    if (exportingImage) return;
    setExportingImage(true);
    setExportError(null);
    void (async () => {
      try {
        const activeModels = sessionModels.filter(
          (model) => !model.unavailable && !model.isMuted,
        );
        const activeTheme =
          document.documentElement.dataset.theme === "dark" ? "dark" : "light";
        const starting = {
          quartz: forecast?.profile?.snapshot.balances.SAINT_QUARTZ ?? 0,
          tickets: forecast?.profile?.snapshot.balances.SUMMON_TICKET ?? 0,
          fragments:
            forecast?.profile?.snapshot.balances.SAINT_QUARTZ_FRAGMENT ?? 0,
        };
        const expenses = { quartz: 0, tickets: 0, fragments: 0 };
        let totalPlannedPulls = 0;
        let totalPlannedMultis = 0;
        let totalPlannedSingles = 0;

        const exportItems = activeModels.map((model) => {
          const {
            session,
            cost,
            singles,
            balances,
            hasShortfall,
            remainingPulls,
            belowReserve,
            reachesPity,
            np1OddsPercent,
            earliestAffordableDay,
            servant,
          } = model;
          // Sum net SQ deducted from wallet so TOTAL SPEND reconciles with row SQ
          // deltas without double-counting fragments converted into SQ.
          expenses.quartz += cost.quartzSpent - cost.quartzFromFragments;
          expenses.tickets += cost.ticketsSpent;
          expenses.fragments += cost.fragmentsConverted;
          totalPlannedPulls += cost.totalResults;
          totalPlannedMultis += session.spending.multis;
          totalPlannedSingles += singles;
          const exportStatus = hasShortfall
            ? ("Shortfall" as const)
            : reachesPity
              ? ("Pity ready" as const)
              : ("Odds" as const);
          return {
            day: session.day,
            targetName: formatServantName(session.target.name),
            targetRarity: servant?.rarity,
            targetNextNp: Math.min(6, session.target.startingNp + 1),
            servantClass: servant?.className,
            thumbnailUrl: servant?.thumbnailUrl,
            bannerName: session.banner.name,
            totalPulls: cost.totalResults,
            multis: session.spending.multis,
            singles,
            np1OddsPercent,
            quartzSpent: cost.quartzSpent,
            quartzFromFragments: cost.quartzFromFragments,
            ticketsSpent: cost.ticketsSpent,
            fragmentsConverted: cost.fragmentsConverted,
            before: balances
              ? {
                  quartz: balances.before.SAINT_QUARTZ,
                  tickets: balances.before.SUMMON_TICKET,
                  fragments: balances.before.SAINT_QUARTZ_FRAGMENT,
                }
              : undefined,
            after: balances
              ? {
                  quartz: balances.after.SAINT_QUARTZ,
                  tickets: balances.after.SUMMON_TICKET,
                  fragments: balances.after.SAINT_QUARTZ_FRAGMENT,
                }
              : undefined,
            shortfallQuartz:
              balances && balances.after.SAINT_QUARTZ < 0
                ? Math.abs(balances.after.SAINT_QUARTZ)
                : undefined,
            shortfallTickets:
              balances && balances.after.SUMMON_TICKET < 0
                ? Math.abs(balances.after.SUMMON_TICKET)
                : undefined,
            shortfallFragments:
              balances && balances.after.SAINT_QUARTZ_FRAGMENT < 0
                ? Math.abs(balances.after.SAINT_QUARTZ_FRAGMENT)
                : undefined,
            earliestAffordableDay,
            reserveWarning:
              belowReserve && remainingPulls !== null
                ? { reservePulls, remainingPulls }
                : undefined,
            status: exportStatus,
          };
        });
        expenses.quartz = Math.max(0, expenses.quartz);
        const itemsWithBalances = exportItems.filter(
          (item) => item.before !== undefined && item.after !== undefined,
        );
        const firstBalanced = itemsWithBalances[0];
        const lastBalanced = itemsWithBalances[itemsWithBalances.length - 1];
        const beforeFirst = firstBalanced?.before ?? starting;
        const beforeFirstDay = firstBalanced?.day ?? exportItems[0]?.day;
        const afterFinal = lastBalanced?.after ?? starting;
        const afterFinalDay =
          lastBalanced?.day ?? exportItems[exportItems.length - 1]?.day;
        const exportWishlist = wishlist.map((item) => {
          const entry =
            events.get(item.key) ?? events.get(normaliseWishlistKey(item.key));
          const isPaid =
            isPaidScheduleTitle(item.name) || isPaidBannerFormat(entry?.format);
          const paidSqCost = entry?.format
            ? defaultPaidSqCost(entry.format)
            : null;
          return {
            ...item,
            isPaid,
            paidSqCost,
          };
        });
        await exportPullRoadmapPng({
          theme: activeTheme,
          items: exportItems,
          wishlist: exportWishlist,
          beforeFirst,
          beforeFirstDay,
          expenses,
          totalPlannedPulls,
          totalPlannedMultis,
          totalPlannedSingles,
          afterFinal,
          afterFinalDay,
          referenceDay: fromDay,
          generatedAtLabel: `As of ${formatCalendarDay(fromDay)} · ${timeZoneLabel}`,
        });
      } catch (err: unknown) {
        setExportError(
          formatCanvasExportError(
            err,
            "Could not export the plan image. Try again.",
          ),
        );
      } finally {
        setExportingImage(false);
      }
    })();
  }

  return (
    <TimelinePanel
      className="timeline-saved-plans"
      aria-labelledby="timeline-changes-heading"
    >
      <div
        className="timeline-plans-controls"
        data-scrolled={bodyScrolled ? "true" : undefined}
      >
        <TimelinePanelHeader
          title="Saved plans"
          headingId="timeline-changes-heading"
          onClose={onClose}
          actions={
            sessions.length > 0 || wishlist.length > 0 ? (
              <button
                type="button"
                className="timeline-plans-export-btn"
                disabled={exportingImage}
                aria-busy={exportingImage || undefined}
                aria-label={
                  exportingImage ? "Exporting plan image" : "Export plan image"
                }
                onClick={handleExportImage}
              >
                {exportingImage ? "Exporting…" : "Export PNG"}
              </button>
            ) : null
          }
        />
        <div className="timeline-plans-filter-bar">
          <div
            className="timeline-plans-filter-chips"
            role="group"
            aria-label="Filter saved plans sections"
          >
            {(
              [
                ["all", "All"],
                [
                  "summons",
                  sessions.length > 0
                    ? `Summons (${sessions.length})`
                    : "Summons",
                ],
                [
                  "wishlist",
                  wishlist.length > 0
                    ? `Wishlist (${wishlist.length})`
                    : "Wishlist",
                ],
                [
                  "rewards",
                  rewardsTabCount > 0
                    ? `Rewards (${rewardsTabCount})`
                    : "Rewards",
                ],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="timeline-plans-chip"
                aria-pressed={sectionFilter === value}
                onClick={() => setSectionFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div
        className="timeline-plans-body"
        onScroll={(event) => {
          const next = event.currentTarget.scrollTop > 2;
          if (next !== bodyScrolled) setBodyScrolled(next);
        }}
      >
        {opening ? (
          <p className="timeline-plans-status-msg" role="status">
            Opening the timeline…
          </p>
        ) : null}
        {error ? (
          <p className="timeline-plans-status-msg" role="alert">
            This entry could not open. Try again.
          </p>
        ) : null}
        {exportError ? (
          <p className="timeline-details-message" role="alert">
            {exportError}
          </p>
        ) : null}

        {showSummons ? (
          <section
            className="timeline-plans-section"
            aria-labelledby="timeline-plans-summons-heading"
          >
            <div className="timeline-plans-section-head">
              <h3 id="timeline-plans-summons-heading">
                Summons ({sessions.length})
              </h3>
              <span className="timeline-plans-tz-label">{timeZoneLabel}</span>
            </div>
            {servantLookupFailed ? (
              <div className="timeline-details-message" role="alert">
                <p>
                  Some servant details could not load. Your plans are still
                  saved.
                </p>
                {onRetryServants ? (
                  <button
                    type="button"
                    className="timeline-tonal-button"
                    onClick={onRetryServants}
                  >
                    Retry servant details
                  </button>
                ) : null}
              </div>
            ) : null}
            {sessionRows.length > 0 ? (
              <ol className="timeline-plans-swiss-list">
                {sessionRows.map(({ model, gap }) => (
                  <SummonPlanRow
                    key={model.session.id}
                    model={model}
                    gap={gap}
                    fromDay={fromDay}
                    throughDay={throughDay}
                    effectiveDate={effectiveDate}
                    pullDisplay={pullDisplay}
                    reservePulls={reservePulls}
                    opening={opening}
                    confirmingDelete={
                      pendingDeleteSessionId === model.session.id
                    }
                    onArmDelete={setPendingDeleteSessionId}
                    onCancelDelete={() => setPendingDeleteSessionId(null)}
                    onOpenSession={(session) =>
                      void open(() => onOpenSession(session))
                    }
                    onOpenSessionBanner={
                      onOpenSessionBanner
                        ? (session) =>
                            void open(() => onOpenSessionBanner(session))
                        : undefined
                    }
                    onDeleteSession={onDeleteSession}
                    onOpenNextPickup={
                      onOpenNextPickup
                        ? (session) =>
                            void open(() => onOpenNextPickup(session))
                        : undefined
                    }
                    onToggleMuted={onToggleMuted}
                  />
                ))}
              </ol>
            ) : (
              <p className="timeline-plans-empty">No saved summons.</p>
            )}
          </section>
        ) : null}

        {showWishlist ? (
          <section
            className="timeline-plans-section"
            aria-labelledby="timeline-plans-wishlist-heading"
          >
            <div className="timeline-plans-section-head">
              <h3 id="timeline-plans-wishlist-heading">
                Wishlist ({wishlist.length})
              </h3>
              {wishlist.length > 0 ? (
                <div
                  className="timeline-plans-filter-chips"
                  role="group"
                  aria-label="Filter wishlist by priority"
                >
                  {(
                    [
                      ["ALL", "All"],
                      ["MUST_PULL", "Must-Pull"],
                      ["MAYBE", "Maybe"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="timeline-plans-chip"
                      aria-pressed={wishlistFilter === value}
                      onClick={() => setWishlistFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            {filteredWishlist.length === 0 ? (
              <p className="timeline-plans-empty">
                {wishlist.length === 0
                  ? "No wishlisted banners yet."
                  : "No wishlist items in this tier."}
              </p>
            ) : (
              <ol className="timeline-plans-swiss-list">
                {filteredWishlist.map((item) => (
                  <WishlistPlanRow
                    key={item.key}
                    item={item}
                    entry={
                      events.get(item.key) ??
                      events.get(normaliseWishlistKey(item.key))
                    }
                    planned={sessions.some(
                      (session) =>
                        `banner:${session.banner.id}` === item.key ||
                        `banner:${session.banner.id}` ===
                          normaliseWishlistKey(item.key) ||
                        session.banner.campaignKey === item.key ||
                        session.banner.campaignKey ===
                          normaliseWishlistKey(item.key),
                    )}
                    fromDay={fromDay}
                    throughDay={throughDay}
                    pullEstimateForEntry={pullEstimateForEntry}
                    opening={opening}
                    confirmingRemove={pendingRemoveWishlistKey === item.key}
                    onArmRemove={setPendingRemoveWishlistKey}
                    onCancelRemove={() => setPendingRemoveWishlistKey(null)}
                    onOpenWishlistItem={
                      onOpenWishlistItem
                        ? (target) =>
                            void open(() => onOpenWishlistItem(target))
                        : undefined
                    }
                    onPlanWishlistItem={
                      onPlanWishlistItem
                        ? (target) =>
                            void open(() => onPlanWishlistItem(target))
                        : undefined
                    }
                    onRemoveWishlistItem={onRemoveWishlistItem}
                  />
                ))}
              </ol>
            )}
          </section>
        ) : null}

        {showRewards && excludedGroups.length > 0 && onSetRewardInclusions ? (
          <section
            className="timeline-plans-section"
            aria-labelledby="timeline-excluded-rewards-heading"
          >
            <div className="timeline-plans-section-head">
              <h3 id="timeline-excluded-rewards-heading" tabIndex={-1}>
                Excluded rewards ({totalPendingExcludedCount} pending
                {totalPendingExcludedSq > 0
                  ? ` · ${formatInt(totalPendingExcludedSq)} SQ`
                  : ""}
                )
              </h3>
            </div>
            <p className="timeline-plans-section-helper">
              Optional or conditional rewards stay excluded from your forecast
              until you include them.
            </p>
            <div className="timeline-excluded-controls">
              <div className="timeline-excluded-control-group">
                <span className="timeline-excluded-control-label">Sort</span>
                <div
                  className="timeline-plans-filter-chips"
                  role="group"
                  aria-label="Sort excluded reward groups"
                >
                  {(
                    [
                      ["pending", "Most pending"],
                      ["sq", "Highest SQ"],
                      ["soonest", "Soonest"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="timeline-plans-chip"
                      aria-pressed={excludedSort === value}
                      onClick={() => {
                        setExcludedSort(value);
                        setExcludedOrderEpoch((epoch) => epoch + 1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="timeline-excluded-control-group">
                <span className="timeline-excluded-control-label">Status</span>
                <div
                  className="timeline-plans-filter-chips"
                  role="group"
                  aria-label="Filter excluded rewards by status"
                >
                  {(
                    [
                      ["all", "All"],
                      ["pending", "Pending"],
                      ["included", "Included"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="timeline-plans-chip"
                      aria-pressed={excludedFilter === value}
                      onClick={() => {
                        setExcludedFilter(value);
                        setExcludedOrderEpoch((epoch) => epoch + 1);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {visibleExcludedGroups.length === 0 ? (
              <p className="timeline-plans-empty">
                {excludedFilter === "pending"
                  ? "All excluded rewards have been reviewed."
                  : "No rewards match this filter."}
              </p>
            ) : (
              <div className="timeline-excluded-groups">
                {visibleExcludedGroups.map((group) => {
                  const badgeParts = excludedGroupResourceTotals(
                    group,
                    excludedFilter === "included" ? "included" : "pending",
                  );
                  return (
                    <details key={group.id} className="timeline-excluded-group">
                      <summary className="timeline-excluded-group-summary">
                        <span className="timeline-excluded-group-title">
                          <strong>{group.label}</strong>
                          <small>
                            {group.includedCount}/{group.items.length} included
                            {group.pendingCount > 0
                              ? ` · ${group.pendingCount} pending`
                              : " · reviewed"}
                          </small>
                        </span>
                        <span className="timeline-excluded-group-end">
                          {badgeParts.length > 0 ? (
                            <span className="timeline-excluded-summary-chip">
                              {badgeParts.map((part) => (
                                <span
                                  key={part.resource}
                                  className="timeline-excluded-summary-part"
                                  data-resource={part.resource}
                                >
                                  <ResourceIcon resource={part.resource} />
                                  {formatInt(part.amount)} {part.label}
                                </span>
                              ))}
                            </span>
                          ) : null}
                          <span
                            className="timeline-excluded-chevron"
                            aria-hidden="true"
                          >
                            ▸
                          </span>
                        </span>
                      </summary>
                      <div className="timeline-excluded-group-body">
                        <p className="summon-helper-text">
                          {group.description}
                        </p>
                        <div className="timeline-reward-decision-actions">
                          <button
                            type="button"
                            disabled={group.items.every(
                              (item) => item.included,
                            )}
                            onClick={() =>
                              onSetRewardInclusions(
                                group.items.map((item) => ({
                                  rewardId: item.id,
                                  included: true,
                                })),
                              )
                            }
                          >
                            Include all
                          </button>
                          <button
                            type="button"
                            disabled={group.items.every(
                              (item) =>
                                !item.included && item.inclusionResolved,
                            )}
                            onClick={() =>
                              onSetRewardInclusions(
                                group.items.map((item) => ({
                                  rewardId: item.id,
                                  included: false,
                                })),
                              )
                            }
                          >
                            Exclude all
                          </button>
                          {group.overrideCount > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                onSetRewardInclusions(
                                  group.items.map((item) => ({
                                    rewardId: item.id,
                                    included: null,
                                  })),
                                )
                              }
                            >
                              Reset
                            </button>
                          ) : null}
                        </div>
                        <ul className="timeline-excluded-item-list">
                          {group.items.map((item) => {
                            const explicitlyExcluded =
                              !item.included && item.inclusionResolved;
                            return (
                              <li
                                key={item.id}
                                className="timeline-excluded-item"
                              >
                                <div className="timeline-excluded-item-info">
                                  <strong>{item.name}</strong>
                                  <span>
                                    <span className="timeline-excluded-item-amount">
                                      +{formatInt(item.amount)}
                                    </span>{" "}
                                    <ResourceLabel
                                      resource={item.itemType}
                                      compact
                                    />{" "}
                                    ·{" "}
                                    <time dateTime={item.day}>
                                      {formatCalendarDay(item.day)}
                                    </time>
                                    {item.eventName
                                      ? ` · ${item.eventName}`
                                      : ""}
                                  </span>
                                  {item.eligibility ? (
                                    <small>{item.eligibility}</small>
                                  ) : null}
                                </div>
                                <div
                                  className="timeline-reward-decision-actions"
                                  role="group"
                                  aria-label={`Inclusion choice for ${item.name}`}
                                >
                                  <button
                                    type="button"
                                    data-selected={
                                      item.included ? "true" : undefined
                                    }
                                    aria-pressed={item.included}
                                    onClick={() =>
                                      onSetRewardInclusions([
                                        {
                                          rewardId: item.id,
                                          included: true,
                                        },
                                      ])
                                    }
                                  >
                                    Include
                                  </button>
                                  <button
                                    type="button"
                                    data-selected={
                                      explicitlyExcluded ? "true" : undefined
                                    }
                                    aria-pressed={explicitlyExcluded}
                                    onClick={() =>
                                      onSetRewardInclusions([
                                        {
                                          rewardId: item.id,
                                          included: false,
                                        },
                                      ])
                                    }
                                  >
                                    Exclude
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {showRewards ? (
          <section
            className="timeline-plans-section"
            aria-labelledby="timeline-plans-overrides-heading"
          >
            <div className="timeline-plans-section-head">
              <h3 id="timeline-plans-overrides-heading">
                Reward overrides ({choices.length})
              </h3>
            </div>
            {choices.length && status === "loading" ? (
              <p className="timeline-plans-status-msg" role="status">
                Loading reward details…
              </p>
            ) : null}
            {status === "error" ? (
              <div className="timeline-details-message" role="alert">
                <p>
                  Some reward details could not load. Your overrides are still
                  saved.
                </p>
                <button
                  type="button"
                  className="timeline-tonal-button"
                  onClick={onRetry}
                >
                  Retry
                </button>
              </div>
            ) : null}
            {choices.length ? (
              <ul className="timeline-plans-overrides-list">
                {choices.map(([id, included]) => {
                  const reward = metadata.get(id);
                  const event = reward?.event;
                  const rewardLabel = reward
                    ? englishRewardLabel(reward.name, {
                        eventName: event?.name,
                      })
                    : "Reward override";
                  return (
                    <li
                      key={id}
                      className="timeline-plans-override-row"
                      data-change="reward"
                    >
                      <div className="timeline-plans-override-info">
                        {reward ? (
                          <>
                            <strong>{rewardLabel}</strong>
                            <span>
                              <span className="timeline-excluded-item-amount">
                                {formatInt(reward.amount)}
                              </span>{" "}
                              <ResourceLabel resource={reward.itemType} /> ·{" "}
                              {included ? "Include" : "Exclude"}
                            </span>
                            <small>
                              {reward.expectedAt
                                ? formatCalendarDay(
                                    calendarDayKey(
                                      reward.expectedAt,
                                      reward.expectedAtPrecision,
                                      timeZone,
                                    ),
                                  )
                                : "No forecast date"}
                            </small>
                          </>
                        ) : (
                          <>
                            <strong>Reward override</strong>
                            <small>
                              {included ? "Include" : "Exclude"} ·{" "}
                              {status === "ready"
                                ? "Reward details unavailable"
                                : "Details not loaded"}
                            </small>
                            <small>Reference: {id}</small>
                          </>
                        )}
                      </div>
                      <div className="timeline-plans-override-actions">
                        {event ? (
                          <button
                            type="button"
                            className="timeline-plans-action-btn timeline-plans-action-primary"
                            disabled={opening}
                            aria-label={`Open ${event.name}`}
                            onClick={() => void open(() => onOpenReward(event))}
                          >
                            Open campaign
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="timeline-plans-action-btn"
                          aria-label={`Reset ${rewardLabel} to default`}
                          onClick={() => onResetReward(id)}
                        >
                          Reset to default
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="timeline-plans-empty">No reward overrides.</p>
            )}
          </section>
        ) : null}
      </div>
    </TimelinePanel>
  );
}
