"use client";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { ResourceIcon, ResourceLabel } from "./resource-label";
import { SummonBalanceRows } from "./summon-balance-rows";
import { formatCalendarDay, formatInt } from "../_lib/schedule-date";
import {
  excludedGroupResourceTotals,
  filterExcludedRewardGroups,
  groupExcludedRewards,
  type ExcludedRewardFilter,
  type ExcludedRewardSort,
} from "../_lib/excluded-rewards";

import { useMemo, useRef, useState } from "react";
import type { RewardPreferences } from "../_lib/reward-preferences";
import {
  compareSummonSessions,
  type SummonSession,
} from "../_lib/summon-session";
import {
  calculateSummonCost,
  forecastPullBudget,
  standardSsrOdds,
  summonPityThreshold,
} from "../_lib/summon-cost";
import {
  findEarliestAffordableSummonDay,
  summonSessionBalances,
} from "../_lib/income-ledger";
import type { IncomeLedgerCell } from "../_lib/income-ledger";
import { englishRewardLabel } from "../_lib/reward-labels";
import { calendarDayKey, calendarDays } from "../_lib/schedule-layout";
import type { RewardChoiceDetails } from "./use-reward-choice-details";
import {
  servantSearchQuery,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import {
  servantAtlasUrl,
  type FeaturedServant,
} from "~/shared/featured-servants";
import type { PlayerForecastProfile } from "../_lib/player-forecast";
import { ServantIdentity } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { formatCanvasExportError } from "../_lib/canvas-export-utils";
import { exportPullRoadmapPng } from "../_lib/roadmap-export";
import { isPaidScheduleTitle } from "../_lib/schedule-badges";
import type { WishlistItem, WishlistTier } from "../_lib/wishlist";

export function PlannerChangesDetails({
  sessions,
  unavailableSessionIds,
  nextPickupBySessionId,
  autoConvertFragments = true,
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
  onDeleteSession,
  onOpenNextPickup,
  onToggleMuted,
  onOpenReward,
  onResetReward,
  onSetRewardInclusions,
  wishlist = [],
  onOpenWishlistItem,
  onRemoveWishlistItem,
  onSearchServant,
  onClose,
}: {
  sessions: readonly SummonSession[];
  unavailableSessionIds?: ReadonlySet<string>;
  nextPickupBySessionId?: ReadonlyMap<string, { day: string; name: string }>;
  autoConvertFragments?: boolean;
  preferences: RewardPreferences;
  rewards: readonly RewardChoiceDetails[];
  ledgerCells: ReadonlyMap<string, IncomeLedgerCell>;
  entries?: readonly (Pick<
    TimelineSearchEntry,
    "key" | "name" | "startsAt" | "startsAtPrecision"
  > & {
    featuredServants?: readonly FeaturedServant[];
    campaignAggregate?: boolean;
  })[];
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
  onOpenWishlistItem?: (item: WishlistItem) => Promise<void>;
  onRemoveWishlistItem?: (key: string) => void;
  onSearchServant?: (query: string) => void;
  onClose: () => void;
}) {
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
              ({ id, status, muted }) =>
                !unavailableSessionIds?.has(id) &&
                (status !== "PLANNED" || !muted),
            ),
            profile: forecast.profile,
            fromDay,
            throughDay: forecast.throughDay,
          })
        : new Map<string, never>(),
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
      const nextSnapshot = {
        epoch: excludedOrderEpoch,
        groupIds: filtered.map((group) => group.id),
        itemIdsByGroup: Object.fromEntries(
          filtered.map((group) => [
            group.id,
            group.items.map((item) => item.id),
          ]),
        ),
      };
      excludedOrderRef.current = nextSnapshot;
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
      if (items.length > 0) {
        ordered.push({ ...liveGroup, items });
      }
    }
    for (const group of filtered) {
      if (!snapshot.groupIds.includes(group.id)) {
        ordered.push(group);
      }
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
  const metadata = new Map(rewards.map((reward) => [reward.id, reward]));
  const events = new Map(entries.map((entry) => [entry.key, entry]));
  const servantById = new Map(servants.map((servant) => [servant.id, servant]));
  // Keep loaded rewards readable even when the metadata request fails.
  for (const cell of ledgerCells.values()) {
    for (const reward of cell.contributions) {
      if (
        !Object.hasOwn(preferences.includedByRewardId, reward.id) ||
        metadata.has(reward.id)
      )
        continue;
      metadata.set(reward.id, {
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
  const choices = Object.entries(preferences.includedByRewardId).sort(
    ([a], [b]) => {
      const first = metadata.get(a)?.expectedAt?.getTime() ?? Infinity;
      const second = metadata.get(b)?.expectedAt?.getTime() ?? Infinity;
      return first - second || a.localeCompare(b);
    },
  );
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
  return (
    <TimelinePanel
      className="timeline-saved-plans"
      aria-labelledby="timeline-changes-heading"
    >
      <TimelinePanelHeader
        title="Saved plans"
        headingId="timeline-changes-heading"
        onClose={onClose}
      />
      {opening ? <p role="status">Opening the timeline…</p> : null}
      {error ? <p role="alert">This entry could not open. Try again.</p> : null}
      <section className="timeline-detail-section">
        <div className="timeline-plans-section-header">
          <h3>Summons ({sessions.length})</h3>
          {sessions.length > 0 || wishlist.length > 0 ? (
            <button
              type="button"
              className="timeline-tonal-button timeline-export-roadmap-button"
              disabled={exportingImage}
              aria-busy={exportingImage || undefined}
              onClick={() => {
                if (exportingImage) return;
                setExportingImage(true);
                setExportError(null);
                void (async () => {
                  try {
                    const sorted = [...sessions]
                      .filter(
                        (session) =>
                          !unavailableSessionIds?.has(session.id) &&
                          (session.status !== "PLANNED" || !session.muted),
                      )
                      .sort(compareSummonSessions);
                    const activeTheme =
                      document.documentElement.dataset.theme === "dark"
                        ? "dark"
                        : "light";
                    const starting = {
                      quartz:
                        forecast?.profile?.snapshot.balances.SAINT_QUARTZ ?? 0,
                      tickets:
                        forecast?.profile?.snapshot.balances.SUMMON_TICKET ?? 0,
                      fragments:
                        forecast?.profile?.snapshot.balances
                          .SAINT_QUARTZ_FRAGMENT ?? 0,
                    };
                    const expenses = { quartz: 0, tickets: 0, fragments: 0 };
                    let totalPlannedMultis = 0;
                    let totalPlannedSingles = 0;
                    const reservePulls = forecast?.profile?.reservePulls ?? 0;
                    const forecastDays = forecast?.ready
                      ? calendarDays(fromDay, forecast.throughDay)
                      : [];
                    const exportItems = sorted.map((session) => {
                      const cost = calculateSummonCost({
                        ...session.spending,
                        startingBonusCount: session.startingBonusCount,
                      });
                      const sessionSingles =
                        session.spending.quartzSingles +
                        session.spending.tickets;
                      if (
                        !unavailableSessionIds?.has(session.id) &&
                        (session.status !== "PLANNED" || !session.muted)
                      ) {
                        expenses.quartz += cost.quartzSpent;
                        expenses.tickets += cost.ticketsSpent;
                        expenses.fragments += cost.fragmentsConverted;
                        totalPlannedMultis += session.spending.multis;
                        totalPlannedSingles += sessionSingles;
                      }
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
                            autoConvertFragments
                              ? balances.after.SAINT_QUARTZ_FRAGMENT
                              : 0,
                          ).total
                        : null;
                      const reserveWarning =
                        balances !== undefined &&
                        !hasShortfall &&
                        reservePulls > 0 &&
                        remainingPulls !== null &&
                        remainingPulls < reservePulls
                          ? { reservePulls, remainingPulls }
                          : undefined;
                      const earliestAffordableDay =
                        hasShortfall &&
                        forecast?.ready &&
                        forecastDays.length > 0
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
                      const status = hasShortfall
                        ? ("Shortfall" as const)
                        : session.target.guaranteedEligible &&
                            cost.totalResults +
                              session.startingGuaranteedCount >=
                              summonPityThreshold
                          ? ("Pity ready" as const)
                          : ("Odds" as const);
                      const banner = events.get(`banner:${session.banner.id}`);
                      const servant =
                        (session.target.servantId === null
                          ? undefined
                          : servantById.get(session.target.servantId)) ??
                        banner?.featuredServants?.find(
                          (s) => s.id === session.target.servantId,
                        );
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
                      return {
                        day: session.day,
                        targetName: session.target.name,
                        targetRarity: servant?.rarity,
                        targetNextNp: Math.min(
                          6,
                          session.target.startingNp + 1,
                        ),
                        servantClass: servant?.className,
                        thumbnailUrl: servant?.thumbnailUrl,
                        bannerName: session.banner.name,
                        totalPulls: cost.totalResults,
                        multis: session.spending.multis,
                        singles: sessionSingles,
                        np1OddsPercent,
                        quartzSpent: cost.quartzSpent,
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
                        earliestAffordableDay,
                        reserveWarning,
                        status,
                      };
                    });
                    const itemsWithBalances = exportItems.filter(
                      (item) =>
                        item.before !== undefined && item.after !== undefined,
                    );
                    const firstBalanced = itemsWithBalances[0];
                    const lastBalanced =
                      itemsWithBalances[itemsWithBalances.length - 1];
                    const beforeFirst = firstBalanced?.before ?? starting;
                    const beforeFirstDay =
                      firstBalanced?.day ?? exportItems[0]?.day;
                    const afterFinal = lastBalanced?.after ?? starting;
                    const afterFinalDay =
                      lastBalanced?.day ??
                      exportItems[exportItems.length - 1]?.day;
                    await exportPullRoadmapPng({
                      theme: activeTheme,
                      items: exportItems,
                      wishlist,
                      beforeFirst,
                      beforeFirstDay,
                      expenses,
                      totalPlannedMultis,
                      totalPlannedSingles,
                      afterFinal,
                      afterFinalDay,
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
              }}
            >
              {exportingImage ? "Exporting image…" : "Export plan image"}
            </button>
          ) : null}
        </div>
        {exportError ? (
          <p className="timeline-details-message" role="alert">
            {exportError}
          </p>
        ) : null}
        {servantLookupFailed ? (
          <div className="timeline-details-message" role="alert">
            <p>
              Some servant details could not load. Your plans are still saved.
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
        {sessions.length ? (
          <ul>
            {[...sessions].sort(compareSummonSessions).map((session) => {
              const cost = calculateSummonCost({
                ...session.spending,
                startingBonusCount: session.startingBonusCount,
              });
              const outsideTimeline =
                session.day < fromDay || session.day > throughDay;
              const unavailable = unavailableSessionIds?.has(session.id);
              const nextPickup = nextPickupBySessionId?.get(session.id);
              const balances = sessionBalances.get(session.id);
              const reservePulls = forecast?.profile?.reservePulls ?? 0;
              const hasShortfall = balances
                ? balances.after.SAINT_QUARTZ < 0 ||
                  balances.after.SUMMON_TICKET < 0 ||
                  balances.after.SAINT_QUARTZ_FRAGMENT < 0
                : false;
              const remainingPulls = balances
                ? forecastPullBudget(
                    balances.after.SAINT_QUARTZ,
                    balances.after.SUMMON_TICKET,
                    autoConvertFragments
                      ? balances.after.SAINT_QUARTZ_FRAGMENT
                      : 0,
                  ).total
                : null;
              const belowReserve =
                balances !== undefined &&
                !hasShortfall &&
                reservePulls > 0 &&
                remainingPulls !== null &&
                remainingPulls < reservePulls;
              const banner = events.get(`banner:${session.banner.id}`);
              const servant =
                (session.target.servantId === null
                  ? undefined
                  : servantById.get(session.target.servantId)) ??
                banner?.featuredServants?.find(
                  (servant) => servant.id === session.target.servantId,
                );
              const servantUrl = servant ? servantAtlasUrl(servant) : null;
              const identity = (
                <ServantIdentity
                  name={session.target.name}
                  className={servant?.className}
                  thumbnailUrl={servant?.thumbnailUrl}
                  size={timelineLayout.servantDetailsThumbnailSize}
                />
              );
              return (
                <li
                  key={session.id}
                  className="timeline-change-row"
                  data-change="summon"
                >
                  <div className="timeline-change-summon-heading">
                    {onSearchServant ? (
                      <button
                        type="button"
                        className="timeline-servant-link timeline-change-servant timeline-servant-search-button"
                        onClick={() =>
                          onSearchServant(
                            servantSearchQuery({
                              name: servant?.name ?? session.target.name,
                              className: servant?.className,
                            }),
                          )
                        }
                        aria-label={`Search upcoming banners for ${session.target.name}`}
                      >
                        {identity}
                      </button>
                    ) : servantUrl ? (
                      <a
                        className="timeline-servant-link timeline-change-servant"
                        href={servantUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${session.target.name} - Atlas Academy Servant Page (opens in a new tab)`}
                      >
                        {identity}
                      </a>
                    ) : (
                      <div className="timeline-change-servant">{identity}</div>
                    )}
                    <span className="timeline-change-campaign">
                      {session.banner.name}
                    </span>
                    <div className="timeline-change-plan-actions">
                      <span>
                        <time dateTime={session.day}>
                          {formatCalendarDay(session.day)}
                        </time>{" "}
                        · {cost.totalResults.toLocaleString("en-NZ")}{" "}
                        {cost.totalResults === 1 ? "pull" : "pulls"}
                      </span>
                      <div className="timeline-change-plan-buttons">
                        {session.target.servantId !== null && servant ? (
                          <ServantShareButton
                            servantId={servant.id}
                            servantName={servant.name}
                            variant="icon"
                          />
                        ) : null}
                        {onSearchServant && servantUrl ? (
                          <a
                            className="timeline-pickup-atlas-link"
                            href={servantUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${session.target.name} - Atlas Academy Servant Page (opens in a new tab)`}
                          >
                            Atlas ↗
                          </a>
                        ) : null}
                        {outsideTimeline && onDeleteSession ? (
                          <button
                            type="button"
                            className="timeline-tonal-button timeline-danger-button"
                            aria-label={`Remove plan for ${session.target.name} on ${session.day}`}
                            onClick={() => onDeleteSession(session.id)}
                          >
                            Remove
                          </button>
                        ) : pendingDeleteSessionId === session.id &&
                          onDeleteSession ? (
                          <>
                            <button
                              type="button"
                              className="timeline-tonal-button timeline-danger-button"
                              aria-label={`Confirm delete plan for ${session.target.name} on ${session.day}`}
                              onClick={() => {
                                onDeleteSession(session.id);
                                setPendingDeleteSessionId(null);
                              }}
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              className="timeline-tonal-button"
                              onClick={() => setPendingDeleteSessionId(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="timeline-tonal-button"
                              disabled={opening || outsideTimeline}
                              aria-label={`Edit plan for ${session.target.name} on ${session.day}`}
                              onClick={() =>
                                void open(() => onOpenSession(session))
                              }
                            >
                              Edit plan
                            </button>
                            {onDeleteSession ? (
                              <button
                                type="button"
                                className="timeline-tonal-button timeline-danger-button"
                                aria-label={`Delete plan for ${session.target.name} on ${session.day}`}
                                onClick={() =>
                                  setPendingDeleteSessionId(session.id)
                                }
                              >
                                Delete
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </div>
                    {session.status === "PLANNED" && onToggleMuted ? (
                      <label className="summon-checkbox-field">
                        <input
                          type="checkbox"
                          checked={!session.muted}
                          onChange={(event) =>
                            onToggleMuted(session, !event.target.checked)
                          }
                        />
                        Count in forecast
                      </label>
                    ) : null}
                    {banner?.campaignAggregate ? (
                      <small>
                        This plan uses a combined campaign. Check the pickup
                        dates before editing.
                      </small>
                    ) : null}
                    {outsideTimeline ? (
                      <small>Outside the current timeline</small>
                    ) : session.status === "PLANNED" && session.muted ? (
                      <p className="summon-helper-text">
                        Muted. Excluded from the forecast.
                      </p>
                    ) : unavailable ? (
                      <div className="timeline-change-unavailable-actions">
                        <small>
                          Pickup unavailable on this date — edit plan to choose
                          a current pickup or date.
                        </small>
                        {nextPickup && onOpenNextPickup ? (
                          <button
                            type="button"
                            className="timeline-tonal-button"
                            disabled={opening}
                            aria-label={`Jump to next available pickup for ${session.target.name} on ${nextPickup.day}`}
                            onClick={() =>
                              void open(() => onOpenNextPickup(session))
                            }
                          >
                            Next pickup ({formatCalendarDay(nextPickup.day)})
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="timeline-change-summon-resources">
                    {!balances ? (
                      <p className="summon-helper-text">
                        {cost.quartzSpent.toLocaleString("en")} SQ ·{" "}
                        {cost.ticketsSpent.toLocaleString("en")} tickets
                        {cost.fragmentsConverted
                          ? ` · ${cost.fragmentsConverted.toLocaleString("en")} fragments converted`
                          : ""}
                      </p>
                    ) : null}
                    {balances ? (
                      <>
                        <SummonBalanceRows
                          before={balances.before}
                          after={balances.after}
                          cost={cost}
                          ariaLabel={`Resources for ${session.target.name}`}
                          includeSrLabels
                        />
                        {belowReserve && remainingPulls !== null ? (
                          <p
                            className="timeline-change-reserve-warning"
                            data-below-reserve="true"
                          >
                            Below {reservePulls.toLocaleString("en")}-pull
                            reserve ({remainingPulls.toLocaleString("en")}{" "}
                            {remainingPulls === 1 ? "pull" : "pulls"} left)
                          </p>
                        ) : null}
                      </>
                    ) : session.status === "PLANNED" && session.muted ? (
                      <p className="summon-helper-text">
                        Muted. Excluded from the forecast.
                      </p>
                    ) : unavailable ? (
                      <p className="summon-helper-text">
                        Pickup or target unavailable on this date. Excluded from
                        the forecast.
                      </p>
                    ) : (
                      <p className="summon-helper-text">
                        {session.day < fromDay ||
                        session.day <
                          (forecast?.profile?.snapshot.effectiveDate ?? fromDay)
                          ? "Before/after balances are unavailable before the forecast starting point."
                          : session.day > throughDay
                            ? "Before/after balances are outside the current forecast."
                            : "Before/after balances will appear when forecast income has loaded."}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No saved summons.</p>
        )}
      </section>
      <section className="timeline-detail-section">
        <div className="timeline-plans-section-header">
          <h3>Wishlist ({wishlist.length})</h3>
          {wishlist.length > 0 ? (
            <div
              className="timeline-wishlist-filter"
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
                  aria-pressed={wishlistFilter === value}
                  onClick={() => setWishlistFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {(() => {
          const filtered =
            wishlistFilter === "ALL"
              ? wishlist
              : wishlist.filter((item) => item.tier === wishlistFilter);
          if (filtered.length === 0) {
            return (
              <p>
                {wishlist.length === 0
                  ? "Mark summoning campaigns as Must-Pull or Maybe to track targets here."
                  : "No wishlist items in this tier."}
              </p>
            );
          }
          return (
            <ul className="timeline-wishlist-list">
              {filtered.map((item) => {
                const isPaidWishlist = isPaidScheduleTitle(item.name);
                return (
                  <li
                    key={item.key}
                    className="timeline-change-row"
                    data-paid={isPaidWishlist ? "true" : undefined}
                  >
                    <div className="timeline-wishlist-row-header">
                      <span
                        className="timeline-wishlist-tier-badge"
                        data-tier={item.tier}
                      >
                        {item.tier === "MUST_PULL" ? "★ Must-Pull" : "☆ Maybe"}
                      </span>
                      <strong>{item.name}</strong>
                      <small>
                        {formatCalendarDay(item.startsAtIso.slice(0, 10))}
                      </small>
                    </div>
                    <div className="timeline-reward-decision-actions">
                      {onOpenWishlistItem ? (
                        <button
                          type="button"
                          disabled={opening}
                          onClick={() =>
                            void open(() => onOpenWishlistItem(item))
                          }
                        >
                          Open
                        </button>
                      ) : null}
                      {onRemoveWishlistItem ? (
                        pendingRemoveWishlistKey === item.key ? (
                          <>
                            <button
                              type="button"
                              className="timeline-danger-button"
                              onClick={() => {
                                onRemoveWishlistItem(item.key);
                                setPendingRemoveWishlistKey(null);
                              }}
                            >
                              Confirm remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingRemoveWishlistKey(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingRemoveWishlistKey(item.key)
                            }
                          >
                            Remove
                          </button>
                        )
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          );
        })()}
      </section>

      {excludedGroups.length > 0 && onSetRewardInclusions ? (
        <section
          className="timeline-detail-section"
          aria-labelledby="timeline-excluded-rewards-heading"
        >
          <div className="timeline-plans-section-header">
            <h3 id="timeline-excluded-rewards-heading" tabIndex={-1}>
              Excluded rewards ({totalPendingExcludedCount} pending
              {totalPendingExcludedSq > 0
                ? ` · ${formatInt(totalPendingExcludedSq)} SQ`
                : ""}
              )
            </h3>
          </div>
          <div className="timeline-excluded-controls">
            <div
              className="timeline-wishlist-filter"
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
            <div
              className="timeline-wishlist-filter"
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
          {visibleExcludedGroups.length === 0 ? (
            <p className="summon-helper-text">
              {excludedFilter === "pending"
                ? "All excluded rewards have been reviewed."
                : "No rewards match this filter."}
            </p>
          ) : (
            <div className="timeline-excluded-groups">
              {visibleExcludedGroups.map((group) => {
                const badgeParts = excludedGroupResourceTotals(group);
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
                      {badgeParts.length > 0 ? (
                        <span className="sheet-pill timeline-excluded-summary-pill">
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
                    </summary>
                    <div className="timeline-excluded-group-body">
                      <p className="summon-helper-text">{group.description}</p>
                      <div className="timeline-reward-decision-actions">
                        <button
                          type="button"
                          disabled={group.items.every((item) => item.included)}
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
                            (item) => !item.included && item.inclusionResolved,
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
                                  {item.eventName ? ` · ${item.eventName}` : ""}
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
      <section className="timeline-detail-section">
        <h3>Reward overrides ({choices.length})</h3>
        {choices.length && status === "loading" ? (
          <p role="status">Loading reward details…</p>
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
          <ul>
            {choices.map(([id, included]) => {
              const reward = metadata.get(id);
              const event = reward?.event;
              return (
                <li
                  key={id}
                  className="timeline-change-row"
                  data-change="reward"
                >
                  {reward ? (
                    <>
                      <strong>
                        {englishRewardLabel(reward.name, {
                          eventName: event?.name,
                        })}
                      </strong>
                      <span>
                        <span className="timeline-excluded-item-amount">
                          {reward.amount.toLocaleString("en")}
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
                  <div className="timeline-reward-decision-actions">
                    {event ? (
                      <button
                        type="button"
                        disabled={opening}
                        onClick={() => void open(() => onOpenReward(event))}
                      >
                        Open {event.name}
                      </button>
                    ) : null}
                    <button type="button" onClick={() => onResetReward(id)}>
                      Use automatic
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No reward overrides.</p>
        )}
      </section>
    </TimelinePanel>
  );
}
