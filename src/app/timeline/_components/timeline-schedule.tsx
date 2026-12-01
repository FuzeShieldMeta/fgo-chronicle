"use client";
import {
  campaignContainsEntry,
  campaignEntryKeys,
  isSummonPickupAvailable,
  unavailablePlannedSessionIds,
  pickupDayRange,
} from "../_lib/banner-campaign";
import {
  StoryCatalogueContext,
  useStoryCatalogue,
} from "./story-catalogue-provider";
import { storyChapters, type StoryChapter } from "../_lib/story-progress";

import Image from "next/image";
import { BannerCampaignDetails } from "./banner-campaign-details";
import {
  groupTimelineCampaigns,
  campaignAvailability,
  type CampaignAvailabilityPreview,
  pickupPlanningDay,
  type CampaignEntry,
  type CampaignPickup,
} from "../_lib/banner-campaign";
import { RailServantThumbnails } from "./rail-servant-thumbnails";
import { useAppearance } from "~/app/_components/appearance-control";
import { parseAppearance } from "~/app/_lib/appearance";
import { sortFeaturedServants } from "~/shared/featured-servants";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";
import {
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";

import {
  TimelineIncomeDetails,
  TimelineDetailsPlaceholder,
  TimelineEntryDetails,
} from "~/app/timeline/_components/timeline-entry-details";
import { TimelineIncomeLedger } from "~/app/timeline/_components/timeline-income-ledger";
import {
  TimelinePullForecast,
  ForecastCountInput,
  StartingBalanceInput,
  pullForecastHelp,
  pullForecastLabel,
  type PullBudget,
  type PullDisplay,
} from "./timeline-pull-forecast";
import { forecastPullBudget } from "../_lib/summon-cost";
import { MainStoryOptions, PlayerForecastPanel } from "./player-forecast-panel";
import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";
import {
  TimelineSearchDetails,
  type TimelineSearchState,
} from "./timeline-search-details";
import { PlannerChangesDetails } from "./planner-changes-details";
import { PlannerBackupControls } from "./planner-backup-controls";
import { useRewardChoiceDetails } from "./use-reward-choice-details";
import {
  personalChangeDescription,
  personalChangeKind,
} from "./personal-change-markers";
import {
  buildPlannerChangeMarkers,
  type PersonalChangeMarker,
} from "../_lib/planner-change-markers";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
import { TimelineDetailsLayer } from "~/app/timeline/_components/timeline-details-layer";
import type { TimelineAccountUser } from "~/app/timeline/_components/timeline-account-details";
import { TimelineAccountDetails } from "~/app/timeline/_components/timeline-account-details";
import { TimelineMethodologyDetails } from "./timeline-methodology";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import {
  scheduleStatusNames as statusNames,
  formatCalendarDay,
  formatScheduleDate,
} from "../_lib/schedule-date";
import {
  TimelineSettingsDetails,
  useTimelineSettings,
} from "./timeline-settings";
import { PlannerSyncConflictDialog } from "~/app/timeline/_components/planner-sync-conflict-dialog";
import { usePlannerStateSync } from "~/app/timeline/_components/use-planner-state-sync";
import {
  useForecastHistory,
  useHistoricalPickupAvailability,
} from "./use-forecast-history";
import { useServantDetails } from "./use-servant-details";
import {
  buildIncomeLedger,
  cellKey,
  findEarliestAffordableSummonDay,
  forecastBalancesOnDay,
  incomeResourceIcons,
  incomeResourceLabels,
  summonSessionBalances,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  forecastResourceTypes,
  createDefaultPlayerForecastProfile,
  defaultTotalLoginCount,
  clearPlayerForecastProfile,
  loadPlayerForecastProfile,
  savePlayerForecastProfile,
  type PlayerForecastProfile,
  type ForecastResourceType,
} from "~/app/timeline/_lib/player-forecast";
import { createPlannerStatePayload } from "~/app/timeline/_lib/planner-state";
import {
  createRewardPreferences,
  loadRewardPreferences,
  saveRewardPreferences,
  setRewardInclusion,
  type RewardPreferences,
} from "~/app/timeline/_lib/reward-preferences";
import {
  deleteSummonSession,
  duplicateSummonSession,
  loadSummonSessions,
  moveSummonSession,
  saveSummonSessions,
  updateSummonSession,
  type SummonSession,
} from "~/app/timeline/_lib/summon-session";
import type { SummonPlanSpending } from "~/app/timeline/_components/summon-plan-panel";
import {
  calendarDayKey,
  calendarDayDistance,
  calendarDays,
  laneSharePercent,
  layoutSchedule,
  type ScheduleCategoryLayout,
  type ScheduleInterval,
} from "~/app/timeline/_lib/schedule-layout";
import {
  timelineLayout,
  timelineSchedule,
} from "~/app/timeline/_lib/timeline-layout-config";
import {
  mergeContiguousTimelineWindows,
  prioritiseTimelineWindowIndexes,
  timelineWindows,
} from "~/app/timeline/_lib/progressive-timeline";
import {
  fetchTimelineWindow,
  type PublicTimelineWindow,
} from "~/app/timeline/_lib/timeline-window-client";
import { horizontalWheelDelta } from "~/app/timeline/_lib/timeline-wheel";
import {
  artworkUrlAfterFailure,
  railArtworkUrl,
} from "~/app/timeline/_lib/timeline-rail-artwork";
import { positionViewportTooltip } from "~/app/timeline/_lib/viewport-tooltip";
import type { RouterOutputs } from "~/trpc/react";

type TimelineEntry = RouterOutputs["timeline"]["list"][number];
type TimelineWindow = PublicTimelineWindow;
type LedgerEntry = CampaignEntry & ScheduleInterval;

const categoryNames = {
  EVENT: "Events",
  SUMMONING_CAMPAIGN: "Summoning campaigns",
  INCOME_SOURCE: "Income sources",
} as const;
const pullDisplayOptions = [
  {
    value: "hybrid",
    label: "Total + multis",
    example: "24 · 2m + 2s",
  },
  {
    value: "total",
    label: "Total pulls",
    example: "24",
  },
  {
    value: "multis",
    label: "Multis + singles",
    example: "2m + 2s",
  },
] as const;

const resourceDetailsKey = "fgo-chronicle:timeline-resources";
const resourceVisibilityKey = (resource: ForecastResourceType) =>
  `${resourceDetailsKey}:${resource}`;
const pullFragmentsKey = "fgo-chronicle:forecast-pull-fragments";
const pullResources = [
  "SAINT_QUARTZ",
  "SUMMON_TICKET",
  "SAINT_QUARTZ_FRAGMENT",
] as const;
const timelineTooltipSelector = "[data-timeline-tooltip]";

function timelineTooltipTarget(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(timelineTooltipSelector)
    : null;
}

function renderTooltipLine(line: string) {
  if (!line.includes("**")) return line;
  return line.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <b key={index} className="timeline-tooltip-em">
        {part.slice(2, -2)}
      </b>
    ) : (
      part
    ),
  );
}

const shortResourceLabels = {
  SAINT_QUARTZ: "SQ",
  SUMMON_TICKET: "Tix",
  SAINT_QUARTZ_FRAGMENT: "Frags",
  HOLY_GRAIL: "Grails",
  CRYSTALLIZED_LORE: "Lores",
} as const;
const monthShortFormat = new Intl.DateTimeFormat("en-NZ", {
  month: "short",
  timeZone: "UTC",
});
const monthYearFormat = new Intl.DateTimeFormat("en-NZ", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const sidebarTabs = [
  {
    value: "details",
    label: "Details",
    id: "timeline-details-button",
    accessibleLabel: "Details",
  },
  {
    value: "search",
    label: "Search",
    id: "timeline-search-button",
    accessibleLabel: "Search timeline",
  },
  {
    value: "plans",
    label: "Plans",
    id: "timeline-changes-button",
    accessibleLabel: "Saved plans",
  },
  {
    value: "settings",
    label: "Settings",
    id: "timeline-settings-button",
    accessibleLabel: "Settings",
  },
] as const;
type SidebarTab = (typeof sidebarTabs)[number]["value"];

type LocalCalendar = {
  today: string;
  timeZone: string;
};

type TimelineTooltip = {
  lines: string[];
  x: number;
  y: number;
  placement: "above" | "below";
};

function readLocalCalendar(): LocalCalendar {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return {
    today: calendarDayKey(new Date(), "EXACT", timeZone),
    timeZone,
  };
}

function dateLabel(dayKey: string, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(new Date(`${dayKey}T00:00:00.000Z`));
  const values = new Map(parts.map(({ type, value }) => [type, value]));

  return {
    day: values.get("day"),
    month: values.get("month"),
    weekday: values.get("weekday"),
  };
}

function intervalLabel(entry: CampaignEntry, timeZone: string) {
  const start = calendarDayKey(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  const end = entry.endsAt
    ? calendarDayKey(entry.endsAt, entry.endsAtPrecision ?? "EXACT", timeZone)
    : start;

  const servants =
    entry.kind === "BANNER"
      ? sortFeaturedServants(entry.featuredServants ?? [])
      : [];
  const featured = servants.length
    ? ` Featured: ${servants
        .slice(0, timelineLayout.servantSummaryMaximum)
        .map((servant) => servant.name)
        .join(
          ", ",
        )}${servants.length > timelineLayout.servantSummaryMaximum ? ` and ${servants.length - timelineLayout.servantSummaryMaximum} more` : ""}.`
    : "";
  return `${entry.name}. ${entry.mixedStatus ? "Mixed confirmation" : statusNames[entry.status]}. ${start} to ${end}.${featured}`;
}

const Rail = memo(function Rail({
  entry,
  selected,
  marker,
  timeZone,
  onSelect,
  availability,
  onPlan,
}: {
  entry: ScheduleCategoryLayout<LedgerEntry>["items"][number];
  selected: boolean;
  marker?: PersonalChangeMarker;
  timeZone: string;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  onSelect: (entry: TimelineEntry) => void;
  onPlan?: (entry: CampaignEntry) => void;
}) {
  const density =
    entry.groupLaneCount <= timelineLayout.comfortableLaneCount
      ? "comfortable"
      : entry.groupLaneCount <= timelineLayout.compactLaneCount
        ? "compact"
        : "dense";
  const laneShare = laneSharePercent(entry.groupLaneCount);
  const laneInset =
    entry.groupLaneCount <= timelineLayout.maximumInsetLaneCount
      ? timelineLayout.railLaneInset
      : 0;
  const railWidth =
    (entry.endRow - entry.startRow + 1) * timelineLayout.dayWidth -
    timelineLayout.railHorizontalInset * 2;
  const [failedArtworkUrl, setFailedArtworkUrl] = useState<string | null>(null);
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
  const style = {
    top: `calc(${entry.lane * laneShare}% + ${laneInset}px)`,
    left:
      entry.startRow * timelineLayout.dayWidth +
      timelineLayout.railHorizontalInset,
    width: railWidth,
    height: `calc(${laneShare}% - ${laneInset * 2}px)`,
  } as CSSProperties;

  return (
    <div
      className="timeline-rail"
      data-status={entry.status}
      data-selected={selected ? "true" : "false"}
      data-density={density}
      style={style}
    >
      <button
        type="button"
        className="timeline-rail-action"
        aria-label={`${intervalLabel(entry, timeZone)}${marker ? `. ${personalChangeDescription(marker)}. See Saved plans for details.` : ""}`}
        aria-pressed={selected}
        data-timeline-tooltip={[
          entry.name,
          `**${entry.mixedStatus ? "Mixed confirmation" : statusNames[entry.status]}**`,
          `${formatScheduleDate(entry.startsAt, entry.startsAtPrecision, timeZone)} – ${formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}`,
        ].join("\n")}
        onClick={() => onSelect(entry)}
      />
      {availability?.campaignKey === entry.key
        ? availability.ranges.map((range) => {
            const first =
              range.start > entry.startDay ? range.start : entry.startDay;
            const last = range.end < entry.endDay ? range.end : entry.endDay;
            if (last < first) return null;
            const left = Math.max(
              0,
              calendarDayDistance(entry.startDay, first) *
                timelineLayout.dayWidth -
                timelineLayout.railHorizontalInset,
            );
            const right = Math.min(
              railWidth,
              (calendarDayDistance(entry.startDay, last) + 1) *
                timelineLayout.dayWidth -
                timelineLayout.railHorizontalInset,
            );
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
            {entry.name}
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
            />
          ) : null}
        </span>
      </span>
      <span className="timeline-rail-end" aria-hidden="true" />
      {onPlan &&
      entry.kind === "BANNER" &&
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
  selectedKey,
  markers,
  timeZone,
  onSelect,
  onPlan,
  availability,
}: {
  layout: ScheduleCategoryLayout<LedgerEntry>;
  selectedKey: string | null;
  markers: Map<string, PersonalChangeMarker>;
  timeZone: string;
  availability?: {
    campaignKey: string;
    ranges: ReturnType<typeof campaignAvailability>;
  };
  onSelect: (entry: TimelineEntry) => void;
  onPlan?: (entry: CampaignEntry) => void;
}) {
  return (
    <section
      className="timeline-category"
      data-category={layout.category}
      aria-label={`${categoryNames[layout.category]} timeline`}
    >
      <div className="timeline-rail-canvas">
        {layout.items.map((entry) => (
          <Rail
            key={entry.key}
            entry={entry}
            selected={campaignContainsEntry(entry, selectedKey)}
            marker={campaignMarker(entry, markers)}
            timeZone={timeZone}
            availability={
              availability?.campaignKey === entry.key ? availability : undefined
            }
            onSelect={onSelect}
            onPlan={onPlan}
          />
        ))}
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
  onSelectDay: (day: string) => void;
}) {
  return (
    <header className="timeline-date-axis">
      <div className="timeline-start-cell timeline-start-heading">
        Starting balances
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
              data-timeline-tooltip={`${formatCalendarDay(day)}\n**Plan summons.**${sessionLabel}${marker?.reward ? " Reward overrides saved." : ""}`}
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

export function TimelineSchedule(props: {
  initialWindow: TimelineWindow;
  scheduleStartDay: string;
  scheduleEndDay: string;
  initialCalendar: LocalCalendar;
  stories?: StoryChapter[];
  user?: TimelineAccountUser | null;
  authError?: boolean;
}) {
  return (
    <StoryCatalogueContext.Provider value={props.stories ?? storyChapters}>
      <TimelineScheduleContent {...props} />
    </StoryCatalogueContext.Provider>
  );
}

function TimelineScheduleContent({
  initialWindow,
  scheduleStartDay,
  scheduleEndDay,
  initialCalendar,
  user,
  authError = false,
}: {
  initialWindow: TimelineWindow;
  scheduleStartDay: string;
  scheduleEndDay: string;
  initialCalendar: LocalCalendar;
  user?: TimelineAccountUser | null;
  authError?: boolean;
}) {
  const catalogue = useStoryCatalogue();
  const [calendar, setCalendar] = useState(initialCalendar);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedIncomeKey, setSelectedIncomeKey] = useState<string | null>(
    null,
  );
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedDaySessionId, setSelectedDaySessionId] = useState<
    string | null
  >(null);
  const [selectedDayBannerId, setSelectedDayBannerId] = useState<string | null>(
    null,
  );
  const [selectedDayServantId, setSelectedDayServantId] = useState<
    number | null
  >(null);
  const [playerProfile, setPlayerProfile] =
    useState<PlayerForecastProfile | null>(null);
  const pullDisplay = playerProfile?.pullDisplay ?? "hybrid";
  const inlineProfileRef = useRef(playerProfile);
  inlineProfileRef.current = playerProfile;
  const [resourceDetails, setResourceDetails] = useState<boolean | null>(null);
  const [hiddenResources, setHiddenResources] = useState<
    ForecastResourceType[]
  >([]);
  const [pullFragments, setPullFragments] = useState(true);
  const [rewardPreferences, setRewardPreferences] = useState<RewardPreferences>(
    createRewardPreferences,
  );
  const [rewardStorageError, setRewardStorageError] = useState(false);
  const [summonSessions, setSummonSessions] = useState<SummonSession[]>([]);
  const [summonStorageWarning, setSummonStorageWarning] = useState<
    string | null
  >(null);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [searchState, setSearchState] = useState<TimelineSearchState>({
    query: "",
    expanded: [],
  });
  const searchScrollPosition = useRef(0);
  const [searchResultKey, setSearchResultKey] = useState<string | null>(null);
  const [changesPanelOpen, setChangesPanelOpen] = useState(false);
  const entryNavigationRef = useRef<AbortController | null>(null);
  const {
    panel: settingsPanel,
    setPanel: setSettingsPanel,
    closePanel,
  } = useTimelineSettings();
  const accountPanelOpen = settingsPanel === "account";
  const methodologyPanelOpen = settingsPanel === "help";
  const [helpFromStart, setHelpFromStart] = useState(false);
  const settingsPanelOpen = settingsPanel === "settings";
  const activeSidebar: SidebarTab = settingsPanel
    ? "settings"
    : changesPanelOpen
      ? "plans"
      : searchPanelOpen
        ? "search"
        : "details";
  const lastSidebar = useRef<{ tab: SidebarTab; key: string | null }>({
    tab: "details",
    key: null,
  });
  const sidebarContext = useRef(lastSidebar.current);
  sidebarContext.current = { tab: activeSidebar, key: selectedKey };
  const settingsReturnFocusRef = useRef<string | null>(null);
  const [localPlannerReady, setLocalPlannerReady] = useState(false);
  const [loadedWindows, setLoadedWindows] = useState(
    () =>
      new Map<number, TimelineWindow>([[initialWindow.index, initialWindow]]),
  );
  const [timelineLoadError, setTimelineLoadError] = useState(false);
  const [loadingWindowIndex, setLoadingWindowIndex] = useState<number | null>(
    null,
  );
  const [isChoosingSummonDate, setIsChoosingSummonDate] = useState(false);
  const [availabilityPreview, setAvailabilityPreview] =
    useState<CampaignAvailabilityPreview | null>(null);
  const [timelineTooltip, setTimelineTooltip] =
    useState<TimelineTooltip | null>(null);
  const [dayViewport, setDayViewport] = useState({
    first: 0,
    count: 16,
    atEnd: false,
  });
  const scheduleRef = useRef<HTMLElement>(null);
  const scrollFrameRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const pan = useRef<{ pointerId: number; x: number; left: number } | null>(
    null,
  );
  const pendingMonthJump = useRef<{
    day: string;
    controller: AbortController;
  } | null>(null);
  const planButtonRef = useRef<HTMLButtonElement>(null);
  const plannerPayload = useMemo(
    () =>
      createPlannerStatePayload({
        profile: playerProfile,
        rewardPreferences,
        summonSessions,
      }),
    [playerProfile, rewardPreferences, summonSessions],
  );
  const plannerSync = usePlannerStateSync({
    userId: user?.id ?? null,
    localReady: localPlannerReady,
    payload: plannerPayload,
    replaceLocal: replaceLocalPlannerState,
  });
  const loadedTimeline = useMemo(
    () => mergeContiguousTimelineWindows(loadedWindows),
    [loadedWindows],
  );
  const loadedWindowIndexes = useMemo(
    () => new Set(loadedWindows.keys()),
    [loadedWindows],
  );
  const pendingWindowIndexes = useMemo(
    () =>
      prioritiseTimelineWindowIndexes({
        scheduleStartDay,
        loadedIndexes: loadedWindowIndexes,
        sessionDays: summonSessions.map(({ day }) => day),
      }),
    [loadedWindowIndexes, scheduleStartDay, summonSessions],
  );
  const nextWindowIndex = localPlannerReady
    ? (pendingWindowIndexes[0] ?? null)
    : null;
  const entries = loadedTimeline.entries;
  const pickups = useMemo(
    () => entries.filter((entry) => entry.kind === "BANNER"),
    [entries],
  );
  const pickupHistory = useHistoricalPickupAvailability(
    summonSessions,
    playerProfile?.snapshot.effectiveDate,
    scheduleStartDay,
    calendar.timeZone,
  );
  const unavailableSessionIds = useMemo(
    () =>
      new Set([
        ...pickupHistory.unavailableIds,
        ...unavailablePlannedSessionIds(summonSessions, pickups, {
          fromDay: scheduleStartDay,
          throughDay: loadedTimeline.throughDay,
          timeZone: calendar.timeZone,
        }),
      ]),
    [
      calendar.timeZone,
      loadedTimeline.throughDay,
      pickupHistory.unavailableIds,
      pickups,
      scheduleStartDay,
      summonSessions,
    ],
  );
  const forecastSessions = useMemo(
    () =>
      summonSessions.filter(
        ({ id, status, muted }) =>
          !unavailableSessionIds.has(id) && (status !== "PLANNED" || !muted),
      ),
    [summonSessions, unavailableSessionIds],
  );
  const forecastSessionsByDay = useMemo(() => {
    const sessionsByDay = new Map<string, SummonSession[]>();
    for (const session of forecastSessions) {
      const daySessions = sessionsByDay.get(session.day);
      if (daySessions) daySessions.push(session);
      else sessionsByDay.set(session.day, [session]);
    }
    return sessionsByDay;
  }, [forecastSessions]);
  const forecastHistory = useForecastHistory(
    playerProfile?.snapshot.effectiveDate,
    calendar.today,
    loadedTimeline.incomeContributions,
  );
  const incomeContributions = forecastHistory.income;
  const forecastReady = forecastHistory.ready && pickupHistory.ready;
  const rewardChoices = useRewardChoiceDetails(
    Object.keys(rewardPreferences.includedByRewardId),
  );
  const planServants = useServantDetails(
    changesPanelOpen
      ? summonSessions.flatMap((session) =>
          session.target.servantId === null ? [] : [session.target.servantId],
        )
      : [],
  );
  const timelineLoadingComplete = loadedTimeline.throughDay === scheduleEndDay;

  useEffect(() => {
    function refreshCalendar() {
      const next = readLocalCalendar();
      setCalendar((current) =>
        current.today === next.today && current.timeZone === next.timeZone
          ? current
          : next,
      );
    }
    const timer = window.setInterval(
      refreshCalendar,
      timelineSchedule.calendarRefreshMs,
    );
    window.addEventListener("focus", refreshCalendar);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshCalendar);
    };
  }, []);

  useEffect(
    () => () => entryNavigationRef.current?.abort(),
    [
      searchPanelOpen,
      changesPanelOpen,
      selectedKey,
      selectedIncomeKey,
      selectedDay,
      accountPanelOpen,
      methodologyPanelOpen,
      settingsPanelOpen,
    ],
  );

  useEffect(() => {
    if (nextWindowIndex === null || timelineLoadError) return;
    let active = true;
    const controller = new AbortController();
    setLoadingWindowIndex(nextWindowIndex);

    void fetchTimelineWindow(
      { scheduleStartDay, index: nextWindowIndex },
      { signal: controller.signal },
    )
      .then((window) => {
        if (!active) return;
        startTransition(() => {
          setLoadedWindows((current) => {
            const next = new Map(current);
            next.set(window.index, window);
            return next;
          });
          setLoadingWindowIndex(null);
        });
      })
      .catch(() => {
        if (!active) return;
        setTimelineLoadError(true);
        setLoadingWindowIndex(null);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [nextWindowIndex, scheduleStartDay, timelineLoadError]);

  useEffect(() => {
    const localCalendar = readLocalCalendar();
    setCalendar((current) =>
      current.today === localCalendar.today &&
      current.timeZone === localCalendar.timeZone
        ? current
        : localCalendar,
    );
    try {
      const details = window.localStorage.getItem(resourceDetailsKey);
      if (details !== null) setResourceDetails(details === "true");
      setHiddenResources(
        forecastResourceTypes.filter(
          (resource) =>
            window.localStorage.getItem(resourceVisibilityKey(resource)) ===
            "false",
        ),
      );
      const profile = loadPlayerForecastProfile(window.localStorage);
      setPlayerProfile(profile);
      setPullFragments(
        profile?.autoConvertFragments ??
          window.localStorage.getItem(pullFragmentsKey) !== "false",
      );
      setRewardPreferences(loadRewardPreferences(window.localStorage));
      const loadedSessions = loadSummonSessions(window.localStorage);
      setSummonSessions(loadedSessions.sessions);
      setSummonStorageWarning(loadedSessions.warnings[0] ?? null);
    } catch {
      setRewardStorageError(true);
    } finally {
      setLocalPlannerReady(true);
    }
  }, []);

  useEffect(() => {
    if (!isChoosingSummonDate) return;

    function cancelDateSelection(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsChoosingSummonDate(false);
      planButtonRef.current?.focus();
    }

    window.addEventListener("keydown", cancelDateSelection);
    return () => window.removeEventListener("keydown", cancelDateSelection);
  }, [isChoosingSummonDate]);

  useEffect(() => {
    if (
      selectedKey !== null ||
      selectedIncomeKey !== null ||
      selectedDay !== null
    ) {
      closePanel("account");
      closePanel("settings");
    }
  }, [selectedDay, selectedIncomeKey, selectedKey, closePanel]);

  useEffect(() => {
    if (!methodologyPanelOpen && !settingsPanelOpen) return;
    setChangesPanelOpen(false);
    setSearchPanelOpen(false);
    setIsChoosingSummonDate(false);
    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDay(null);
    closePanel("account");
  }, [methodologyPanelOpen, settingsPanelOpen, closePanel]);

  useEffect(() => {
    if (selectedKey || selectedIncomeKey || selectedDay || accountPanelOpen) {
      closePanel("help");
      setSearchPanelOpen(false);
      setChangesPanelOpen(false);
    }
  }, [
    selectedKey,
    selectedIncomeKey,
    selectedDay,
    accountPanelOpen,
    closePanel,
  ]);

  useEffect(() => {
    if (searchPanelOpen) setChangesPanelOpen(false);
  }, [searchPanelOpen]);

  useLayoutEffect(() => {
    const scrollFrame = scrollFrameRef.current;
    const ledger = ledgerRef.current;
    if (!scrollFrame || !ledger) return;

    const categories = [
      ...ledger.querySelectorAll<HTMLElement>(":scope > .timeline-category"),
    ];
    if (categories.length !== 3) return;

    const updateCategoryRows = () => {
      const [eventRow, summonRow, incomeRow] = categories;
      scrollFrame.style.setProperty(
        "--timeline-event-track-height",
        `${eventRow?.getBoundingClientRect().height ?? 0}px`,
      );
      scrollFrame.style.setProperty(
        "--timeline-summon-track-height",
        `${summonRow?.getBoundingClientRect().height ?? 0}px`,
      );
      scrollFrame.style.setProperty(
        "--timeline-income-track-height",
        `${incomeRow?.getBoundingClientRect().height ?? 0}px`,
      );
    };

    updateCategoryRows();
    const resizeObserver = new ResizeObserver(updateCategoryRows);
    for (const category of categories) resizeObserver.observe(category);

    return () => resizeObserver.disconnect();
  }, []);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;

    const finePointer = window.matchMedia("(any-pointer: fine)");

    const handleWheel = (event: WheelEvent) => {
      if (!finePointer.matches) return;
      const startSettings =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(".timeline-start-story")
          : null;
      if (
        startSettings &&
        startSettings.scrollHeight > startSettings.clientHeight &&
        Math.abs(event.deltaY) > Math.abs(event.deltaX)
      )
        return;

      const delta = horizontalWheelDelta({
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        isZoomGesture: event.ctrlKey,
        scrollLeft: scroll.scrollLeft,
        scrollWidth: scroll.scrollWidth,
        clientWidth: scroll.clientWidth,
      });

      if (delta === 0) return;

      event.preventDefault();
      scroll.scrollLeft += delta;
    };

    scroll.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      scroll.removeEventListener("wheel", handleWheel);
    };
  }, []);

  const displayEntries = useMemo(
    () => groupTimelineCampaigns(entries, calendar.timeZone),
    [entries, calendar.timeZone],
  );
  const lastCheckedAt = useMemo(() => {
    let latest: Date | undefined;
    for (const entry of entries) {
      if (
        entry.kind === "EVENT" &&
        entry.sourceLastCheckedAt &&
        (!latest || entry.sourceLastCheckedAt > latest)
      ) {
        latest = entry.sourceLastCheckedAt;
      }
    }
    return latest;
  }, [entries]);

  const view = useMemo(() => {
    const endDay = loadedTimeline.throughDay;
    const days = calendarDays(calendar.today, endDay);
    const scheduleEntries = displayEntries.filter(
      (entry) => entry.category !== "INCOME_SOURCE",
    );
    const layouts = layoutSchedule(scheduleEntries as LedgerEntry[], {
      startDay: calendar.today,
      endDay,
      timeZone: calendar.timeZone,
    });
    const incomeCells = forecastReady
      ? buildIncomeLedger(
          days,
          incomeContributions,
          playerProfile,
          calendar.timeZone,
          rewardPreferences,
          catalogue,
          forecastSessions,
        )
      : new Map<string, IncomeLedgerCell>();

    return { days, layouts, incomeCells };
  }, [
    catalogue,
    calendar,
    displayEntries,
    incomeContributions,
    playerProfile,
    rewardPreferences,
    forecastSessions,
    loadedTimeline.throughDay,
    forecastReady,
  ]);

  const viewportStart = Math.max(
    0,
    dayViewport.first - timelineLayout.dayOverscan,
  );
  const viewportEnd =
    dayViewport.first + dayViewport.count + timelineLayout.dayOverscan;
  const visibleDays = useMemo(
    () => view.days.slice(viewportStart, viewportEnd),
    [view.days, viewportStart, viewportEnd],
  );
  const visibleMonth = (
    (timelineLoadingComplete && dayViewport.atEnd
      ? view.days.at(-1)
      : view.days[dayViewport.first]) ?? calendar.today
  ).slice(0, 7);
  const monthJumps = useMemo(
    () =>
      calendarDays(calendar.today, scheduleEndDay)
        .filter((day, index) => index === 0 || day.endsWith("-01"))
        .map((day, index, days) => {
          const month = monthShortFormat.format(new Date(`${day}T12:00:00Z`));
          const year = day.slice(0, 4);
          const startsYear =
            index === 0 || days[index - 1]?.slice(0, 4) !== year;
          return { day, month, year, startsYear };
        }),
    [calendar.today, scheduleEndDay],
  );
  const updateDayViewport = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const first = Math.max(
      0,
      Math.floor(
        (scroll.scrollLeft -
          (ledgerRef.current?.offsetLeft ?? timelineLayout.startColumnWidth)) /
          timelineLayout.dayWidth,
      ),
    );
    const count = Math.ceil(scroll.clientWidth / timelineLayout.dayWidth) + 1;
    const atEnd =
      scroll.scrollWidth > scroll.clientWidth &&
      scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 1;
    setDayViewport((current) =>
      current.first === first &&
      current.count === count &&
      current.atEnd === atEnd
        ? current
        : { first, count, atEnd },
    );
  }, []);
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    updateDayViewport();
    const observer = new ResizeObserver(updateDayViewport);
    observer.observe(scroll);
    if (ledgerRef.current) observer.observe(ledgerRef.current);
    return () => observer.disconnect();
  }, [updateDayViewport]);

  const startingBalances = useMemo(() => {
    const profile =
      playerProfile ?? createDefaultPlayerForecastProfile(calendar.today);
    if (!forecastReady || profile.snapshot.effectiveDate >= calendar.today) {
      return profile.snapshot.balances;
    }
    const balances = forecastBalancesOnDay(
      view.incomeCells,
      profile,
      calendar.today,
      calendar.today,
    );
    for (const resource of forecastResourceTypes) {
      balances[resource] = Math.max(
        0,
        balances[resource] -
          (view.incomeCells.get(cellKey(calendar.today, resource))
            ?.sessionDelta ?? 0),
      );
    }
    return balances;
  }, [calendar.today, forecastReady, playerProfile, view.incomeCells]);
  const visibleResources = useMemo(
    () =>
      (resourceDetails
        ? forecastResourceTypes
        : resourceDetails === null
          ? pullResources
          : []
      ).filter((resource) => !hiddenResources.includes(resource)),
    [resourceDetails, hiddenResources],
  );
  const startPullBudget = forecastPullBudget(
    startingBalances.SAINT_QUARTZ,
    startingBalances.SUMMON_TICKET,
    pullFragments ? startingBalances.SAINT_QUARTZ_FRAGMENT : 0,
  );
  const pullBudgets = useMemo(() => {
    const budgets = new Map<string, PullBudget>();
    if (!forecastReady) return budgets;
    const balance = {
      ...(playerProfile ?? createDefaultPlayerForecastProfile(calendar.today))
        .snapshot.balances,
    };
    for (const day of view.days) {
      for (const resource of pullResources) {
        const closing = view.incomeCells.get(
          cellKey(day, resource),
        )?.closingBalance;
        if (closing != null) balance[resource] = closing;
      }
      budgets.set(
        day,
        forecastPullBudget(
          balance.SAINT_QUARTZ,
          balance.SUMMON_TICKET,
          pullFragments ? balance.SAINT_QUARTZ_FRAGMENT : 0,
        ),
      );
    }
    return budgets;
  }, [
    calendar.today,
    forecastReady,
    playerProfile,
    pullFragments,
    view.days,
    view.incomeCells,
  ]);

  const changeMarkers = useMemo(
    () =>
      buildPlannerChangeMarkers({
        ledgerCells: view.incomeCells,
        preferences: rewardPreferences,
        sessions: forecastSessions,
        timeZone: calendar.timeZone,
        rewardDetails: rewardChoices.items,
      }),
    [
      view.incomeCells,
      rewardPreferences,
      forecastSessions,
      calendar.timeZone,
      rewardChoices.items,
    ],
  );

  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "2-digit",
        weekday: "short",
        timeZone: "UTC",
      }),
    [],
  );
  const dayLabels = useMemo(
    () => new Map(view.days.map((day) => [day, dateLabel(day, formatter)])),
    [formatter, view.days],
  );

  const selectedEntry = useMemo(
    () =>
      displayEntries.find((entry) =>
        campaignContainsEntry(entry, selectedKey),
      ) ?? null,
    [displayEntries, selectedKey],
  );
  const selectedCampaignEntry = useMemo(() => {
    if (selectedEntry?.kind !== "BANNER") return null;
    return selectedEntry.pickups
      ? selectedEntry
      : { ...selectedEntry, pickups: [selectedEntry] };
  }, [selectedEntry]);
  const availability = useMemo(() => {
    if (
      !availabilityPreview ||
      availabilityPreview.campaignKey !== selectedCampaignEntry?.key
    )
      return undefined;
    const keys = new Set(availabilityPreview.pickupKeys);
    return {
      campaignKey: availabilityPreview.campaignKey,
      ranges: campaignAvailability(
        (selectedCampaignEntry.pickups ?? []).filter((pickup) =>
          keys.has(pickup.key),
        ),
        calendar.timeZone,
      ),
    };
  }, [availabilityPreview, selectedCampaignEntry, calendar.timeZone]);
  const selectedIncomeCell = selectedIncomeKey
    ? (view.incomeCells.get(selectedIncomeKey) ?? null)
    : null;

  const openPickupPlan = useCallback(
    async (pickup: CampaignPickup, servantId?: number) => {
      const day = pickupPlanningDay(
        pickup,
        calendar.today,
        scheduleEndDay,
        calendar.timeZone,
        servantId,
      );
      if (!day) return false;
      if (day > loadedTimeline.throughDay) {
        entryNavigationRef.current?.abort();
        const controller = new AbortController();
        entryNavigationRef.current = controller;
        try {
          const { fetched } = await loadThroughDayRef.current(day, controller);
          if (controller.signal.aborted) return false;
          setLoadedWindows((current) => {
            const next = new Map(current);
            for (const window of fetched) next.set(window.index, window);
            return next;
          });
        } catch {
          if (!controller.signal.aborted) setTimelineLoadError(true);
          return false;
        }
      }
      lastSidebar.current = sidebarContext.current;
      setSelectedDayBannerId(pickup.id);
      setIsChoosingSummonDate(false);
      setSelectedDaySessionId(null);
      setSelectedDayServantId(servantId ?? null);
      setSelectedKey(null);
      setSelectedDay(day);
      return true;
    },
    [
      calendar.timeZone,
      calendar.today,
      loadedTimeline.throughDay,
      scheduleEndDay,
    ],
  );

  const openRailPlan = useCallback(
    (entry: CampaignEntry) => {
      if (entry.kind !== "BANNER") return;
      const candidates = entry.pickups ?? [entry];
      let earliest: { day: string; pickup: CampaignPickup } | undefined;
      for (const pickup of candidates) {
        const day = pickupPlanningDay(
          pickup,
          calendar.today,
          scheduleEndDay,
          calendar.timeZone,
        );
        if (day && (!earliest || day < earliest.day))
          earliest = { day, pickup };
      }
      if (earliest) void openPickupPlan(earliest.pickup);
    },
    [calendar, openPickupPlan, scheduleEndDay],
  );

  const pullEstimateForEntry = useCallback(
    (entry: Pick<TimelineSearchEntry, "startsAt" | "startsAtPrecision">) => {
      const starts = calendarDayKey(
        entry.startsAt,
        entry.startsAtPrecision,
        calendar.timeZone,
      );
      const day = starts < calendar.today ? calendar.today : starts;
      const budget = pullBudgets.get(day);
      return budget ? pullForecastLabel(budget) : undefined;
    },
    [calendar, pullBudgets],
  );

  function saveProfile(profile: PlayerForecastProfile) {
    inlineProfileRef.current = profile;
    setPlayerProfile(profile);
    try {
      savePlayerForecastProfile(window.localStorage, profile);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }

  function saveStartingBalance(resource: ForecastResourceType, amount: number) {
    const current =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    if (!forecastReady && current.snapshot.effectiveDate < calendar.today)
      return;
    const previous =
      current.snapshot.effectiveDate === calendar.today
        ? current.snapshot.balances
        : startingBalances;
    if (previous[resource] === amount) return;
    saveProfile({
      ...current,
      snapshot: {
        effectiveDate: calendar.today,
        balances: { ...previous, [resource]: amount },
      },
    });
  }

  function saveTimelinePreference(key: string, enabled: boolean) {
    try {
      window.localStorage.setItem(key, String(enabled));
    } catch {
      setRewardStorageError(true);
    }
  }

  function replaceLocalPlannerState(payload: typeof plannerPayload) {
    inlineProfileRef.current = payload.profile;
    setPlayerProfile(payload.profile);
    setPullFragments(payload.profile?.autoConvertFragments ?? true);
    setRewardPreferences(payload.rewardPreferences);
    setSummonSessions(payload.summonSessions);
    setSummonStorageWarning(null);
    try {
      if (payload.profile) {
        savePlayerForecastProfile(window.localStorage, payload.profile);
      } else {
        clearPlayerForecastProfile(window.localStorage);
      }
      saveRewardPreferences(window.localStorage, payload.rewardPreferences);
      saveSummonSessions(window.localStorage, payload.summonSessions);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }

  function saveRewardInclusion(rewardId: string, included: boolean | null) {
    const next = setRewardInclusion(rewardPreferences, rewardId, included);
    setRewardPreferences(next);
    try {
      saveRewardPreferences(window.localStorage, next);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }

  function persistSummonSessions(next: SummonSession[]) {
    setSummonSessions(next);
    try {
      saveSummonSessions(window.localStorage, next);
      setSummonStorageWarning(null);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }

  function addSummonSession(session: SummonSession) {
    persistSummonSessions([...summonSessions, session]);
  }

  function replaceSummonSession(session: SummonSession) {
    persistSummonSessions(
      summonSessions.map((current) =>
        current.id === session.id ? session : current,
      ),
    );
  }

  function copySummonSession(sessionId: string) {
    const session = summonSessions.find(({ id }) => id === sessionId);
    if (
      !session ||
      !isSummonPickupAvailable(session, pickups, calendar.timeZone)
    )
      return "This plan can only be duplicated while its pickup and target are available on this date.";
    persistSummonSessions(duplicateSummonSession(summonSessions, sessionId));
  }

  function changeSummonSessionDay(sessionId: string, day: string) {
    const session = summonSessions.find(({ id }) => id === sessionId);
    if (day < view.days[0]! || day > loadedTimeline.throughDay)
      return "Choose a date in the loaded timeline.";
    if (
      !session ||
      !isSummonPickupAvailable({ ...session, day }, pickups, calendar.timeZone)
    )
      return "The pickup or target is unavailable on that date.";
    persistSummonSessions(moveSummonSession(summonSessions, sessionId, day));
  }

  function removeSummonSession(sessionId: string) {
    persistSummonSessions(deleteSummonSession(summonSessions, sessionId));
  }

  const closeSelectedDay = useCallback(() => {
    const day = selectedDay;
    setSelectedDay(null);
    setSelectedDaySessionId(null);
    setSelectedDayBannerId(null);
    setSelectedDayServantId(null);
    if (day) {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const target =
            document.getElementById(`timeline-day-${day}`) ??
            document.querySelector<HTMLElement>(".timeline-day");
          target?.focus();
        });
      });
    }
  }, [selectedDay]);

  function returnToToday() {
    entryNavigationRef.current?.abort();
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    scheduleRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
    scrollRef.current?.scrollTo({
      behavior: reduceMotion ? "auto" : "smooth",
      top: 0,
      left: 0,
    });
  }

  const scrollToDay = useCallback(
    (day: string, centre = false) => {
      const scroll = scrollRef.current;
      if (!scroll) return;
      const index = calendarDayDistance(calendar.today, day);
      const centreOffset = centre
        ? (scroll.clientWidth - timelineLayout.dayWidth) / 2
        : 0;
      const left =
        index <= 0
          ? 0
          : (ledgerRef.current?.offsetLeft ?? timelineLayout.startColumnWidth) +
            index * timelineLayout.dayWidth -
            centreOffset;
      scroll.scrollTo({
        left: Math.max(0, left),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    },
    [calendar.today],
  );

  useLayoutEffect(() => {
    const target = pendingMonthJump.current;
    if (!target) return;
    if (target.controller.signal.aborted) {
      pendingMonthJump.current = null;
    } else if (target.day <= loadedTimeline.throughDay) {
      const frame = requestAnimationFrame(() => {
        if (target.controller.signal.aborted) return;
        pendingMonthJump.current = null;
        scrollToDay(target.day);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [loadedTimeline.throughDay, loadedWindows, scrollToDay]);

  async function jumpToMonth(day: string) {
    entryNavigationRef.current?.abort();
    if (day <= loadedTimeline.throughDay) {
      scrollToDay(day);
      return;
    }
    const controller = new AbortController();
    entryNavigationRef.current = controller;
    try {
      const { fetched } = await loadThroughDay(day, controller);
      if (controller.signal.aborted) return;
      pendingMonthJump.current = { day, controller };
      setLoadedWindows((current) => {
        const next = new Map(current);
        for (const window of fetched) next.set(window.index, window);
        return next;
      });
      setTimelineLoadError(false);
    } catch {
      if (entryNavigationRef.current === controller) setTimelineLoadError(true);
    }
  }

  async function loadThroughDay(day: string, controller: AbortController) {
    const windows = timelineWindows(scheduleStartDay);
    const target = windows.find(
      (window) => window.fromDay <= day && window.throughDay >= day,
    );
    if (!target) throw new Error("The date is outside the timeline.");
    const missing = windows.filter(
      (window) =>
        window.index <= target.index && !loadedWindows.has(window.index),
    );
    const fetched = await Promise.all(
      missing.map((window) =>
        fetchTimelineWindow(
          { scheduleStartDay, index: window.index },
          { signal: controller.signal },
        ),
      ),
    ).catch((error: unknown) => {
      controller.abort();
      throw error;
    });
    const combined = new Map(loadedWindows);
    for (const window of fetched) combined.set(window.index, window);
    return { combined, fetched };
  }
  const loadThroughDayRef = useRef(loadThroughDay);
  loadThroughDayRef.current = loadThroughDay;

  async function navigateToSession(session: SummonSession) {
    if (session.day < calendar.today || session.day > scheduleEndDay) {
      throw new Error("This session is outside the current timeline.");
    }
    entryNavigationRef.current?.abort();
    const controller = new AbortController();
    entryNavigationRef.current = controller;
    const { fetched } = await loadThroughDay(session.day, controller);
    if (controller.signal.aborted) return;
    setLoadedWindows((current) => {
      const next = new Map(current);
      for (const window of fetched) next.set(window.index, window);
      return next;
    });
    lastSidebar.current = sidebarContext.current;
    setChangesPanelOpen(false);
    setSelectedDaySessionId(session.id);
    setSelectedDayBannerId(session.banner.id);
    setSelectedDayServantId(null);
    setSelectedDay(session.day);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document
          .getElementById("timeline-day-heading")
          ?.focus({ preventScroll: true });
        scrollToDay(session.day, true);
      }),
    );
  }

  async function navigateToEntry(
    entry: Pick<TimelineSearchEntry, "key" | "startsAt" | "startsAtPrecision">,
  ) {
    entryNavigationRef.current?.abort();
    const controller = new AbortController();
    entryNavigationRef.current = controller;
    const firstDay = calendarDayKey(
      entry.startsAt,
      entry.startsAtPrecision,
      calendar.timeZone,
    );
    const day =
      firstDay < calendar.today
        ? calendar.today
        : firstDay > scheduleEndDay
          ? scheduleEndDay
          : firstDay;
    const { combined, fetched } = await loadThroughDay(day, controller);
    if (controller.signal.aborted) return;
    if (
      !mergeContiguousTimelineWindows(combined).entries.some(
        (item) => item.key === entry.key,
      )
    ) {
      throw new Error("This entry is no longer available.");
    }
    setLoadedWindows((current) => {
      const next = new Map(current);
      for (const window of fetched) next.set(window.index, window);
      return next;
    });
    setTimelineLoadError(false);
    setSearchPanelOpen(false);
    setChangesPanelOpen(false);
    setSelectedKey(entry.key);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document
          .getElementById("timeline-details-heading")
          ?.focus({ preventScroll: true });
        const index = calendarDays(calendar.today, day).length - 1;
        const scroll = scrollRef.current;
        scroll?.scrollTo({
          left: Math.max(
            0,
            (ledgerRef.current?.offsetLeft ?? timelineLayout.startColumnWidth) +
              index * timelineLayout.dayWidth -
              (scroll.clientWidth - timelineLayout.dayWidth) / 2,
          ),
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "auto"
            : "smooth",
        });
      }),
    );
  }

  function toggleSummonDateSelection() {
    if (isChoosingSummonDate) {
      setIsChoosingSummonDate(false);
      return;
    }

    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDayBannerId(null);
    setSelectedDaySessionId(null);
    setSelectedDayServantId(null);
    setSelectedDay(null);
    setSettingsPanel(null);
    setSearchPanelOpen(false);
    setChangesPanelOpen(false);
    setIsChoosingSummonDate(true);
  }

  const showTimelineTooltip = useCallback(
    (target: HTMLElement, pointerX?: number, pointerY?: number) => {
      const content = target.dataset.timelineTooltip;
      if (!content) return;
      const bounds = target.getBoundingClientRect();
      const scrollLeft = scrollRef.current?.getBoundingClientRect().left ?? 0;
      const visibleLeft = Math.max(bounds.left, scrollLeft);
      const visibleRight = Math.min(bounds.right, window.innerWidth);
      const position = positionViewportTooltip({
        anchorX:
          pointerX ??
          (visibleRight > visibleLeft
            ? (visibleLeft + visibleRight) / 2
            : bounds.left + bounds.width / 2),
        anchorY: pointerY ?? bounds.top + 24,
        safeTop:
          document
            .querySelector<HTMLElement>(".timeline-app-bar")
            ?.getBoundingClientRect().bottom ?? 0,
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
      });

      setTimelineTooltip({ lines: content.split("\n"), ...position });
    },
    [],
  );

  const selectDayCell = useCallback((day: string) => {
    lastSidebar.current = sidebarContext.current;
    setIsChoosingSummonDate(false);
    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDayBannerId(null);
    setSelectedDaySessionId(null);
    setSelectedDayServantId(null);
    setSelectedDay(day);
  }, []);

  const selectIncomeCell = useCallback((cell: IncomeLedgerCell) => {
    lastSidebar.current = sidebarContext.current;
    setIsChoosingSummonDate(false);
    setSelectedKey(null);
    setSelectedDay(null);
    setSelectedIncomeKey(cell.key);
  }, []);

  const selectScheduleEntry = useCallback((entry: TimelineEntry) => {
    setIsChoosingSummonDate(false);
    setSelectedIncomeKey(null);
    setSelectedDay(null);
    setSelectedKey(entry.key);
  }, []);

  const returnToSearchFromEntry = useCallback(() => {
    setSelectedKey(null);
    setSearchPanelOpen(true);
  }, []);

  const timelineStyle = {
    "--day-count": view.days.length,
    "--day-width": `${timelineLayout.dayWidth}px`,
    "--timeline-desktop-category-label-width": `${timelineLayout.categoryLabelWidth}px`,
    "--timeline-min-schedule-category-height": `${timelineLayout.minimumScheduleCategoryHeight}px`,
    "--timeline-event-lanes":
      view.layouts.find(({ category }) => category === "EVENT")?.laneCount ?? 0,
    "--timeline-summon-lanes":
      view.layouts.find(({ category }) => category === "SUMMONING_CAMPAIGN")
        ?.laneCount ?? 0,
    "--timeline-income-resource-count": visibleResources.length,
    "--timeline-income-track-flex": visibleResources.length ? "1fr" : "0fr",
    "--timeline-start-width": `${timelineLayout.startColumnWidth}px`,
    "--timeline-sticky-label-inset": `${timelineLayout.stickyLabelInset}px`,
  } as CSSProperties;
  const gridStyle = {
    width: `${view.days.length * timelineLayout.dayWidth}px`,
  } as CSSProperties;
  const selectedDayIndex = selectedDay ? view.days.indexOf(selectedDay) : -1;
  const selectedDayBanners = useMemo(
    () =>
      selectedDay
        ? entries.flatMap((entry) => {
            if (entry.kind !== "BANNER" || entry.campaignAggregate) return [];
            const { start, end } = pickupDayRange(entry, calendar.timeZone);
            return selectedDay >= start && selectedDay <= end
              ? [{ id: entry.id, name: entry.name }]
              : [];
          })
        : [],
    [calendar.timeZone, entries, selectedDay],
  );
  const selectedDaySessions = useMemo(
    () =>
      selectedDay
        ? summonSessions.filter(({ day }) => day === selectedDay)
        : [],
    [selectedDay, summonSessions],
  );
  const selectedDayBalances = useMemo(
    () =>
      selectedDay && forecastReady
        ? forecastBalancesOnDay(
            view.incomeCells,
            playerProfile,
            view.days[0] ?? calendar.today,
            selectedDay,
          )
        : null,
    [calendar.today, forecastReady, playerProfile, selectedDay, view.days, view.incomeCells],
  );
  const daySessionBalances = useMemo(
    () =>
      forecastReady
        ? summonSessionBalances({
            cells: view.incomeCells,
            sessions: forecastSessions,
            profile: playerProfile,
            fromDay: calendar.today,
            throughDay: loadedTimeline.throughDay,
          })
        : undefined,
    [
      loadedTimeline.throughDay,
      forecastReady,
      view.incomeCells,
      forecastSessions,
      playerProfile,
      calendar.today,
    ],
  );
  const planShortfalls = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, balance] of daySessionBalances ?? []) {
      if (
        forecastResourceTypes.some(
          (type) =>
            balance.after[type] < 0 &&
            balance.after[type] < balance.before[type],
        )
      )
        ids.add(id);
    }
    return ids;
  }, [daySessionBalances]);
  const reserveWarningDays = useMemo(() => {
    const days = new Set<string>();
    const reserve = playerProfile?.reservePulls ?? 0;
    if (reserve <= 0) return days;
    for (const [day, budget] of pullBudgets) {
      if (budget.total < reserve) days.add(day);
    }
    return days;
  }, [playerProfile?.reservePulls, pullBudgets]);
  const findAffordableDay = useMemo(
    () =>
      selectedDay && forecastReady
        ? (spending: SummonPlanSpending, excludedSessionId?: string) =>
            findEarliestAffordableSummonDay(
              view.incomeCells,
              playerProfile,
              view.days[0] ?? calendar.today,
              view.days,
              selectedDay,
              spending,
              excludedSessionId
                ? forecastSessions.find(
                    (session) => session.id === excludedSessionId,
                  )
                : undefined,
            )
        : undefined,
    [
      calendar.today,
      forecastReady,
      forecastSessions,
      playerProfile,
      selectedDay,
      view.days,
      view.incomeCells,
    ],
  );
  const nextPity = useMemo(() => {
    if (!forecastReady) return { status: "none" as const };
    if (startPullBudget.total >= 330) {
      return {
        status: "reached" as const,
        count: Math.floor(startPullBudget.total / 330),
      };
    }
    for (const [day, budget] of pullBudgets) {
      if (day >= calendar.today && budget.total >= 330) {
        return { status: "upcoming" as const, day };
      }
    }
    return { status: "none" as const };
  }, [calendar.today, forecastReady, pullBudgets, startPullBudget.total]);
  const plannedSessionCount = useMemo(
    () =>
      summonSessions.filter(
        (session) =>
          session.status === "PLANNED" &&
          !session.muted &&
          !unavailableSessionIds.has(session.id),
      ).length,
    [summonSessions, unavailableSessionIds],
  );
  const monthJumpRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const active = monthJumpRef.current?.querySelector<HTMLButtonElement>(
      'button[aria-current="date"]',
    );
    active?.scrollIntoView({
      behavior: "smooth",
      inline: "nearest",
      block: "nearest",
    });
  }, [visibleMonth]);
  const hasDetailsSelection = Boolean(
    selectedEntry !== null ||
    selectedIncomeCell !== null ||
    selectedDay !== null ||
    accountPanelOpen ||
    searchPanelOpen ||
    changesPanelOpen ||
    methodologyPanelOpen ||
    settingsPanelOpen,
  );
  const detailsSelectionKey = settingsPanelOpen
    ? "settings"
    : changesPanelOpen
      ? "changes"
      : searchPanelOpen
        ? "search"
        : methodologyPanelOpen
          ? "methodology"
          : selectedDay
            ? `day:${selectedDay}`
            : accountPanelOpen
              ? "account"
              : selectedIncomeCell
                ? `income:${selectedIncomeCell.key}`
                : selectedEntry
                  ? `entry:${selectedEntry.key}`
                  : "placeholder";
  useEffect(
    () => () => entryNavigationRef.current?.abort(),
    [detailsSelectionKey, selectedKey],
  );
  const detailsHeadingId = settingsPanelOpen
    ? "timeline-settings-heading"
    : changesPanelOpen
      ? "timeline-changes-heading"
      : searchPanelOpen
        ? "timeline-search-heading"
        : methodologyPanelOpen
          ? "timeline-methodology-heading"
          : selectedDay
            ? "timeline-day-heading"
            : accountPanelOpen
              ? "timeline-account-heading"
              : "timeline-details-heading";

  const historyFailed = forecastHistory.failed || pickupHistory.failed;
  const forecastHistoryMessage = (
    <div
      className="timeline-preference-notice"
      role={historyFailed ? "alert" : "status"}
    >
      <span>
        {historyFailed
          ? "Earlier forecast data could not load. Retry or update your balances."
          : "Loading forecast data since your saved balance date…"}
      </span>
      {historyFailed ? (
        <button
          type="button"
          onClick={() => {
            if (forecastHistory.failed) forecastHistory.retry();
            if (pickupHistory.failed) pickupHistory.retry();
          }}
        >
          Retry
        </button>
      ) : null}
    </div>
  );

  const closeActiveDetails = useCallback(() => {
    entryNavigationRef.current?.abort();
    if (settingsPanel) {
      setSettingsPanel(null);
      setHelpFromStart(false);
      document
        .getElementById(
          helpFromStart ? "timeline-start-help" : "timeline-settings-button",
        )
        ?.focus();
      return;
    }
    if (changesPanelOpen) {
      setChangesPanelOpen(false);
      document.getElementById("timeline-changes-button")?.focus();
      return;
    }
    if (searchPanelOpen) {
      setSearchPanelOpen(false);
      document.getElementById("timeline-search-button")?.focus();
      return;
    }
    if (selectedDay) {
      closeSelectedDay();
      return;
    }
    setSelectedIncomeKey(null);
    setSelectedKey(null);
  }, [
    changesPanelOpen,
    closeSelectedDay,
    helpFromStart,
    searchPanelOpen,
    selectedDay,
    setSettingsPanel,
    settingsPanel,
  ]);

  function returnToSettings(targetId: string) {
    settingsReturnFocusRef.current = targetId;
    setSettingsPanel("settings");
  }

  function activateSidebar(tab: SidebarTab) {
    setHelpFromStart(false);
    setIsChoosingSummonDate(false);
    setSelectedDay(null);
    setSelectedIncomeKey(null);
    setSelectedKey(null);
    setSearchPanelOpen(tab === "search");
    setChangesPanelOpen(tab === "plans");
    setSettingsPanel(tab === "settings" ? "settings" : null);
  }

  function returnToPreviousSidebar() {
    const { tab, key } = lastSidebar.current;
    activateSidebar(tab);
    if (tab === "details") setSelectedKey(key);
  }

  function openStartingBalances() {
    if (hiddenResources.length === forecastResourceTypes.length) {
      settingsReturnFocusRef.current = "timeline-starting-balances-heading";
      setSettingsPanel("settings");
      return;
    }
    activateSidebar("details");
    setResourceDetails(true);
    saveTimelinePreference(resourceDetailsKey, true);
    returnToToday();
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector<HTMLInputElement>(".timeline-start-resource input")
        ?.focus({ preventScroll: true }),
    );
  }

  function changeFragmentPreference(enabled: boolean) {
    setPullFragments(enabled);
    saveTimelinePreference(pullFragmentsKey, enabled);
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, autoConvertFragments: enabled });
  }

  function changeMainStory(mainWarId: number | null) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({
      ...profile,
      storyProgress: {
        mainWarId,
        optionalWarIds: profile.storyProgress?.optionalWarIds ?? [],
      },
    });
  }

  function changeOptionalStories(optionalWarIds: number[]) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({
      ...profile,
      storyProgress: {
        mainWarId: profile.storyProgress?.mainWarId ?? null,
        optionalWarIds,
      },
    });
  }

  function changeConsecutiveLoginDay(consecutiveLoginDay: number | null) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, consecutiveLoginDay });
  }

  function changeTotalLogins(cumulativeLoginCount: number) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, cumulativeLoginCount });
  }

  function changeMonthlyTickets(includeMonthlyManaPrismTickets: boolean) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, includeMonthlyManaPrismTickets });
  }

  function changeWeeklyMissions(includeWeeklyMasterMissions: boolean) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, includeWeeklyMasterMissions });
  }

  function changeReservePulls(reservePulls: number) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, reservePulls });
  }

  const { preference: appearancePreference, setAppearance } = useAppearance();
  const currentTotalLogins =
    playerProfile?.cumulativeLoginCount ?? defaultTotalLoginCount;
  const currentReservePulls = playerProfile?.reservePulls ?? 0;
  const currentMonthlyTickets =
    playerProfile?.includeMonthlyManaPrismTickets ?? true;
  const currentWeeklyMissions =
    playerProfile?.includeWeeklyMasterMissions ?? true;

  function setResourceVisible(
    resource: ForecastResourceType,
    visible: boolean,
  ) {
    setHiddenResources((current) =>
      visible
        ? current.filter((item) => item !== resource)
        : [...current, resource],
    );
    saveTimelinePreference(resourceVisibilityKey(resource), visible);
  }

  const resourceRowOptions = forecastResourceTypes.map((resource) => (
    <label className="summon-checkbox-field" key={resource}>
      <input
        type="checkbox"
        checked={!hiddenResources.includes(resource)}
        onChange={(event) => setResourceVisible(resource, event.target.checked)}
      />
      {incomeResourceLabels[resource]}
    </label>
  ));

  function changePullDisplay(pullDisplay: PullDisplay) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, pullDisplay });
  }

  const keyboardActions = useRef({
    search: activateSidebar,
    today: returnToToday,
    close: closeActiveDetails,
    hasDetailsSelection,
  });
  keyboardActions.current = {
    search: activateSidebar,
    today: returnToToday,
    close: closeActiveDetails,
    hasDetailsSelection,
  };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === "Escape") {
        if (
          keyboardActions.current.hasDetailsSelection &&
          !document.querySelector("dialog[open], :popover-open")
        ) {
          event.preventDefault();
          keyboardActions.current.close();
        }
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          "input, select, textarea, [contenteditable], [role=dialog], .timeline-details",
        )
      )
        return;
      if (event.key === "/") {
        event.preventDefault();
        keyboardActions.current.search("search");
      } else if (event.key.toLowerCase() === "t") {
        event.preventDefault();
        keyboardActions.current.today();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        scrollRef.current?.scrollBy({
          left: direction * timelineLayout.dayWidth * (event.shiftKey ? 1 : 7),
        });
        event.preventDefault();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <section
      ref={scheduleRef}
      className="timeline-shell"
      aria-label="Two-year schedule"
      data-sync-status={plannerSync.status}
      data-has-plan-pins={forecastSessions.some(
        ({ day, status }) => status === "PLANNED" && day >= calendar.today,
      )}
      style={timelineStyle}
    >
      <h2 className="sr-only">Two-year schedule</h2>
      <div className="timeline-toolbar">
        <div className="timeline-legend" aria-label="Schedule status legend">
          {Object.entries(statusNames).map(([status, name]) => (
            <span key={status} data-status={status}>
              <i aria-hidden="true" />
              {name}
            </span>
          ))}
        </div>

        <div className="timeline-month-nav">
          <button
            type="button"
            className="timeline-tonal-button timeline-today-button"
            aria-label="Jump to today"
            onClick={() => {
              setIsChoosingSummonDate(false);
              setSearchPanelOpen(false);
              returnToToday();
            }}
          >
            Today
          </button>

          <nav
            ref={monthJumpRef}
            className="timeline-month-jump"
            aria-label="Jump to month"
          >
            {monthJumps.map(({ day, month, year, startsYear }) => (
              <span className="timeline-month-jump-item" key={day}>
                {startsYear ? (
                  <span className="timeline-month-year" aria-hidden="true">
                    {year}
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`${month} ${year}`}
                  aria-current={
                    day.startsWith(visibleMonth) ? "date" : undefined
                  }
                  onClick={() => void jumpToMonth(day)}
                >
                  {month}
                </button>
              </span>
            ))}
          </nav>
        </div>
      </div>
      {isChoosingSummonDate ? (
        <div className="timeline-preference-notice" role="status">
          <span>Click any date column on the timeline to plan summons.</span>
          <button
            type="button"
            onClick={() => {
              setIsChoosingSummonDate(false);
              planButtonRef.current?.focus();
            }}
          >
            Cancel
          </button>
        </div>
      ) : null}
      {!forecastReady && !selectedDay ? forecastHistoryMessage : null}
      {rewardStorageError ? (
        <p className="timeline-preference-notice" role="status">
          Your browser could not save forecast settings. Changes apply until you
          reload this page.
        </p>
      ) : null}
      {user && plannerSync.status === "LOCAL_ONLY" ? (
        <p className="timeline-preference-notice" role="status">
          Cloud sync is unavailable. Changes are still saved in this browser.
        </p>
      ) : null}
      {user &&
      plannerSync.status === "CONFLICT" &&
      !plannerSync.conflict?.open ? (
        <div className="timeline-preference-notice" role="status">
          <span>Cloud sync is paused until you choose which copy to keep.</span>
          <button type="button" onClick={plannerSync.openConflict}>
            Choose a copy
          </button>
        </div>
      ) : null}
      {entries.length === 0 ? (
        <p className="timeline-preference-notice" role="status">
          No events or summoning campaigns are available for this period.
          Balances and summon planning are still available.
        </p>
      ) : null}
      {summonStorageWarning ? (
        <p className="timeline-preference-notice" role="status">
          {summonStorageWarning} Other saved sessions remain available.
        </p>
      ) : null}
      {timelineLoadError ? (
        <div className="timeline-preference-notice" role="status">
          <span>
            The timeline is available through{" "}
            <time dateTime={loadedTimeline.throughDay}>
              {loadedTimeline.throughDay}
            </time>
            . Later dates could not load.
          </span>
          <button
            type="button"
            onClick={() => {
              setTimelineLoadError(false);
            }}
          >
            Retry
          </button>
        </div>
      ) : null}
      {loadingWindowIndex !== null ? (
        <p className="sr-only" role="status">
          Loading later timeline dates.
        </p>
      ) : null}
      <div
        className="timeline-workspace"
        data-has-selection={hasDetailsSelection ? "true" : "false"}
      >
        <nav className="timeline-sidebar-tabs" aria-label="Planner views">
          {sidebarTabs.map(({ value, label, id, accessibleLabel }) => (
            <button
              key={value}
              id={id}
              type="button"
              aria-label={accessibleLabel}
              aria-current={activeSidebar === value ? "page" : undefined}
              onClick={() => activateSidebar(value)}
            >
              <span>{label}</span>
              {value === "plans" && plannedSessionCount > 0 ? (
                <span className="timeline-tab-badge" aria-hidden="true">
                  {plannedSessionCount}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
        <div
          ref={scrollFrameRef}
          className="timeline-scroll-frame"
          onPointerOver={(event) => {
            if (event.pointerType === "touch" || pan.current) return;
            const target = timelineTooltipTarget(event.target);
            if (
              target &&
              target !== timelineTooltipTarget(event.relatedTarget)
            ) {
              showTimelineTooltip(target, event.clientX, event.clientY);
            }
          }}
          onPointerOut={(event) => {
            const target = timelineTooltipTarget(event.target);
            if (
              target &&
              target !== timelineTooltipTarget(event.relatedTarget)
            ) {
              setTimelineTooltip(null);
            }
          }}
          onFocus={(event) => {
            const target = timelineTooltipTarget(event.target);
            if (target?.matches(":focus-visible")) showTimelineTooltip(target);
          }}
          onBlur={() => setTimelineTooltip(null)}
          onKeyDownCapture={(event) => {
            if (event.key !== "Escape" || !timelineTooltip) return;
            event.preventDefault();
            setTimelineTooltip(null);
          }}
          onClickCapture={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest(".timeline-pull-info")
            )
              return;
            setTimelineTooltip(null);
          }}
        >
          <div
            ref={scrollRef}
            className="timeline-scroll"
            role="region"
            aria-label="Two-year schedule. Scroll horizontally through dates."
            aria-busy={loadingWindowIndex !== null}
            tabIndex={0}
            onScroll={() => {
              setTimelineTooltip(null);
              updateDayViewport();
            }}
            onPointerDown={(event) => {
              pan.current = null;
              if (
                event.button !== 0 ||
                event.pointerType !== "mouse" ||
                !(event.target instanceof Element) ||
                !event.target.closest(".timeline-ledger") ||
                event.target.closest(
                  "button, a, input, select, summary, .timeline-start-cell",
                ) ||
                event.clientY >=
                  event.currentTarget.getBoundingClientRect().top +
                    event.currentTarget.clientHeight
              )
                return;
              pan.current = {
                pointerId: event.pointerId,
                x: event.clientX,
                left: event.currentTarget.scrollLeft,
              };
            }}
            onPointerMove={(event) => {
              const drag = pan.current;
              if (drag?.pointerId !== event.pointerId || !(event.buttons & 1))
                return;
              const distance = drag.x - event.clientX;
              const scroll = event.currentTarget;
              if (!scroll.hasPointerCapture(event.pointerId)) {
                if (Math.abs(distance) < 4) return;
                scroll.setPointerCapture(event.pointerId);
                scroll.dataset.panning = "true";
              }
              scroll.scrollLeft = drag.left + distance;
            }}
            onPointerUp={(event) => {
              pan.current = null;
              delete event.currentTarget.dataset.panning;
            }}
            onPointerCancel={(event) => {
              pan.current = null;
              delete event.currentTarget.dataset.panning;
            }}
            onPointerLeave={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                pan.current = null;
              }
            }}
            onLostPointerCapture={(event) => {
              pan.current = null;
              delete event.currentTarget.dataset.panning;
            }}
          >
            <div ref={ledgerRef} className="timeline-ledger" style={gridStyle}>
              <section
                className="timeline-start-cell timeline-start-story"
                aria-label="Quick forecast setup"
              >
                <div className="timeline-start-inline-setup">
                  <p className="timeline-start-eyebrow">Quick setup</p>
                  <label className="timeline-start-field">
                    <span>Main story</span>
                    <select
                      value={playerProfile?.storyProgress?.mainWarId ?? ""}
                      onChange={(event) =>
                        changeMainStory(Number(event.target.value) || null)
                      }
                    >
                      <MainStoryOptions />
                    </select>
                  </label>
                  <div className="timeline-start-pair">
                    <label className="timeline-start-field">
                      <span>Total logins</span>
                      <ForecastCountInput
                        amount={currentTotalLogins}
                        onSave={changeTotalLogins}
                      />
                    </label>
                    <label className="timeline-start-field">
                      <span>Reserve pulls</span>
                      <ForecastCountInput
                        amount={currentReservePulls}
                        onSave={changeReservePulls}
                      />
                    </label>
                  </div>
                  <label className="timeline-start-field">
                    <span>Appearance</span>
                    <select
                      value={appearancePreference}
                      onChange={(event) =>
                        setAppearance(parseAppearance(event.target.value))
                      }
                    >
                      <option value="system">System</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                  <div className="timeline-start-checks">
                    <label className="timeline-start-check">
                      <input
                        type="checkbox"
                        checked={pullFragments}
                        onChange={(event) =>
                          changeFragmentPreference(event.target.checked)
                        }
                      />
                      <span>Auto-convert fragments</span>
                    </label>
                    <label className="timeline-start-check">
                      <input
                        type="checkbox"
                        checked={currentMonthlyTickets}
                        onChange={(event) =>
                          changeMonthlyTickets(event.target.checked)
                        }
                      />
                      <span>MP tickets (5/mo)</span>
                    </label>
                    <label className="timeline-start-check">
                      <input
                        type="checkbox"
                        checked={currentWeeklyMissions}
                        onChange={(event) =>
                          changeWeeklyMissions(event.target.checked)
                        }
                      />
                      <span>Weekly missions</span>
                    </label>
                  </div>
                  <div className="timeline-start-actions">
                    <button
                      type="button"
                      className="timeline-tonal-button"
                      onClick={() => {
                        setHelpFromStart(false);
                        settingsReturnFocusRef.current =
                          "timeline-forecast-profile-heading";
                        setSettingsPanel("settings");
                      }}
                    >
                      All settings
                    </button>
                    <button
                      id="timeline-start-help"
                      type="button"
                      className="timeline-tonal-button"
                      onClick={() => {
                        setHelpFromStart(true);
                        setSettingsPanel("help");
                      }}
                    >
                      How it works
                    </button>
                  </div>
                </div>

                <div className="timeline-start-mobile-setup">
                  <button
                    id="timeline-start-setup"
                    type="button"
                    className="timeline-tonal-button timeline-start-mobile-trigger"
                    onClick={() => {
                      setHelpFromStart(false);
                      settingsReturnFocusRef.current =
                        "timeline-forecast-profile-heading";
                      setSettingsPanel("settings");
                    }}
                  >
                    Quick setup
                  </button>
                </div>
              </section>
              {availability?.ranges.map((range) => {
                const first =
                  range.start > view.days[0]! ? range.start : view.days[0]!;
                const last =
                  range.end < view.days.at(-1)! ? range.end : view.days.at(-1)!;
                if (last < first) return null;
                return (
                  <span
                    key={`availability:${first}:${last}`}
                    className="timeline-availability-day-column"
                    data-estimated={range.estimated}
                    aria-hidden="true"
                    style={{
                      left:
                        calendarDayDistance(view.days[0]!, first) *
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
                onSelectDay={selectDayCell}
              />

              {view.layouts
                .filter(({ category }) => category !== "INCOME_SOURCE")
                .map((layout) => (
                  <CategoryRow
                    key={layout.category}
                    layout={layout}
                    selectedKey={selectedKey}
                    markers={changeMarkers.entries}
                    availability={
                      layout.category === "SUMMONING_CAMPAIGN"
                        ? availability
                        : undefined
                    }
                    timeZone={calendar.timeZone}
                    onSelect={selectScheduleEntry}
                    onPlan={
                      layout.category === "SUMMONING_CAMPAIGN"
                        ? openRailPlan
                        : undefined
                    }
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
                dayMarkers={changeMarkers.days}
                shortfallIds={planShortfalls}
                reserveWarningDays={reserveWarningDays}
                onOpenPlan={(session) => {
                  void navigateToSession(session).catch(() =>
                    setTimelineLoadError(true),
                  );
                }}
                onSelect={selectDayCell}
              />
              <TimelineIncomeLedger
                days={visibleDays}
                startIndex={viewportStart}
                cells={view.incomeCells}
                selectedKey={selectedIncomeKey}
                markers={changeMarkers.cells}
                resources={visibleResources}
                startingBalances={startingBalances}
                onSaveStartingBalance={
                  forecastReady ? saveStartingBalance : undefined
                }
                onSelect={selectIncomeCell}
              />
            </div>
          </div>

          <div className="timeline-frozen-date" aria-hidden="true">
            {monthYearFormat.format(new Date(`${visibleMonth}-01T12:00:00Z`))}
          </div>
          <div className="timeline-frozen-categories">
            <div className="timeline-frozen-category-track">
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
                          data-timeline-tooltip={`Total pulls\n${pullForecastHelp}`}
                          onClick={(event) => {
                            if (timelineTooltip?.lines[0] === "Total pulls") {
                              setTimelineTooltip(null);
                            } else {
                              showTimelineTooltip(event.currentTarget);
                            }
                          }}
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
                            <path
                              d="M8 7.25v4"
                              strokeLinecap="round"
                            />
                            <circle
                              cx="8"
                              cy="4.75"
                              r="0.75"
                              fill="currentColor"
                              stroke="none"
                            />
                          </svg>
                        </button>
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
                        onClick={() => {
                          const enabled = visibleResources.length === 0;
                          setResourceDetails(enabled);
                          saveTimelinePreference(resourceDetailsKey, enabled);
                        }}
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
                      data-short-label={
                        category === "SUMMONING_CAMPAIGN"
                          ? "Banners"
                          : undefined
                      }
                    >
                      {categoryNames[category]}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <TimelineDetailsLayer
          active={hasDetailsSelection}
          labelledBy={detailsHeadingId}
          selectionKey={detailsSelectionKey}
          returnFocusId={
            methodologyPanelOpen && helpFromStart
              ? "timeline-start-help"
              : settingsPanel
                ? "timeline-settings-button"
                : changesPanelOpen
                  ? "timeline-changes-button"
                  : searchPanelOpen
                    ? "timeline-search-button"
                    : selectedDay
                      ? `timeline-day-${selectedDay}`
                      : undefined
          }
          onClose={closeActiveDetails}
        >
          {settingsPanelOpen ? (
            <TimelineSettingsDetails
              lastCheckedAt={lastCheckedAt}
              backupControls={
                <PlannerBackupControls
                  payload={plannerPayload}
                  onRestore={replaceLocalPlannerState}
                />
              }
              signedIn={Boolean(user)}
              onClose={closeActiveDetails}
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
                          onClick={() => changePullDisplay(value)}
                        >
                          <span className="timeline-segment-label">
                            {label}
                          </span>
                          <span className="timeline-segment-example">
                            {example}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="timeline-settings-subsection timeline-settings-resource-rows">
                    <h4>Resource rows</h4>
                    <p>
                      Choose which rows appear when resources are expanded.
                    </p>
                    <div className="timeline-settings-checkbox-list">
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
                    <div className="timeline-balance-fields">
                      {forecastResourceTypes.map((resource) => (
                        <StartingBalanceInput
                          key={resource}
                          standalone
                          label={incomeResourceLabels[resource]}
                          amount={startingBalances[resource]}
                          onSave={
                            forecastReady
                              ? (amount) =>
                                  saveStartingBalance(resource, amount)
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  </section>
                  <label className="summon-checkbox-field">
                    <input
                      type="checkbox"
                      checked={pullFragments}
                      onChange={(event) =>
                        changeFragmentPreference(event.target.checked)
                      }
                    />
                    Automatically convert SQ fragments
                  </label>
                  <PlayerForecastPanel
                    profile={playerProfile}
                    today={calendar.today}
                    onSave={(profile) =>
                      saveProfile({
                        ...profile,
                        snapshot:
                          inlineProfileRef.current?.snapshot ??
                          profile.snapshot,
                      })
                    }
                    onMainStoryChange={changeMainStory}
                    onOptionalStoriesChange={changeOptionalStories}
                    onTotalLoginsChange={changeTotalLogins}
                    onConsecutiveLoginDayChange={changeConsecutiveLoginDay}
                    onMonthlyTicketsChange={changeMonthlyTickets}
                    onWeeklyMissionsChange={changeWeeklyMissions}
                    onReservePullsChange={changeReservePulls}
                    settingsOnly
                  />
                </>
              }
            />
          ) : changesPanelOpen ? (
            <PlannerChangesDetails
              sessions={summonSessions}
              unavailableSessionIds={unavailableSessionIds}
              preferences={rewardPreferences}
              rewards={rewardChoices.items}
              servants={planServants.items}
              servantLookupFailed={planServants.failed}
              onRetryServants={planServants.retry}
              ledgerCells={view.incomeCells}
              forecast={{
                ready: forecastReady,
                throughDay: loadedTimeline.throughDay,
                profile: playerProfile,
              }}
              entries={entries}
              status={rewardChoices.status}
              timeZone={calendar.timeZone}
              fromDay={calendar.today}
              throughDay={scheduleEndDay}
              onRetry={rewardChoices.retry}
              onOpenSession={navigateToSession}
              onToggleMuted={(session, muted) =>
                persistSummonSessions(
                  updateSummonSession(summonSessions, session.id, { muted }),
                )
              }
              onOpenReward={navigateToEntry}
              onResetReward={(id) => saveRewardInclusion(id, null)}
              onClose={closeActiveDetails}
            />
          ) : searchPanelOpen ? (
            <TimelineSearchDetails
              pullEstimateForEntry={pullEstimateForEntry}
              state={searchState}
              onStateChange={setSearchState}
              scrollPosition={searchScrollPosition}
              scheduleStartDay={scheduleStartDay}
              timeZone={calendar.timeZone}
              onSelect={async (entry) => {
                await navigateToEntry(entry);
                setSearchResultKey(entry.key);
              }}
              onClose={closeActiveDetails}
            />
          ) : methodologyPanelOpen ? (
            <TimelineMethodologyDetails
              onClose={closeActiveDetails}
              onBack={
                helpFromStart
                  ? undefined
                  : () => returnToSettings("timeline-methodology-button")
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
                onClose={closeSelectedDay}
              />
              {forecastHistoryMessage}
              {forecastHistory.failed ? (
                <button
                  type="button"
                  className="timeline-tonal-button"
                  onClick={() => {
                    setSelectedDay(null);
                    openStartingBalances();
                  }}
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
              onSave={addSummonSession}
              onUpdate={replaceSummonSession}
              onDuplicate={copySummonSession}
              onMove={changeSummonSessionDay}
              onDelete={removeSummonSession}
              findAffordableDay={findAffordableDay}
              scheduleStartDay={view.days[0]}
              scheduleEndDay={view.days.at(-1)}
              timeZone={calendar.timeZone}
              onClose={closeSelectedDay}
              onBack={returnToPreviousSidebar}
              autoConvertFragments={pullFragments}
              onAutoConvertFragmentsChange={changeFragmentPreference}
            />
          ) : accountPanelOpen ? (
            <TimelineAccountDetails
              signedIn={Boolean(user)}
              authError={authError}
              onClose={closeActiveDetails}
              onBack={() => returnToSettings("timeline-account-button")}
            />
          ) : selectedIncomeCell ? (
            <TimelineIncomeDetails
              cell={selectedIncomeCell}
              rewardPreferences={rewardPreferences}
              profile={playerProfile}
              onSetRewardInclusion={saveRewardInclusion}
              onOpenProfile={() => {
                setSelectedIncomeKey(null);
                openStartingBalances();
              }}
              onClose={() => setSelectedIncomeKey(null)}
              onBack={returnToPreviousSidebar}
            />
          ) : selectedCampaignEntry ? (
            <BannerCampaignDetails
              key={selectedKey}
              entry={selectedCampaignEntry}
              pullEstimate={pullEstimateForEntry(selectedCampaignEntry)}
              searchQuery={
                searchResultKey === selectedKey ? searchState.query : undefined
              }
              timeZone={calendar.timeZone}
              onPreview={setAvailabilityPreview}
              onPlan={openPickupPlan}
              today={calendar.today}
              endDay={scheduleEndDay}
              onClose={closeActiveDetails}
              selectedKey={selectedKey}
              onBack={
                searchResultKey === selectedKey
                  ? returnToSearchFromEntry
                  : undefined
              }
            />
          ) : selectedEntry?.kind === "EVENT" ? (
            <TimelineEntryDetails
              key={selectedEntry.key}
              entry={selectedEntry}
              profile={playerProfile}
              timeZone={calendar.timeZone}
              rewardPreferences={rewardPreferences}
              onSetRewardInclusion={saveRewardInclusion}
              onSelectRelated={navigateToEntry}
              onBackToSearch={
                searchResultKey === selectedEntry.key
                  ? () => {
                      setSelectedKey(null);
                      setSearchPanelOpen(true);
                    }
                  : undefined
              }
              onClose={closeActiveDetails}
            />
          ) : (
            <TimelineDetailsPlaceholder
              profile={playerProfile}
              onOpenProfile={openStartingBalances}
              onChooseDate={toggleSummonDateSelection}
              planButtonRef={planButtonRef}
              nextPity={nextPity}
            />
          )}
        </TimelineDetailsLayer>
      </div>

      {timelineTooltip
        ? createPortal(
            <div
              className="timeline-tooltip"
              data-placement={timelineTooltip.placement}
              style={{ left: timelineTooltip.x, top: timelineTooltip.y }}
              aria-hidden="true"
            >
              <strong>{timelineTooltip.lines[0]}</strong>
              {timelineTooltip.lines.slice(1).map((line, index) => (
                <span key={index}>{renderTooltipLine(line)}</span>
              ))}
            </div>,
            document.body,
          )
        : null}
      {plannerSync.conflict?.open ? (
        <PlannerSyncConflictDialog
          localPayload={plannerPayload}
          cloud={plannerSync.conflict.cloud}
          onKeepDevice={() => void plannerSync.keepDeviceCopy()}
          onKeepCloud={() => void plannerSync.keepCloudCopy()}
          onClose={plannerSync.dismissConflict}
        />
      ) : null}
    </section>
  );
}
