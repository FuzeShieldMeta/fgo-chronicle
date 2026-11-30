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
import { sortFeaturedServants } from "~/shared/featured-servants";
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
  TimelineProfileDetails,
} from "~/app/timeline/_components/timeline-entry-details";
import { TimelineIncomeLedger } from "~/app/timeline/_components/timeline-income-ledger";
import { TimelineDayDetails } from "~/app/timeline/_components/timeline-day-details";
import {
  TimelineSearchDetails,
  type TimelineSearchState,
} from "./timeline-search-details";
import { PlannerChangesDetails } from "./planner-changes-details";
import { useRewardChoiceDetails } from "./use-reward-choice-details";
import { personalChangeDescription } from "./personal-change-markers";
import {
  buildPlannerChangeMarkers,
  type PersonalChangeMarker,
} from "../_lib/planner-change-markers";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
import { TimelineDetailsLayer } from "~/app/timeline/_components/timeline-details-layer";
import type { TimelineAccountUser } from "~/app/timeline/_components/timeline-account-details";
import { TimelineAccountDetails } from "~/app/timeline/_components/timeline-account-details";
import { TimelineMethodologyDetails } from "./timeline-methodology";
import { TimelinePanelHeader } from "./timeline-panel-header";
import {
  scheduleStatusNames as statusNames,
  formatCalendarDay,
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
  findEarliestAffordableSummonDay,
  forecastBalancesOnDay,
  incomeResourceIcons,
  incomeResourceLabels,
  summonSessionBalances,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  forecastResourceTypes,
  clearPlayerForecastProfile,
  loadPlayerForecastProfile,
  savePlayerForecastProfile,
  type PlayerForecastProfile,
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

type LocalCalendar = {
  today: string;
  timeZone: string;
};

type RailTooltip = {
  key: string;
  name: string;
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
  onShowTooltip,
  onHideTooltip,
  availability,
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
  onShowTooltip: (
    entry: TimelineEntry,
    target: HTMLButtonElement,
    pointerX?: number,
    pointerY?: number,
  ) => void;
  onHideTooltip: (key: string) => void;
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
        aria-label={`${intervalLabel(entry, timeZone)}${marker ? `. ${personalChangeDescription(marker)}. See Saved plans for saved choices.` : ""}`}
        aria-pressed={selected}
        onClick={() => {
          onHideTooltip(entry.key);
          onSelect(entry);
        }}
        onPointerEnter={(event) =>
          onShowTooltip(
            entry,
            event.currentTarget,
            event.clientX,
            event.clientY,
          )
        }
        onPointerLeave={() => onHideTooltip(entry.key)}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) {
            onShowTooltip(entry, event.currentTarget);
          }
        }}
        onBlur={() => onHideTooltip(entry.key)}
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
  onShowTooltip,
  onHideTooltip,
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
  onShowTooltip: (
    entry: TimelineEntry,
    target: HTMLButtonElement,
    pointerX?: number,
    pointerY?: number,
  ) => void;
  onHideTooltip: (key: string) => void;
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
            onShowTooltip={onShowTooltip}
            onHideTooltip={onHideTooltip}
          />
        ))}
      </div>
    </section>
  );
});

const DateAxisTrack = memo(function DateAxisTrack({
  days,
  dayLabels,
  summonSessionsByDay,
  dayMarkers,
  selectedDay,
  isChoosingSummonDate,
  onSelectDay,
}: {
  days: readonly string[];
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
      <div
        className="timeline-date-track"
        aria-label="Calendar dates"
        data-choosing-date={isChoosingSummonDate}
      >
        {days.map((day) => {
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
              data-month-start={isMonthStart ? "true" : "false"}
              data-selected={selectedDay === day ? "true" : undefined}
              data-has-sessions={hasSessions ? "true" : undefined}
              data-personal-change={
                marker?.reward
                  ? hasSessions
                    ? "mixed"
                    : "reward"
                  : hasSessions
                    ? "summon"
                    : undefined
              }
              title={`Plan summons for ${label.weekday}, ${label.month} ${label.day}`}
              aria-label={`${label.weekday}, ${label.month} ${label.day}.${sessionLabel}${marker?.reward ? " Has saved reward choices. See Saved plans for details." : ""} Select this date to plan summons.`}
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
  const [rewardPreferences, setRewardPreferences] = useState<RewardPreferences>(
    createRewardPreferences,
  );
  const [rewardStorageError, setRewardStorageError] = useState(false);
  const [summonSessions, setSummonSessions] = useState<SummonSession[]>([]);
  const [summonStorageWarning, setSummonStorageWarning] = useState<
    string | null
  >(null);
  const [profilePanelOpen, setProfilePanelOpen] = useState(false);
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
  const settingsPanelOpen = settingsPanel === "settings";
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
  const [railTooltip, setRailTooltip] = useState<RailTooltip | null>(null);
  const scheduleRef = useRef<HTMLElement>(null);
  const scrollFrameRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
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
    () => summonSessions.filter(({ id }) => !unavailableSessionIds.has(id)),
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
      profilePanelOpen,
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
      setPlayerProfile(loadPlayerForecastProfile(window.localStorage));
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
      selectedDay !== null ||
      profilePanelOpen
    ) {
      closePanel("account");
      closePanel("settings");
    }
  }, [
    profilePanelOpen,
    selectedDay,
    selectedIncomeKey,
    selectedKey,
    closePanel,
  ]);

  useEffect(() => {
    if (!methodologyPanelOpen && !settingsPanelOpen) return;
    setChangesPanelOpen(false);
    setSearchPanelOpen(false);
    setIsChoosingSummonDate(false);
    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDay(null);
    setProfilePanelOpen(false);
    closePanel("account");
  }, [methodologyPanelOpen, settingsPanelOpen, closePanel]);

  useEffect(() => {
    if (
      selectedKey ||
      selectedIncomeKey ||
      selectedDay ||
      profilePanelOpen ||
      accountPanelOpen
    ) {
      closePanel("help");
      setSearchPanelOpen(false);
      setChangesPanelOpen(false);
    }
  }, [
    selectedKey,
    selectedIncomeKey,
    selectedDay,
    profilePanelOpen,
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
      setSelectedDayBannerId(pickup.id);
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

  function saveProfile(profile: PlayerForecastProfile) {
    setPlayerProfile(profile);
    try {
      savePlayerForecastProfile(window.localStorage, profile);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
    setProfilePanelOpen(false);
  }

  function replaceLocalPlannerState(payload: typeof plannerPayload) {
    setPlayerProfile(payload.profile);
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
        document.getElementById(`timeline-day-${session.day}`)?.scrollIntoView({
          block: "nearest",
          inline: "center",
          behavior: "auto",
        });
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

    setProfilePanelOpen(false);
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

  const showRailTooltip = useCallback(
    (
      entry: TimelineEntry,
      target: HTMLButtonElement,
      pointerX?: number,
      pointerY?: number,
    ) => {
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

      setRailTooltip({
        key: entry.key,
        name: entry.name,
        ...position,
      });
    },
    [],
  );

  const hideRailTooltip = useCallback((key: string) => {
    setRailTooltip((current) => (current?.key === key ? null : current));
  }, []);

  const selectDayCell = useCallback((day: string) => {
    setIsChoosingSummonDate(false);
    setProfilePanelOpen(false);
    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDayBannerId(null);
    setSelectedDaySessionId(null);
    setSelectedDayServantId(null);
    setSelectedDay(day);
  }, []);

  const selectIncomeCell = useCallback((cell: IncomeLedgerCell) => {
    setIsChoosingSummonDate(false);
    setProfilePanelOpen(false);
    setSelectedKey(null);
    setSelectedDay(null);
    setSelectedIncomeKey(cell.key);
  }, []);

  const selectScheduleEntry = useCallback((entry: TimelineEntry) => {
    setIsChoosingSummonDate(false);
    setProfilePanelOpen(false);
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
    "--timeline-category-label-width": `${timelineLayout.categoryLabelWidth}px`,
    "--timeline-min-schedule-category-height": `${timelineLayout.minimumScheduleCategoryHeight}px`,
    "--timeline-income-resource-count": timelineLayout.incomeResourceCount,
    "--timeline-sticky-label-inset": `${timelineLayout.stickyLabelInset}px`,
  } as CSSProperties;
  const gridStyle = {
    width: `${view.days.length * timelineLayout.dayWidth}px`,
  } as CSSProperties;
  const selectedDayIndex = selectedDay ? view.days.indexOf(selectedDay) : -1;
  const selectedDayBanners = selectedDay
    ? entries.flatMap((entry) => {
        if (entry.kind !== "BANNER" || entry.campaignAggregate) return [];
        const { start, end } = pickupDayRange(entry, calendar.timeZone);
        return selectedDay >= start && selectedDay <= end
          ? [{ id: entry.id, name: entry.name }]
          : [];
      })
    : [];
  const selectedDaySessions = selectedDay
    ? summonSessions.filter(({ day }) => day === selectedDay)
    : [];
  const selectedDayBalances =
    selectedDay && forecastReady
      ? forecastBalancesOnDay(
          view.incomeCells,
          playerProfile,
          view.days[0] ?? calendar.today,
          selectedDay,
        )
      : null;
  const daySessionBalances = useMemo(
    () =>
      selectedDay && forecastReady
        ? summonSessionBalances({
            cells: view.incomeCells,
            sessions: forecastSessions,
            profile: playerProfile,
            fromDay: calendar.today,
            throughDay: selectedDay,
          })
        : undefined,
    [
      selectedDay,
      forecastReady,
      view.incomeCells,
      forecastSessions,
      playerProfile,
      calendar.today,
    ],
  );
  const findAffordableDay =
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
      : undefined;
  const hasDetailsSelection = Boolean(
    selectedEntry !== null ||
    selectedIncomeCell !== null ||
    selectedDay !== null ||
    profilePanelOpen ||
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
            : profilePanelOpen
              ? "profile"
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
            : profilePanelOpen
              ? "timeline-profile-heading"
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
      document.getElementById("timeline-settings-button")?.focus();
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
    setProfilePanelOpen(false);
    setSelectedIncomeKey(null);
    setSelectedKey(null);
  }, [
    changesPanelOpen,
    closeSelectedDay,
    searchPanelOpen,
    selectedDay,
    setSettingsPanel,
    settingsPanel,
  ]);

  function returnToSettings(targetId: string) {
    settingsReturnFocusRef.current = targetId;
    setSettingsPanel("settings");
  }

  return (
    <section
      ref={scheduleRef}
      className="timeline-shell"
      aria-label="Two-year schedule"
      data-sync-status={plannerSync.status}
      style={timelineStyle}
    >
      <h2 className="sr-only">Two-year schedule</h2>
      <div className="timeline-toolbar">
        <div className="timeline-toolbar-actions">
          <div className="timeline-legend" aria-label="Schedule status legend">
            {Object.entries(statusNames).map(([status, name]) => (
              <span key={status} data-status={status}>
                <i aria-hidden="true" />
                {name}
              </span>
            ))}
          </div>

          <button
            ref={planButtonRef}
            type="button"
            className="timeline-tonal-button timeline-toolbar-action"
            data-primary-action
            aria-label={
              isChoosingSummonDate
                ? "Cancel choosing a summon planning date"
                : "Choose a summon planning date"
            }
            aria-pressed={isChoosingSummonDate}
            onClick={toggleSummonDateSelection}
          >
            <span
              className="timeline-toolbar-action-label"
              data-short-label={isChoosingSummonDate ? "Choose" : "Plan"}
              aria-hidden="true"
            >
              <span>
                {isChoosingSummonDate ? "Choose a date" : "Plan summons"}
              </span>
            </span>
          </button>

          <button
            id="timeline-search-button"
            type="button"
            className="timeline-tonal-button timeline-toolbar-action"
            aria-label="Search timeline"
            aria-expanded={searchPanelOpen}
            onClick={() => {
              setIsChoosingSummonDate(false);
              setSelectedKey(null);
              setSelectedIncomeKey(null);
              setSelectedDay(null);
              setProfilePanelOpen(false);
              setSettingsPanel(null);
              setSearchPanelOpen(true);
            }}
          >
            <span
              className="timeline-toolbar-action-label"
              data-short-label="Search"
              aria-hidden="true"
            >
              <span>Search</span>
            </span>
          </button>

          <button
            id="timeline-changes-button"
            type="button"
            className="timeline-tonal-button timeline-toolbar-action"
            aria-label="Saved plans"
            aria-expanded={changesPanelOpen}
            onClick={() => {
              setIsChoosingSummonDate(false);
              setSelectedKey(null);
              setSelectedIncomeKey(null);
              setSelectedDay(null);
              setProfilePanelOpen(false);
              setSettingsPanel(null);
              setSearchPanelOpen(false);
              setChangesPanelOpen(true);
            }}
          >
            <span
              className="timeline-toolbar-action-label"
              data-short-label="Saved plans"
              aria-hidden="true"
            >
              <span>Saved plans</span>
            </span>
          </button>

          <button
            type="button"
            className="timeline-tonal-button timeline-toolbar-action"
            aria-label="Balances"
            aria-expanded={profilePanelOpen}
            data-attention={playerProfile ? undefined : "true"}
            onClick={() => {
              setIsChoosingSummonDate(false);
              setSelectedKey(null);
              setSelectedIncomeKey(null);
              setSelectedDay(null);
              setProfilePanelOpen(true);
            }}
          >
            <span
              className="timeline-toolbar-action-label"
              data-short-label="Balance"
              aria-hidden="true"
            >
              <span>Balances</span>
            </span>
          </button>

          <button
            type="button"
            className="timeline-tonal-button timeline-toolbar-action"
            aria-label="Today"
            onClick={() => {
              setIsChoosingSummonDate(false);
              setSearchPanelOpen(false);
              returnToToday();
            }}
          >
            <span
              className="timeline-toolbar-action-label"
              data-short-label="Today"
              aria-hidden="true"
            >
              <span>Today</span>
            </span>
          </button>
        </div>
      </div>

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
        <div ref={scrollFrameRef} className="timeline-scroll-frame">
          <div
            ref={scrollRef}
            className="timeline-scroll"
            role="region"
            aria-label="Two-year schedule. Scroll horizontally through dates."
            aria-busy={loadingWindowIndex !== null}
            tabIndex={0}
            onScroll={() => {
              setRailTooltip(null);
            }}
          >
            <div ref={ledgerRef} className="timeline-ledger" style={gridStyle}>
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
              {view.days.map((day, index) => {
                const marker = changeMarkers.days.get(day);
                return marker ? (
                  <span
                    key={`change:${day}`}
                    className="timeline-personal-day-column"
                    data-personal-change={
                      marker.reward
                        ? marker.summon
                          ? "mixed"
                          : "reward"
                        : "summon"
                    }
                    style={{
                      left: index * timelineLayout.dayWidth,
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
                days={view.days}
                dayLabels={dayLabels}
                summonSessionsByDay={forecastSessionsByDay}
                dayMarkers={changeMarkers.days}
                selectedDay={selectedDay}
                isChoosingSummonDate={isChoosingSummonDate}
                onSelectDay={selectDayCell}
              />

              {view.layouts.map((layout) =>
                layout.category === "INCOME_SOURCE" ? (
                  <TimelineIncomeLedger
                    key={layout.category}
                    days={view.days}
                    cells={view.incomeCells}
                    selectedKey={selectedIncomeKey}
                    markers={changeMarkers.cells}
                    onSelect={selectIncomeCell}
                  />
                ) : (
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
                    onShowTooltip={showRailTooltip}
                    onHideTooltip={hideRailTooltip}
                  />
                ),
              )}
            </div>
          </div>

          <div className="timeline-frozen-date" aria-hidden="true">
            Date
          </div>
          <div className="timeline-frozen-categories" aria-hidden="true">
            <div className="timeline-frozen-category-track">
              {view.layouts.map(({ category }) => (
                <div
                  key={category}
                  className="timeline-category-label"
                  data-category={category}
                >
                  {category === "INCOME_SOURCE" ? (
                    <div className="timeline-income-labels">
                      {forecastResourceTypes.map((itemType) => (
                        <span key={itemType} data-resource={itemType}>
                          <Image
                            className="timeline-income-resource-icon"
                            src={incomeResourceIcons[itemType]}
                            alt=""
                            width={timelineLayout.incomeResourceIconSize}
                            height={timelineLayout.incomeResourceIconSize}
                            loading="eager"
                          />
                          <b>{incomeResourceLabels[itemType]}</b>
                        </span>
                      ))}
                    </div>
                  ) : (
                    categoryNames[category]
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
            settingsPanel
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
              signedIn={Boolean(user)}
              onClose={closeActiveDetails}
              returnFocusRef={settingsReturnFocusRef}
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
              onOpenReward={navigateToEntry}
              onResetReward={(id) => saveRewardInclusion(id, null)}
              onClose={closeActiveDetails}
            />
          ) : searchPanelOpen ? (
            <TimelineSearchDetails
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
              onBack={() => returnToSettings("timeline-methodology-button")}
            />
          ) : selectedDay && !forecastReady ? (
            <aside
              className="timeline-details timeline-day-details"
              data-empty="false"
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
                    setProfilePanelOpen(true);
                  }}
                >
                  Update balances
                </button>
              ) : null}
            </aside>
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
            />
          ) : profilePanelOpen ? (
            <TimelineProfileDetails
              profile={playerProfile}
              today={calendar.today}
              onSaveProfile={saveProfile}
              onClose={() => setProfilePanelOpen(false)}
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
                setProfilePanelOpen(true);
              }}
              onClose={() => setSelectedIncomeKey(null)}
            />
          ) : selectedCampaignEntry ? (
            <BannerCampaignDetails
              key={selectedKey}
              entry={selectedCampaignEntry}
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
              today={calendar.today}
              onSaveProfile={saveProfile}
              onOpenProfile={() => setProfilePanelOpen(true)}
            />
          )}
        </TimelineDetailsLayer>
      </div>

      {railTooltip
        ? createPortal(
            <div
              className="timeline-rail-tooltip"
              data-placement={railTooltip.placement}
              style={{ left: railTooltip.x, top: railTooltip.y }}
              aria-hidden="true"
            >
              {railTooltip.name}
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
