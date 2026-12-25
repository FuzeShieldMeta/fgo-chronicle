"use client";

import {
  memo,
  useMemo,
  type ComponentProps,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type SetStateAction,
} from "react";
import { CommunitySpellingsCheckbox } from "~/app/_components/community-spellings-provider";
import { ServantLinkPreferenceCheckbox } from "~/app/_components/servant-link-preference-provider";
import type { FeaturedServant } from "~/shared/featured-servants";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
import type { TimelineEntry } from "../_lib/timeline-types";
import type {
  CampaignAvailabilityPreview,
  CampaignEntry,
  CampaignPickup,
} from "../_lib/banner-campaign";
import {
  incomeResourceLabels,
  type IncomeLedgerCell,
} from "../_lib/income-ledger";
import type { PlannerStatePayload } from "../_lib/planner-state";
import type {
  ForecastResourceType,
  PlayerForecastProfile,
} from "../_lib/player-forecast";
import type { RewardPreferences } from "../_lib/reward-preferences";
import { formatCalendarDay } from "../_lib/schedule-date";
import type { SummonSession } from "../_lib/summon-session";
import type {
  DestinyOrderPicksMap,
  GssrRatingsMap,
} from "../_lib/paid-planner-state";
import {
  normaliseWishlistKey,
  type WishlistItem,
  type WishlistTier,
} from "../_lib/wishlist";
import { isPaidBannerFormat } from "~/shared/banner-format";
import { BannerCampaignDetails } from "./banner-campaign-details";
import { PaidCampaignDetails } from "./paid-campaign-details";
import {
  downloadPlannerBackupJson,
  PlannerBackupControls,
} from "./planner-backup-controls";
import { PlannerChangesDetails } from "./planner-changes-details";
import { PlayerForecastPanel } from "./player-forecast-panel";
import type { SummonPlanSpending } from "./summon-plan-panel";
import { TimelineAccountDetails } from "./timeline-account-details";
import { TimelineDayDetails } from "./timeline-day-details";
import { TimelineDetailsLayer } from "./timeline-details-layer";
import {
  TimelineDetailsPlaceholder,
  TimelineEntryDetails,
  TimelineIncomeDetails,
} from "./timeline-entry-details";
import { TimelineMethodologyDetails } from "./timeline-methodology";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import {
  ForecastCountInput,
  StartingBalanceInput,
  type PullDisplay,
} from "./timeline-pull-forecast";
import {
  TimelineSearchDetails,
  type SearchPullSnapshot,
  type TimelineSearchState,
} from "./timeline-search-details";
import {
  TimelineSettingsDetails,
  useTimelineSettings,
} from "./timeline-settings";
import type { RewardChoiceDetails } from "./use-reward-choice-details";

type DayDetailsProps = ComponentProps<typeof TimelineDayDetails>;
type PlaceholderProps = ComponentProps<typeof TimelineDetailsPlaceholder>;

const pullDisplayOptions = [
  {
    value: "hybrid",
    label: "Total + multis",
    example: "24 · 2m+2s",
  },
  {
    value: "total",
    label: "Total pulls",
    example: "24",
  },
  {
    value: "multis",
    label: "Multis + singles",
    example: "2m+2s",
  },
] as const;

export interface TimelineSidebarProps {
  active: boolean;
  mobileOverviewOpen?: boolean;
  labelledBy: string;
  selectionKey: string;
  returnFocusId?: string;
  onClose: () => void;

  settingsPanelOpen: boolean;
  changesPanelOpen: boolean;
  searchPanelOpen: boolean;
  methodologyPanelOpen: boolean;
  accountPanelOpen: boolean;
  helpFromStart: boolean;
  onReturnToSettings: (focusId: string) => void;

  // Settings
  lastCheckedAt?: Date;
  plannerPayload: PlannerStatePayload;
  onRestorePlannerState: (payload: PlannerStatePayload) => void;
  onResetPlannerState?: () => void;
  signedIn: boolean;
  authError: boolean;
  hasUnsyncedChanges?: boolean;
  onPrepareAccountAction?: () => Promise<void> | void;
  onCancelAccountAction?: () => void;
  onBeforeSignOut?: () => Promise<void> | void;
  settingsReturnFocusRef: MutableRefObject<string | null>;
  pullDisplay: PullDisplay;
  onChangePullDisplay: (display: PullDisplay) => void;
  classicStacking: boolean;
  onChangeClassicStacking: (enabled: boolean) => void;
  resourceRowOptions: ReactNode;
  showExtraResourceBalances?: boolean;
  startingBalances: Record<ForecastResourceType, number>;
  forecastReady: boolean;
  onSaveStartingBalance: (
    resource: ForecastResourceType,
    amount: number,
  ) => void;
  pullFragments: boolean;
  onChangeFragmentPreference: (enabled: boolean) => void;
  playerProfile: PlayerForecastProfile | null;
  today: string;
  onSaveProfileFromSettings: (profile: PlayerForecastProfile) => void;
  onMainStoryChange: (warId: number | null) => void;
  onOptionalStoriesChange: (warIds: number[]) => void;
  onTotalLoginsChange: (count: number) => void;
  onConsecutiveLoginDayChange: (day: number | null) => void;
  onMonthlyTicketsChange: (enabled: boolean) => void;
  onWeeklyMissionsChange: (enabled: boolean) => void;
  onReservePullsChange: (pulls: number) => void;

  // Saved plans
  summonSessions: readonly SummonSession[];
  unavailableSessionIds: ReadonlySet<string>;
  nextPickupBySessionId: ReadonlyMap<string, { day: string; name: string }>;
  rewardPreferences: RewardPreferences;
  rewardChoices: {
    items: readonly RewardChoiceDetails[];
    status: "loading" | "ready" | "error";
    retry: () => void;
  };
  planServants: {
    items: readonly FeaturedServant[];
    failed: boolean;
    retry: () => void;
  };
  incomeCells: ReadonlyMap<string, IncomeLedgerCell>;
  loadedThroughDay: string;
  entries: readonly TimelineEntry[];
  timeZone: string;
  scheduleStartDay: string;
  scheduleEndDay: string;
  onOpenSession: (session: SummonSession) => Promise<void>;
  onOpenSessionBanner?: (session: SummonSession) => Promise<void>;
  onDeleteSession?: (sessionId: string) => void;
  onOpenNextPickup: (session: SummonSession) => Promise<void>;
  onToggleMuted: (session: SummonSession, muted: boolean) => void;
  onOpenEntry: (
    entry: Pick<TimelineSearchEntry, "key" | "startsAt" | "startsAtPrecision">,
  ) => Promise<void>;
  onResetReward: (id: string) => void;
  onSetRewardInclusions?: (
    updates: ReadonlyArray<{ rewardId: string; included: boolean | null }>,
  ) => void;
  onOpenExcludedRewards?: () => void;
  wishlist?: readonly WishlistItem[];
  onSetWishlistTier?: (
    item: Omit<WishlistItem, "tier">,
    tier: WishlistTier | null,
  ) => void;
  onRemoveWishlistItem?: (key: string) => void;
  onOpenWishlistItem?: (item: WishlistItem) => Promise<void>;

  // Search
  pullEstimateForEntry: (
    entry: Pick<TimelineSearchEntry, "startsAt" | "startsAtPrecision">,
  ) => string | undefined;
  pullSnapshotForEntry?: (
    entry: Pick<
      TimelineSearchEntry,
      "startsAt" | "startsAtPrecision" | "format"
    >,
  ) => SearchPullSnapshot | undefined;
  searchState: TimelineSearchState;
  onSearchStateChange: Dispatch<SetStateAction<TimelineSearchState>>;
  searchScrollPosition: MutableRefObject<number>;
  searchResultKey: string | null;
  onSearchServant?: (query: string) => void;
  onBackFromSearch?: () => void;
  onSelectSearchEntry: (entry: TimelineSearchEntry) => Promise<void>;
  onPlanSearchEntry?: (
    entry: TimelineSearchEntry,
    servantId?: number,
  ) => Promise<void>;
  onReturnToSearchFromEntry: () => void;
  onReturnToSearchFromEvent: () => void;

  // Day planning
  selectedDay: string | null;
  forecastHistoryMessage: ReactNode;
  forecastHistoryFailed: boolean;
  onCloseSelectedDay: () => void;
  onUpdateBalancesFromDay: () => void;
  selectedDayBannerId: string | null;
  selectedDayServantId: number | null;
  selectedDaySessionId: string | null;
  selectedDayBanners: DayDetailsProps["banners"];
  selectedDayBalances: Record<ForecastResourceType, number> | null;
  selectedDaySessions: SummonSession[];
  daySessionBalances?: DayDetailsProps["sessionBalances"];
  onAddSummonSession: DayDetailsProps["onSave"];
  onReplaceSummonSession: DayDetailsProps["onUpdate"];
  onCopySummonSession: DayDetailsProps["onDuplicate"];
  onChangeSummonSessionDay: DayDetailsProps["onMove"];
  onRemoveSummonSession: DayDetailsProps["onDelete"];
  onRestoreSummonSession?: DayDetailsProps["onRestoreSession"];
  onOpenDay?: DayDetailsProps["onOpenDay"];
  findAffordableDay?: (
    spending: SummonPlanSpending,
    excludedSessionId?: string,
  ) => string | null;
  viewStartDay?: string;
  viewEndDay?: string;
  onReturnToPreviousSidebar?: () => void;

  // Income cell / Campaign / Event / Placeholder
  selectedIncomeCell: IncomeLedgerCell | null;
  onSetRewardInclusion: (id: string, included: boolean | null) => void;
  onOpenProfileFromIncome: () => void;
  onCloseIncomeCell: () => void;
  selectedCampaignEntry: (CampaignEntry & { kind: "BANNER" }) | null;
  selectedKey: string | null;
  onSelectSiblingKey?: (key: string) => void;
  gssrRatings?: GssrRatingsMap;
  onChangeGssrRatings?: (next: GssrRatingsMap) => void;
  destinyOrderPicks?: DestinyOrderPicksMap;
  onChangeDestinyOrderPicks?: (
    campaignKey: string,
    picks: Record<string, number>,
  ) => void;
  onPreviewAvailability: (preview: CampaignAvailabilityPreview | null) => void;
  onPlanPickup: (
    pickup: CampaignPickup,
    servantId?: number,
  ) => Promise<boolean>;
  selectedEntry: TimelineEntry | null;
  onOpenStartingBalances: () => void;
  onJumpToDay?: (day: string) => void;
  nextPity?: PlaceholderProps["nextPity"];
  startPullBudget?: { total: number; multis: number; singles: number };
}

export const TimelineSidebar = memo(function TimelineSidebar({
  active,
  mobileOverviewOpen = false,
  labelledBy,
  selectionKey,
  returnFocusId,
  onClose,
  settingsPanelOpen,
  changesPanelOpen,
  searchPanelOpen,
  methodologyPanelOpen,
  accountPanelOpen,
  helpFromStart,
  onReturnToSettings,
  lastCheckedAt,
  plannerPayload,
  onRestorePlannerState,
  onResetPlannerState,
  signedIn,
  authError,
  hasUnsyncedChanges,
  onPrepareAccountAction,
  onCancelAccountAction,
  onBeforeSignOut,
  settingsReturnFocusRef,
  pullDisplay,
  onChangePullDisplay,
  classicStacking,
  onChangeClassicStacking,
  resourceRowOptions,
  showExtraResourceBalances = false,
  startingBalances,
  forecastReady,
  onSaveStartingBalance,
  pullFragments,
  onChangeFragmentPreference,
  playerProfile,
  today,
  onSaveProfileFromSettings,
  onMainStoryChange,
  onOptionalStoriesChange,
  onTotalLoginsChange,
  onConsecutiveLoginDayChange,
  onMonthlyTicketsChange,
  onWeeklyMissionsChange,
  onReservePullsChange,
  summonSessions,
  unavailableSessionIds,
  nextPickupBySessionId,
  rewardPreferences,
  rewardChoices,
  planServants,
  incomeCells,
  loadedThroughDay,
  entries,
  timeZone,
  scheduleStartDay,
  scheduleEndDay,
  onOpenSession,
  onOpenSessionBanner,
  onDeleteSession,
  onOpenNextPickup,
  onToggleMuted,
  onOpenEntry,
  onResetReward,
  onSetRewardInclusions,
  onOpenExcludedRewards,
  wishlist,
  onSetWishlistTier,
  onRemoveWishlistItem,
  onOpenWishlistItem,
  pullEstimateForEntry,
  pullSnapshotForEntry,
  searchState,
  onSearchStateChange,
  searchScrollPosition,
  searchResultKey,
  onSearchServant,
  onBackFromSearch,
  onSelectSearchEntry,
  onPlanSearchEntry,
  onReturnToSearchFromEntry,
  onReturnToSearchFromEvent,
  selectedDay,
  forecastHistoryMessage,
  forecastHistoryFailed,
  onCloseSelectedDay,
  onUpdateBalancesFromDay,
  selectedDayBannerId,
  selectedDayServantId,
  selectedDaySessionId,
  selectedDayBanners,
  selectedDayBalances,
  selectedDaySessions,
  daySessionBalances,
  onAddSummonSession,
  onReplaceSummonSession,
  onCopySummonSession,
  onChangeSummonSessionDay,
  onRemoveSummonSession,
  onRestoreSummonSession,
  onOpenDay,
  findAffordableDay,
  viewStartDay,
  viewEndDay,
  onReturnToPreviousSidebar,
  selectedIncomeCell,
  onSetRewardInclusion,
  onOpenProfileFromIncome,
  onCloseIncomeCell,
  selectedCampaignEntry,
  selectedKey,
  onSelectSiblingKey,
  gssrRatings,
  onChangeGssrRatings,
  destinyOrderPicks,
  onChangeDestinyOrderPicks,
  onPreviewAvailability,
  onPlanPickup,
  selectedEntry,
  onOpenStartingBalances,
  onJumpToDay,
  nextPity,
  startPullBudget,
}: TimelineSidebarProps) {
  const { setPanel: setSettingsPanel } = useTimelineSettings();
  const plannedBannerKeys = useMemo(
    () =>
      new Set(
        summonSessions
          .filter((session) => session.status === "PLANNED")
          .map((session) => `banner:${session.banner.id}`),
      ),
    [summonSessions],
  );
  const idleForecastSnapshot = useMemo<
    PlaceholderProps["forecastSnapshot"]
  >(() => {
    if (!startPullBudget) return undefined;
    return {
      today,
      pullBudget: startPullBudget,
    };
  }, [startPullBudget, today]);

  return (
    <TimelineDetailsLayer
      active={active}
      labelledBy={labelledBy}
      selectionKey={selectionKey}
      returnFocusId={returnFocusId}
      onClose={onClose}
    >
      {settingsPanelOpen ? (
        <TimelineSettingsDetails
          lastCheckedAt={lastCheckedAt}
          backupControls={
            <PlannerBackupControls
              payload={plannerPayload}
              onRestore={onRestorePlannerState}
              onReset={onResetPlannerState}
              signedIn={signedIn}
            />
          }
          signedIn={signedIn}
          onClose={onClose}
          returnFocusRef={settingsReturnFocusRef}
          timelineDisplay={
            <div className="timeline-display-settings">
              <div className="timeline-settings-subsection timeline-pull-format">
                <h4 id="timeline-pull-format-heading">Pull format</h4>
                <div
                  className="timeline-segmented-control"
                  role="group"
                  aria-labelledby="timeline-pull-format-heading"
                >
                  {pullDisplayOptions.map(({ value, label, example }) => (
                    <button
                      type="button"
                      key={value}
                      aria-pressed={pullDisplay === value}
                      onClick={() => onChangePullDisplay(value)}
                    >
                      <span className="timeline-segment-label">{label}</span>
                      <span className="timeline-segment-example">
                        {example}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="timeline-settings-subsection">
                <h4>Display options</h4>
                <div className="timeline-settings-checkbox-list">
                  <CommunitySpellingsCheckbox />
                  <ServantLinkPreferenceCheckbox />
                  <label className="summon-checkbox-field">
                    <input
                      type="checkbox"
                      checked={classicStacking}
                      onChange={(event) =>
                        onChangeClassicStacking(event.target.checked)
                      }
                    />
                    Classic lane stacking (uniform rows)
                  </label>
                </div>
              </div>
              <div className="timeline-settings-subsection timeline-settings-resource-rows">
                <h4>Expanded resource rows</h4>
                <div className="timeline-settings-checkbox-list timeline-settings-resource-grid">
                  {resourceRowOptions}
                </div>
              </div>
            </div>
          }
          forecastProfile={
            <>
              <section
                className="timeline-detail-section timeline-settings-balances"
                aria-labelledby="timeline-starting-balances-heading"
              >
                <h4 id="timeline-starting-balances-heading" tabIndex={-1}>
                  Starting balances
                </h4>
                <div className="timeline-balance-fields timeline-balance-fields-primary">
                  {(
                    [
                      "SAINT_QUARTZ",
                      "SAINT_QUARTZ_FRAGMENT",
                      "SUMMON_TICKET",
                    ] as const
                  ).map((resource) => (
                    <StartingBalanceInput
                      key={resource}
                      standalone
                      resource={resource}
                      label={incomeResourceLabels[resource]}
                      amount={startingBalances[resource]}
                      onSave={
                        forecastReady || forecastHistoryFailed
                          ? (amount) => onSaveStartingBalance(resource, amount)
                          : undefined
                      }
                    />
                  ))}
                </div>
                {showExtraResourceBalances ? (
                  <div className="timeline-balance-fields timeline-balance-fields-extra">
                    {(["HOLY_GRAIL", "CRYSTALLIZED_LORE"] as const).map(
                      (resource) => (
                        <StartingBalanceInput
                          key={resource}
                          standalone
                          resource={resource}
                          label={incomeResourceLabels[resource]}
                          amount={startingBalances[resource]}
                          onSave={
                            forecastReady || forecastHistoryFailed
                              ? (amount) =>
                                  onSaveStartingBalance(resource, amount)
                              : undefined
                          }
                        />
                      ),
                    )}
                  </div>
                ) : (
                  <details className="timeline-extra-balances-disclosure">
                    <summary>Grails &amp; Lores balances</summary>
                    <div className="timeline-balance-fields timeline-balance-fields-extra">
                      {(["HOLY_GRAIL", "CRYSTALLIZED_LORE"] as const).map(
                        (resource) => (
                          <StartingBalanceInput
                            key={resource}
                            standalone
                            resource={resource}
                            label={incomeResourceLabels[resource]}
                            amount={startingBalances[resource]}
                            onSave={
                              forecastReady || forecastHistoryFailed
                                ? (amount) =>
                                    onSaveStartingBalance(resource, amount)
                                : undefined
                            }
                          />
                        ),
                      )}
                    </div>
                  </details>
                )}
              </section>
              <div className="timeline-settings-forecast-options">
                <h4>Forecast options</h4>
                <label className="summon-checkbox-field">
                  <input
                    type="checkbox"
                    checked={pullFragments}
                    onChange={(event) =>
                      onChangeFragmentPreference(event.target.checked)
                    }
                  />
                  Count SQ fragments in pull forecast (7 fragments = 1 SQ)
                </label>
                <label className="timeline-reserve-pulls-field">
                  Reserve pulls (0 = off)
                  <ForecastCountInput
                    name="reservePulls"
                    amount={playerProfile?.reservePulls ?? 0}
                    onSave={onReservePullsChange}
                  />
                </label>
              </div>
              <PlayerForecastPanel
                profile={playerProfile}
                today={today}
                onSave={onSaveProfileFromSettings}
                onMainStoryChange={onMainStoryChange}
                onOptionalStoriesChange={onOptionalStoriesChange}
                onTotalLoginsChange={onTotalLoginsChange}
                onConsecutiveLoginDayChange={onConsecutiveLoginDayChange}
                onMonthlyTicketsChange={onMonthlyTicketsChange}
                onWeeklyMissionsChange={onWeeklyMissionsChange}
                settingsOnly
              />
            </>
          }
        />
      ) : changesPanelOpen ? (
        <PlannerChangesDetails
          sessions={summonSessions}
          unavailableSessionIds={unavailableSessionIds}
          nextPickupBySessionId={nextPickupBySessionId}
          autoConvertFragments={pullFragments}
          pullDisplay={pullDisplay}
          preferences={rewardPreferences}
          rewards={rewardChoices.items}
          servants={planServants.items}
          servantLookupFailed={planServants.failed}
          onRetryServants={planServants.retry}
          ledgerCells={incomeCells}
          forecast={{
            ready: forecastReady,
            throughDay: loadedThroughDay,
            profile: playerProfile,
          }}
          entries={entries}
          status={rewardChoices.status}
          timeZone={timeZone}
          fromDay={today}
          throughDay={scheduleEndDay}
          onRetry={rewardChoices.retry}
          onOpenSession={onOpenSession}
          onOpenSessionBanner={onOpenSessionBanner}
          onDeleteSession={onDeleteSession}
          onOpenNextPickup={onOpenNextPickup}
          onToggleMuted={onToggleMuted}
          onOpenReward={onOpenEntry}
          onResetReward={onResetReward}
          onSetRewardInclusions={onSetRewardInclusions}
          wishlist={wishlist}
          pullEstimateForEntry={pullEstimateForEntry}
          onOpenWishlistItem={onOpenWishlistItem}
          onPlanWishlistItem={
            onPlanSearchEntry
              ? async (item) => {
                  const matched = entries.find(
                    (candidate) =>
                      candidate.kind === "BANNER" &&
                      (candidate.key === item.key ||
                        normaliseWishlistKey(candidate.key) ===
                          normaliseWishlistKey(item.key)),
                  );
                  if (matched) {
                    await onPlanSearchEntry(
                      matched as unknown as TimelineSearchEntry,
                    );
                  } else if (onOpenWishlistItem) {
                    await onOpenWishlistItem(item);
                  }
                }
              : undefined
          }
          onRemoveWishlistItem={onRemoveWishlistItem}
          onClose={onClose}
        />
      ) : searchPanelOpen ? (
        <TimelineSearchDetails
          pullEstimateForEntry={pullEstimateForEntry}
          pullSnapshotForEntry={pullSnapshotForEntry}
          plannedBannerKeys={plannedBannerKeys}
          state={searchState}
          onStateChange={onSearchStateChange}
          scrollPosition={searchScrollPosition}
          scheduleStartDay={scheduleStartDay}
          timeZone={timeZone}
          onSelect={onSelectSearchEntry}
          onPlan={onPlanSearchEntry}
          wishlist={wishlist}
          onSetWishlistTier={onSetWishlistTier}
          onBack={onBackFromSearch}
          onClose={onClose}
        />
      ) : methodologyPanelOpen ? (
        <TimelineMethodologyDetails
          onClose={onClose}
          onBack={
            helpFromStart
              ? undefined
              : () => onReturnToSettings("timeline-methodology-button")
          }
        />
      ) : selectedDay && !forecastReady ? (
        <TimelinePanel
          className="timeline-day-details"
          aria-labelledby="timeline-day-heading"
        >
          <TimelinePanelHeader
            title={formatCalendarDay(selectedDay)}
            headingId="timeline-day-heading"
            eyebrow="Summon planning"
            onClose={onCloseSelectedDay}
          />
          {forecastHistoryMessage}
          {forecastHistoryFailed ? (
            <button
              type="button"
              className="timeline-tonal-button"
              onClick={onUpdateBalancesFromDay}
            >
              Update balances
            </button>
          ) : null}
        </TimelinePanel>
      ) : selectedDay && selectedDayBalances ? (
        <TimelineDayDetails
          key={`${selectedDay}:${selectedDayBannerId ?? ""}:${selectedDayServantId ?? ""}:${selectedDaySessionId ?? ""}`}
          day={selectedDay}
          banners={selectedDayBanners}
          balances={selectedDayBalances}
          sessions={selectedDaySessions}
          unavailableSessionIds={unavailableSessionIds}
          initialBannerId={selectedDayBannerId}
          initialServantId={selectedDayServantId}
          initialSessionId={selectedDaySessionId}
          sessionBalances={daySessionBalances}
          onSave={onAddSummonSession}
          onUpdate={onReplaceSummonSession}
          onDuplicate={onCopySummonSession}
          onMove={onChangeSummonSessionDay}
          onDelete={onRemoveSummonSession}
          onRestoreSession={onRestoreSummonSession}
          onOpenDay={onOpenDay}
          findAffordableDay={findAffordableDay}
          today={today}
          scheduleStartDay={viewStartDay}
          scheduleEndDay={viewEndDay}
          timeZone={timeZone}
          autoConvertFragments={pullFragments}
          onClose={onCloseSelectedDay}
          onBack={onReturnToPreviousSidebar}
        />
      ) : accountPanelOpen ? (
        <TimelineAccountDetails
          signedIn={signedIn}
          authError={authError}
          hasUnsyncedChanges={hasUnsyncedChanges}
          onPrepareAccountAction={onPrepareAccountAction}
          onCancelAccountAction={onCancelAccountAction}
          onBeforeSignOut={onBeforeSignOut}
          onClose={onClose}
          onBack={() => onReturnToSettings("timeline-account-button")}
        />
      ) : selectedIncomeCell ? (
        <TimelineIncomeDetails
          cell={selectedIncomeCell}
          rewardPreferences={rewardPreferences}
          profile={playerProfile}
          onSetRewardInclusion={onSetRewardInclusion}
          onOpenProfile={onOpenProfileFromIncome}
          onOpenExcludedRewards={onOpenExcludedRewards}
          onClose={onCloseIncomeCell}
          onBack={onReturnToPreviousSidebar}
        />
      ) : selectedCampaignEntry &&
        isPaidBannerFormat(selectedCampaignEntry.format) ? (
        <PaidCampaignDetails
          key={selectedKey}
          entry={selectedCampaignEntry}
          searchQuery={
            searchResultKey === selectedKey ? searchState.query : undefined
          }
          timeZone={timeZone}
          today={today}
          siblingCampaign={
            selectedCampaignEntry.siblingGroupKey
              ? (() => {
                  const sibling = entries.find(
                    (candidate) =>
                      candidate.kind === "BANNER" &&
                      candidate.key !== selectedCampaignEntry.key &&
                      candidate.siblingGroupKey ===
                        selectedCampaignEntry.siblingGroupKey,
                  );
                  return sibling
                    ? { key: sibling.key, name: sibling.name }
                    : null;
                })()
              : null
          }
          onSelectSibling={onSelectSiblingKey}
          gssrRatings={gssrRatings}
          onChangeGssrRatings={onChangeGssrRatings}
          destinyOrderPicks={
            destinyOrderPicks?.[
              selectedCampaignEntry.campaignKey ?? selectedCampaignEntry.key
            ]
          }
          onChangeDestinyOrderPicks={onChangeDestinyOrderPicks}
          wishlistTier={
            wishlist?.find((item) => item.key === selectedCampaignEntry.key)
              ?.tier ?? null
          }
          onSetWishlistTier={
            onSetWishlistTier
              ? (tier) =>
                  onSetWishlistTier(
                    {
                      key: selectedCampaignEntry.key,
                      name: selectedCampaignEntry.name,
                      startsAtIso: selectedCampaignEntry.startsAt.toISOString(),
                    },
                    tier,
                  )
              : undefined
          }
          onSearchServant={onSearchServant}
          onClose={onClose}
          onBack={
            searchResultKey === selectedKey
              ? onReturnToSearchFromEntry
              : undefined
          }
        />
      ) : selectedCampaignEntry ? (
        <BannerCampaignDetails
          key={selectedKey}
          entry={selectedCampaignEntry}
          pullEstimate={pullEstimateForEntry(selectedCampaignEntry)}
          pullEstimateForPickup={pullEstimateForEntry}
          searchQuery={
            searchResultKey === selectedKey ? searchState.query : undefined
          }
          timeZone={timeZone}
          onPreview={onPreviewAvailability}
          onPlan={onPlanPickup}
          plannedBannerKeys={plannedBannerKeys}
          today={today}
          endDay={scheduleEndDay}
          wishlistTier={
            wishlist?.find((item) => item.key === selectedCampaignEntry.key)
              ?.tier ?? null
          }
          onSetWishlistTier={
            onSetWishlistTier
              ? (tier) =>
                  onSetWishlistTier(
                    {
                      key: selectedCampaignEntry.key,
                      name: selectedCampaignEntry.name,
                      startsAtIso: selectedCampaignEntry.startsAt.toISOString(),
                    },
                    tier,
                  )
              : undefined
          }
          onClose={onClose}
          selectedKey={selectedKey}
          onSearchServant={onSearchServant}
          onBack={
            searchResultKey === selectedKey
              ? onReturnToSearchFromEntry
              : undefined
          }
        />
      ) : selectedEntry?.kind === "EVENT" ? (
        <TimelineEntryDetails
          key={selectedEntry.key}
          entry={selectedEntry}
          profile={playerProfile}
          timeZone={timeZone}
          rewardPreferences={rewardPreferences}
          onSetRewardInclusion={onSetRewardInclusion}
          onSelectRelated={onOpenEntry}
          onBackToSearch={
            searchResultKey === selectedEntry.key
              ? onReturnToSearchFromEvent
              : undefined
          }
          onClose={onClose}
        />
      ) : (
        <TimelineDetailsPlaceholder
          profile={playerProfile}
          signedIn={signedIn}
          mobileSheet={mobileOverviewOpen}
          onClose={mobileOverviewOpen ? onClose : undefined}
          onOpenProfile={onOpenStartingBalances}
          onOpenAccount={() => setSettingsPanel("account")}
          onExportBackup={() => downloadPlannerBackupJson(plannerPayload)}
          onJumpToDay={onJumpToDay}
          nextPity={nextPity}
          forecastSnapshot={idleForecastSnapshot}
          scheduleYear={Number(scheduleStartDay.slice(0, 4))}
          includeNextScheduleYear={scheduleStartDay.slice(5, 7) === "12"}
        />
      )}
    </TimelineDetailsLayer>
  );
});
