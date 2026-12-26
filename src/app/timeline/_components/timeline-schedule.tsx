"use client";
import {
  isPaidBannerFormat,
  isStandardPlannableBanner,
} from "~/shared/banner-format";
import { sortFeaturedServants } from "~/shared/featured-servants";
import {
  focusAndSelectInput,
  isCommandKBlocked,
  isCommandKShortcut,
  isSlashShortcutBlocked,
} from "~/app/_lib/use-search-shortcut";
import {
  getScheduleBadges,
  isPaidScheduleTitle,
} from "../_lib/schedule-badges";
import { eventArtworkUrl } from "../_lib/timeline-rail-artwork";
import { computeTrackRibbons } from "../_lib/ribbon-geometry";
import {
  campaignContainsEntry,
  findNextAvailablePickupForServant,
  isSummonPickupAvailable,
  relinkPlannedSessions,
  unavailablePlannedSessionIds,
  pickupDayRange,
  groupTimelineCampaigns,
  campaignAvailability,
  type CampaignAvailabilityPreview,
  pickupPlanningDay,
  type CampaignEntry,
  type CampaignPickup,
} from "../_lib/banner-campaign";
import { legacyBannerFamilyById } from "../_lib/legacy-banner-families";
import {
  StoryCatalogueContext,
  useStoryCatalogue,
} from "./story-catalogue-provider";
import { storyChapters, type StoryChapter } from "../_lib/story-progress";
import { TimelineToolbar } from "./timeline-toolbar";
import {
  TimelineGrid,
  type EventRewardTotal,
  type LedgerEntry,
} from "./timeline-grid";
import { TimelineSidebar } from "./timeline-sidebar";
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import {
  pullForecastTemporalLabel,
  type PullBudget,
  type PullDisplay,
} from "./timeline-pull-forecast";
import { forecastPullBudget, summonPityThreshold } from "../_lib/summon-cost";
import { formatCalendarDay } from "../_lib/schedule-date";
import type { TimelineSearchState } from "./timeline-search-details";
import { useRewardChoiceDetails } from "./use-reward-choice-details";
import { buildPlannerChangeMarkers } from "../_lib/planner-change-markers";
import {
  loadAllDestinyOrderPicks,
  loadGssrRatings,
  saveAllDestinyOrderPicks,
  saveGssrRatings,
  type DestinyOrderPicksMap,
  type GssrRatingsMap,
} from "../_lib/paid-planner-state";
import {
  loadWishlist,
  saveWishlist,
  setWishlistTier,
  type WishlistItem,
  type WishlistTier,
} from "../_lib/wishlist";
import type { TimelineSearchEntry } from "~/shared/timeline-search";
import type { TimelineAccountUser } from "~/app/timeline/_components/timeline-account-details";
import { useTimelineSettings } from "./timeline-settings";
import { PlannerSyncConflictDialog } from "~/app/timeline/_components/planner-sync-conflict-dialog";
import { usePlannerStateSync } from "~/app/timeline/_components/use-planner-state-sync";
import {
  useForecastHistory,
  useHistoricalPickupAvailability,
} from "./use-forecast-history";
import { useServantDetails } from "./use-servant-details";
import { useMediaQuery } from "./use-media-query";
import {
  buildIncomeLedger,
  cellKey,
  findEarliestAffordableSummonDay,
  forecastBalancesOnDay,
  incomeResourceLabels,
  summonSessionBalances,
  type IncomeLedgerCell,
} from "~/app/timeline/_lib/income-ledger";
import {
  advanceLoginCountsForDate,
  forecastResourceTypes,
  createDefaultPlayerForecastProfile,
  defaultTotalLoginCount,
  clearPlayerForecastProfile,
  loadPlayerForecastProfile,
  playerForecastStorageKey,
  savePlayerForecastProfile,
  type PlayerForecastProfile,
  type ForecastResourceType,
} from "~/app/timeline/_lib/player-forecast";
import {
  canonicalPlannerStateJson,
  clearPlannerLocalOwner,
  clearPlannerSyncMarker,
  createEmptyPlannerStatePayload,
  createPlannerStatePayload,
  hasMeaningfulPlannerData,
  loadAnyPlannerSyncMarker,
  loadPlannerLocalOwner,
  savePlannerLocalOwner,
} from "~/app/timeline/_lib/planner-state";
import {
  clearPlannerMirror,
  isIndexedDbAvailable,
  isPlannerStorageKey,
  readPlannerMirrorRecord,
  writePlannerMirror,
} from "~/app/timeline/_lib/planner-storage-mirror";
import {
  createRewardPreferences,
  loadRewardPreferences,
  saveRewardPreferences,
  setRewardInclusion,
  setRewardInclusions,
  type RewardPreferences,
} from "~/app/timeline/_lib/reward-preferences";
import {
  compareSummonSessions,
  deleteSummonSession,
  duplicateSummonSession,
  findMatchingSummonSessions,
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
  layoutSchedule,
} from "~/app/timeline/_lib/schedule-layout";
import {
  ribbonLayout,
  timelineLayout,
  timelineSchedule,
} from "~/app/timeline/_lib/timeline-layout-config";
import {
  defaultTimelineDisplaySettings,
  loadCategoryRailCompactPreference,
  loadClassicStackingPreference,
  loadHiddenResourcesPreference,
  loadPullFragmentsPreference,
  loadResourceDetailsPreference,
  timelineDisplayStorageKeys,
} from "~/app/timeline/_lib/timeline-display-defaults";
import {
  matchFocusEntry,
  readFocusTargetFromLocation,
  stripFocusFromUrl,
} from "~/app/timeline/_lib/focus-link";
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
import type { TimelineEntry } from "~/app/timeline/_lib/timeline-types";
type TimelineWindow = PublicTimelineWindow;

const pullResources = [
  "SAINT_QUARTZ",
  "SAINT_QUARTZ_FRAGMENT",
  "SUMMON_TICKET",
] as const;

const mobileAutoScrollMediaQuery = `(max-width: ${timelineLayout.mobileDetailsBreakpointWidth}px), (max-height: ${timelineLayout.mobileLandscapeHeightThreshold}px) and (max-width: ${timelineLayout.mobileLandscapeMaxWidth}px)`;
const compactLandscapeMediaQuery = `(max-height: ${timelineLayout.mobileLandscapeHeightThreshold}px) and (max-width: ${timelineLayout.mobileLandscapeMaxWidth}px)`;

const monthShortFormat = new Intl.DateTimeFormat("en-NZ", {
  month: "short",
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

function isAbortError(error: unknown) {
  return error instanceof Error && error.name === "AbortError";
}

function createAbortError() {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function awaitWithAbortSignal<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (signal.aborted) reject(createAbortError());
        else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(
          signal.aborted
            ? createAbortError()
            : error instanceof Error
              ? error
              : new Error(String(error)),
        );
      },
    );
  });
}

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
  const [resourceDetails, setResourceDetails] = useState<boolean>(
    defaultTimelineDisplaySettings.resourceDetailsExpanded,
  );
  const [categoryRailCompact, setCategoryRailCompact] = useState<boolean>(
    defaultTimelineDisplaySettings.categoryRailCompact,
  );
  const categoryRailCompactRef = useRef(categoryRailCompact);
  categoryRailCompactRef.current = categoryRailCompact;
  const [hiddenResources, setHiddenResources] = useState<
    ForecastResourceType[]
  >(() => [...defaultTimelineDisplaySettings.hiddenResources]);
  const [pullFragments, setPullFragments] = useState<boolean>(
    defaultTimelineDisplaySettings.includeFragmentsInPulls,
  );
  const [classicStacking, setClassicStacking] = useState<boolean>(
    defaultTimelineDisplaySettings.classicStacking,
  );
  const [rewardPreferences, setRewardPreferences] = useState<RewardPreferences>(
    createRewardPreferences,
  );
  const [rewardStorageError, setRewardStorageError] = useState(false);
  const [summonSessions, setSummonSessions] = useState<SummonSession[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [gssrRatings, setGssrRatings] = useState<GssrRatingsMap>({});
  const [destinyOrderPicks, setDestinyOrderPicks] =
    useState<DestinyOrderPicksMap>({});
  const wishlistByKey = useMemo(
    () => new Map(wishlist.map((item) => [item.key, item.tier])),
    [wishlist],
  );
  const handleChangeGssrRatings = useCallback((next: GssrRatingsMap) => {
    setGssrRatings(next);
    saveGssrRatings(next, window.localStorage);
  }, []);
  const handleChangeDestinyOrderPicks = useCallback(
    (campaignKey: string, picks: Record<string, number>) => {
      setDestinyOrderPicks((current) => {
        const next = { ...current };
        if (Object.keys(picks).length === 0) {
          delete next[campaignKey];
        } else {
          next[campaignKey] = picks;
        }
        saveAllDestinyOrderPicks(next, window.localStorage);
        return next;
      });
    },
    [],
  );
  const handleSetWishlistTier = useCallback(
    (item: Omit<WishlistItem, "tier">, tier: WishlistTier | null) => {
      setWishlist((current) => {
        const next = setWishlistTier(current, item, tier);
        saveWishlist(window.localStorage, next);
        return next;
      });
    },
    [],
  );
  const handleRemoveWishlistItem = useCallback((key: string) => {
    setWishlist((current) => {
      const next = current.filter((item) => item.key !== key);
      saveWishlist(window.localStorage, next);
      return next;
    });
  }, []);
  const [summonStorageWarning, setSummonStorageWarning] = useState<
    string | null
  >(null);
  const [searchPanelOpen, setSearchPanelOpen] = useState(false);
  const [mobileOverviewOpen, setMobileOverviewOpen] = useState(false);
  const isMobileDetailsViewport = useMediaQuery(mobileAutoScrollMediaQuery);
  useEffect(() => {
    if (!isMobileDetailsViewport) {
      setMobileOverviewOpen(false);
    }
  }, [isMobileDetailsViewport]);
  const [searchState, setSearchState] = useState<TimelineSearchState>({
    query: "",
    expanded: [],
  });
  const searchScrollPosition = useRef(0);
  const [searchResultKey, setSearchResultKey] = useState<string | null>(null);
  const [searchBackTarget, setSearchBackTarget] = useState<{
    tab: "details" | "plans";
    key: string | null;
  } | null>(null);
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
  const lastSidebar = useRef<{
    tab: SidebarTab;
    key: string | null;
    scrollTop?: number;
  }>({
    tab: "details",
    key: null,
    scrollTop: 0,
  });
  const sidebarContext = useRef(lastSidebar.current);
  sidebarContext.current = { tab: activeSidebar, key: selectedKey };
  const captureSidebarContext = useCallback(() => {
    const scrollTop =
      document.querySelector<HTMLElement>(".timeline-details")?.scrollTop ?? 0;
    return { ...sidebarContext.current, scrollTop };
  }, []);
  const settingsReturnFocusRef = useRef<string | null>(null);
  const [localPlannerReady, setLocalPlannerReady] = useState(false);
  const [loadedWindows, setLoadedWindows] = useState(
    () =>
      new Map<number, TimelineWindow>([[initialWindow.index, initialWindow]]),
  );
  const loadedWindowsRef = useRef(loadedWindows);
  loadedWindowsRef.current = loadedWindows;
  const inFlightWindowFetchesRef = useRef(
    new Map<number, Promise<TimelineWindow>>(),
  );
  const unmountControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    unmountControllerRef.current = controller;
    return () => {
      controller.abort();
      unmountControllerRef.current = null;
    };
  }, []);
  const fetchWindowDeduplicated = useCallback(
    (index: number) => {
      const existing = inFlightWindowFetchesRef.current.get(index);
      if (existing) return existing;
      const request = fetchTimelineWindow(
        {
          scheduleStartDay,
          index,
        },
        { signal: unmountControllerRef.current?.signal },
      ).finally(() => {
        if (inFlightWindowFetchesRef.current.get(index) === request) {
          inFlightWindowFetchesRef.current.delete(index);
        }
      });
      inFlightWindowFetchesRef.current.set(index, request);
      return request;
    },
    [scheduleStartDay],
  );
  const [timelineLoadError, setTimelineLoadError] = useState(false);
  const [loadingWindowIndex, setLoadingWindowIndex] = useState<number | null>(
    null,
  );
  const [isChoosingSummonDate, setIsChoosingSummonDate] = useState(false);
  const [availabilityPreview, setAvailabilityPreview] =
    useState<CampaignAvailabilityPreview | null>(null);
  const [dayViewport, setDayViewport] = useState({
    chunkFirst: 0,
    count: 16,
    month: calendar.today.slice(0, 7),
  });
  const [isCompactLandscape, setIsCompactLandscape] = useState(false);
  const [trackHeights, setTrackHeights] = useState<{
    EVENT: number;
    SUMMONING_CAMPAIGN: number;
  }>({ EVENT: 0, SUMMONING_CAMPAIGN: 0 });
  useEffect(() => {
    const landscapeMedia = window.matchMedia(compactLandscapeMediaQuery);
    const update = () => {
      setIsCompactLandscape(landscapeMedia.matches);
    };
    update();
    landscapeMedia.addEventListener("change", update);
    return () => {
      landscapeMedia.removeEventListener("change", update);
    };
  }, []);
  const scheduleRef = useRef<HTMLElement>(null);
  const scrollFrameRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const ledgerRef = useRef<HTMLDivElement>(null);
  const pendingMonthJump = useRef<{
    day: string;
    controller: AbortController;
  } | null>(null);
  const initialFocus = useRef<string | null>(null);
  const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);
  const clearInitialFocus = useCallback(() => {
    if (initialFocus.current === null) return;
    initialFocus.current = null;
    setPendingFocusKey(null);
    const nextPath = stripFocusFromUrl(window.location.href);
    if (nextPath !== null) {
      try {
        window.history.replaceState(window.history.state, "", nextPath);
      } catch {
        // Ignore history API errors in restricted environments.
      }
    }
  }, []);
  const planButtonRef = useRef<HTMLButtonElement>(null);
  const plannerPayload = useMemo(
    () =>
      createPlannerStatePayload({
        profile: playerProfile,
        rewardPreferences,
        summonSessions,
        wishlist,
        gssrRatings,
        destinyOrderPicks,
      }),
    [
      destinyOrderPicks,
      gssrRatings,
      playerProfile,
      rewardPreferences,
      summonSessions,
      wishlist,
    ],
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
  useEffect(() => {
    if (
      !localPlannerReady ||
      plannerSync.status === "LOADING" ||
      plannerSync.status === "CONFLICT" ||
      !pickups.length ||
      !summonSessions.length
    ) {
      return;
    }
    const { sessions: relinked, relinkedIds } = relinkPlannedSessions(
      summonSessions,
      pickups,
      {
        fromDay: scheduleStartDay,
        throughDay: loadedTimeline.throughDay,
        timeZone: calendar.timeZone,
        legacyFamilyByBannerId: legacyBannerFamilyById,
      },
    );
    if (!relinkedIds.length) return;
    setSummonSessions(relinked);
    try {
      saveSummonSessions(window.localStorage, relinked);
      setSummonStorageWarning(null);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }, [
    calendar.timeZone,
    loadedTimeline.throughDay,
    localPlannerReady,
    pickups,
    plannerSync.status,
    scheduleStartDay,
    summonSessions,
  ]);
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
  const historyFailed = forecastHistory.failed || pickupHistory.failed;
  const canEditBalances = forecastReady || historyFailed;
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

  useEffect(() => () => entryNavigationRef.current?.abort(), []);

  useEffect(() => {
    if (nextWindowIndex === null || timelineLoadError) return;
    let active = true;
    const controller = new AbortController();
    setLoadingWindowIndex(nextWindowIndex);

    void awaitWithAbortSignal(
      fetchWindowDeduplicated(nextWindowIndex),
      controller.signal,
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
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(error)) {
          return;
        }
        setTimelineLoadError(true);
        setLoadingWindowIndex(null);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [fetchWindowDeduplicated, nextWindowIndex, timelineLoadError]);

  const lastMirroredJsonRef = useRef<string | null>(null);
  const wasMeaningfulRef = useRef(false);
  const userIdRef = useRef(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  const replaceLocalPlannerStateRef = useRef<
    ((payload: typeof plannerPayload) => void) | null
  >(null);

  const hydrateFromLocalStorage = useCallback(() => {
    setResourceDetails(loadResourceDetailsPreference(window.localStorage));
    setCategoryRailCompact(
      loadCategoryRailCompactPreference(window.localStorage),
    );
    setHiddenResources(loadHiddenResourcesPreference(window.localStorage));
    const rawProfile = window.localStorage.getItem(playerForecastStorageKey);
    const profile = loadPlayerForecastProfile(window.localStorage);
    inlineProfileRef.current = profile;
    setPlayerProfile(profile);
    setPullFragments(
      profile?.autoConvertFragments ??
        loadPullFragmentsPreference(window.localStorage),
    );
    setClassicStacking(
      profile?.classicStacking ??
        loadClassicStackingPreference(window.localStorage),
    );
    const loadedRewardPrefs = loadRewardPreferences(window.localStorage);
    setRewardPreferences(loadedRewardPrefs);
    const loadedSessions = loadSummonSessions(window.localStorage);
    setSummonSessions(loadedSessions.sessions);
    setSummonStorageWarning(loadedSessions.warnings[0] ?? null);
    const loadedWishlist = loadWishlist(window.localStorage);
    setWishlist(loadedWishlist);
    const loadedGssrRatings = loadGssrRatings(window.localStorage);
    setGssrRatings(loadedGssrRatings);
    const loadedDestinyPicks = loadAllDestinyOrderPicks(window.localStorage);
    setDestinyOrderPicks(loadedDestinyPicks);

    const payload = createPlannerStatePayload({
      profile,
      rewardPreferences: loadedRewardPrefs,
      summonSessions: loadedSessions.sessions,
      wishlist: loadedWishlist,
      gssrRatings: loadedGssrRatings,
      destinyOrderPicks: loadedDestinyPicks,
    });
    const profileDamaged = rawProfile !== null && profile === null;
    const sessionsDamaged = loadedSessions.warnings.length > 0;
    return {
      payload,
      hasData: hasMeaningfulPlannerData(payload),
      profileDamaged,
      sessionsDamaged,
      hadParseIssue: profileDamaged || sessionsDamaged,
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const localCalendar = readLocalCalendar();
    setCalendar((current) =>
      current.today === localCalendar.today &&
      current.timeZone === localCalendar.timeZone
        ? current
        : localCalendar,
    );
    let hydrated: {
      payload: typeof plannerPayload;
      hasData: boolean;
      profileDamaged: boolean;
      sessionsDamaged: boolean;
      hadParseIssue: boolean;
    } | null = null;
    try {
      hydrated = hydrateFromLocalStorage();
    } catch {
      setRewardStorageError(true);
    }

    const resolveMirrorOwner = () => {
      try {
        return (
          loadPlannerLocalOwner(window.localStorage) ??
          loadAnyPlannerSyncMarker(window.localStorage)?.userId ??
          userIdRef.current
        );
      } catch {
        return userIdRef.current;
      }
    };

    if (hydrated?.hasData && !hydrated.hadParseIssue) {
      lastMirroredJsonRef.current = canonicalPlannerStateJson(hydrated.payload);
      wasMeaningfulRef.current = true;
      setLocalPlannerReady(true);
      void writePlannerMirror(
        hydrated.payload,
        undefined,
        resolveMirrorOwner(),
      );
      return () => {
        cancelled = true;
      };
    }

    if (!isIndexedDbAvailable()) {
      if (hydrated?.hasData) {
        lastMirroredJsonRef.current = canonicalPlannerStateJson(
          hydrated.payload,
        );
        wasMeaningfulRef.current = true;
      }
      setLocalPlannerReady(true);
      return () => {
        cancelled = true;
      };
    }

    void readPlannerMirrorRecord()
      .then((mirroredSnapshot) => {
        if (cancelled) return;
        const mirrored = mirroredSnapshot?.payload ?? null;
        if (!mirrored || !hasMeaningfulPlannerData(mirrored)) {
          if (hydrated?.hasData) {
            lastMirroredJsonRef.current = canonicalPlannerStateJson(
              hydrated.payload,
            );
            wasMeaningfulRef.current = true;
          }
          return;
        }
        if (mirroredSnapshot?.ownerUserId) {
          try {
            if (!loadPlannerLocalOwner(window.localStorage)) {
              savePlannerLocalOwner(
                window.localStorage,
                mirroredSnapshot.ownerUserId,
              );
            }
          } catch {
            // Ignore storage access errors during recovery.
          }
        }
        const recovered = !hydrated?.hasData
          ? mirrored
          : createPlannerStatePayload({
              ...hydrated.payload,
              profile:
                hydrated.profileDamaged && mirrored.profile
                  ? mirrored.profile
                  : hydrated.payload.profile,
              summonSessions:
                hydrated.sessionsDamaged &&
                hydrated.payload.summonSessions.length === 0 &&
                mirrored.summonSessions.length > 0
                  ? mirrored.summonSessions
                  : hydrated.payload.summonSessions,
            });
        const recoveredJson = canonicalPlannerStateJson(recovered);
        lastMirroredJsonRef.current = recoveredJson;
        wasMeaningfulRef.current = hasMeaningfulPlannerData(recovered);
        if (
          !hydrated?.hasData ||
          recoveredJson !== canonicalPlannerStateJson(hydrated.payload)
        ) {
          replaceLocalPlannerStateRef.current?.(recovered);
        }
      })
      .finally(() => {
        if (!cancelled) setLocalPlannerReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [hydrateFromLocalStorage]);

  useEffect(() => {
    if (!localPlannerReady) return;
    const serialized = canonicalPlannerStateJson(plannerPayload);
    if (serialized === lastMirroredJsonRef.current) return;

    if (hasMeaningfulPlannerData(plannerPayload)) {
      lastMirroredJsonRef.current = serialized;
      wasMeaningfulRef.current = true;
      let ownerUserId: string | null = null;
      try {
        ownerUserId =
          loadPlannerLocalOwner(window.localStorage) ??
          loadAnyPlannerSyncMarker(window.localStorage)?.userId ??
          null;
        if (!ownerUserId && user?.id) {
          savePlannerLocalOwner(window.localStorage, user.id);
          ownerUserId = user.id;
        }
      } catch {
        ownerUserId = user?.id ?? null;
      }
      void writePlannerMirror(plannerPayload, undefined, ownerUserId);
    } else if (wasMeaningfulRef.current) {
      lastMirroredJsonRef.current = serialized;
      wasMeaningfulRef.current = false;
      void clearPlannerMirror();
    }
  }, [localPlannerReady, plannerPayload, user?.id]);

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.storageArea && event.storageArea !== window.localStorage) {
        return;
      }
      if (!isPlannerStorageKey(event.key)) return;
      try {
        const synced = hydrateFromLocalStorage();
        lastMirroredJsonRef.current = canonicalPlannerStateJson(synced.payload);
        wasMeaningfulRef.current = synced.hasData;
        setRewardStorageError(false);
      } catch {
        setRewardStorageError(true);
      }
    }
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [hydrateFromLocalStorage]);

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
      const eventHeight = Math.round(
        eventRow?.getBoundingClientRect().height ?? 0,
      );
      const summonHeight = Math.round(
        summonRow?.getBoundingClientRect().height ?? 0,
      );
      scrollFrame.style.setProperty(
        "--timeline-event-track-height",
        `${eventHeight}px`,
      );
      scrollFrame.style.setProperty(
        "--timeline-summon-track-height",
        `${summonHeight}px`,
      );
      scrollFrame.style.setProperty(
        "--timeline-income-track-height",
        `${incomeRow?.getBoundingClientRect().height ?? 0}px`,
      );
      setTrackHeights((previous) =>
        previous.EVENT === eventHeight &&
        previous.SUMMONING_CAMPAIGN === summonHeight
          ? previous
          : { EVENT: eventHeight, SUMMONING_CAMPAIGN: summonHeight },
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
        deltaMode: event.deltaMode,
        isZoomGesture: event.ctrlKey,
        scrollLeft: scroll.scrollLeft,
        scrollWidth: scroll.scrollWidth,
        clientWidth: scroll.clientWidth,
        scrollTop: scroll.scrollTop,
        scrollHeight: scroll.scrollHeight,
        clientHeight: scroll.clientHeight,
      });

      if (delta === 0) return;

      clearInitialFocus();
      event.preventDefault();
      scroll.scrollLeft += delta;
    };

    const handleUserPanStart = () => {
      clearInitialFocus();
    };

    scroll.addEventListener("wheel", handleWheel, { passive: false });
    scroll.addEventListener("pointerdown", handleUserPanStart, {
      passive: true,
    });
    scroll.addEventListener("touchstart", handleUserPanStart, {
      passive: true,
    });

    return () => {
      scroll.removeEventListener("wheel", handleWheel);
      scroll.removeEventListener("pointerdown", handleUserPanStart);
      scroll.removeEventListener("touchstart", handleUserPanStart);
    };
  }, [clearInitialFocus]);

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

  const plannedBannerKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const session of forecastSessions) {
      if (session.status !== "PLANNED" || session.muted) continue;
      if (session.banner.id) keys.add(`banner:${session.banner.id}`);
      if (session.banner.campaignKey) keys.add(session.banner.campaignKey);
    }
    return keys;
  }, [forecastSessions]);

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
      allowSameDayHandover: true,
      preserveChronologicalOrder: isCompactLandscape,
      ...(classicStacking
        ? {}
        : {
            getPriority: (entry: LedgerEntry) => {
              if (entry.category === "EVENT") {
                const badges = getScheduleBadges(entry);
                if (
                  badges.includes("Lotto") ||
                  badges.includes("Story") ||
                  badges.includes("Raid")
                ) {
                  return 0;
                }
                return eventArtworkUrl(entry.family) ? 1 : 2;
              }
              if (entry.category === "SUMMONING_CAMPAIGN") {
                const isPaid =
                  entry.kind === "BANNER" &&
                  (isPaidBannerFormat(entry.format) ||
                    isPaidScheduleTitle(entry.name));
                const isWishlisted =
                  wishlistByKey.has(entry.key) ||
                  (entry.kind === "BANNER" &&
                    (entry.pickups?.some((pickup) =>
                      wishlistByKey.has(pickup.key),
                    ) ??
                      false));
                const isPlanned =
                  plannedBannerKeys.has(entry.key) ||
                  (entry.kind === "BANNER" &&
                    (entry.pickups?.some((pickup) =>
                      plannedBannerKeys.has(pickup.key),
                    ) ??
                      false));
                if (isPaid || isWishlisted || isPlanned) return 0;
                return 1;
              }
              return 1;
            },
          }),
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
    plannedBannerKeys,
    playerProfile,
    rewardPreferences,
    forecastSessions,
    loadedTimeline.throughDay,
    forecastReady,
    wishlistByKey,
    classicStacking,
    isCompactLandscape,
  ]);

  const ribbonLayouts = useMemo(() => {
    if (classicStacking) return undefined;
    const eventItems =
      view.layouts.find(({ category }) => category === "EVENT")?.items ?? [];
    const summonItems =
      view.layouts.find(({ category }) => category === "SUMMONING_CAMPAIGN")
        ?.items ?? [];
    const flatMode = isCompactLandscape;
    const flatSlotHeight = isCompactLandscape
      ? ribbonLayout.mobileLandscapeFlatSlotHeight
      : undefined;
    const gap = isCompactLandscape ? ribbonLayout.compactLaneGap : undefined;
    return {
      EVENT: computeTrackRibbons({
        category: "EVENT",
        items: eventItems,
        dayCount: view.days.length,
        dayWidth: timelineLayout.dayWidth,
        horizontalInset: timelineLayout.railHorizontalInset,
        gap,
        trackHeight: trackHeights.EVENT > 0 ? trackHeights.EVENT : undefined,
        flatMode,
        flatSlotHeight,
      }),
      SUMMONING_CAMPAIGN: computeTrackRibbons({
        category: "SUMMONING_CAMPAIGN",
        items: summonItems,
        dayCount: view.days.length,
        dayWidth: timelineLayout.dayWidth,
        horizontalInset: timelineLayout.railHorizontalInset,
        gap,
        trackHeight:
          trackHeights.SUMMONING_CAMPAIGN > 0
            ? trackHeights.SUMMONING_CAMPAIGN
            : undefined,
        flatMode,
        flatSlotHeight,
      }),
    };
  }, [
    classicStacking,
    isCompactLandscape,
    trackHeights,
    view.days.length,
    view.layouts,
  ]);

  const viewportStart = Math.max(
    0,
    dayViewport.chunkFirst - timelineLayout.dayOverscan,
  );
  const viewportEnd =
    dayViewport.chunkFirst +
    dayViewport.count +
    (dayViewport.chunkFirst > 0 ? timelineLayout.viewportChunkDays : 0) +
    timelineLayout.dayOverscan;
  const visibleDays = useMemo(
    () => view.days.slice(viewportStart, viewportEnd),
    [view.days, viewportStart, viewportEnd],
  );
  const visibleMonth = dayViewport.month;
  const viewDaysRef = useRef(view.days);
  viewDaysRef.current = view.days;
  const timelineLoadingCompleteRef = useRef(timelineLoadingComplete);
  timelineLoadingCompleteRef.current = timelineLoadingComplete;
  const todayRef = useRef(calendar.today);
  todayRef.current = calendar.today;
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
    const chunkFirst =
      Math.floor(first / timelineLayout.viewportChunkDays) *
      timelineLayout.viewportChunkDays;
    const count = Math.ceil(scroll.clientWidth / timelineLayout.dayWidth) + 1;
    const atEnd =
      scroll.scrollWidth > scroll.clientWidth &&
      scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 1;
    const days = viewDaysRef.current;
    const month = (
      (timelineLoadingCompleteRef.current && atEnd
        ? days.at(-1)
        : days[first]) ?? todayRef.current
    ).slice(0, 7);
    setDayViewport((current) =>
      current.chunkFirst === chunkFirst &&
      current.count === count &&
      current.month === month
        ? current
        : { chunkFirst, count, month },
    );
  }, []);
  const didAutoScrollMobileRef = useRef(false);
  useLayoutEffect(() => {
    if (didAutoScrollMobileRef.current) return;
    const scroll = scrollRef.current;
    if (!scroll) return;
    didAutoScrollMobileRef.current = true;
    if (!window.matchMedia(mobileAutoScrollMediaQuery).matches) {
      return;
    }
    const localProfile = loadPlayerForecastProfile(window.localStorage);
    const localToday = readLocalCalendar().today;
    const shouldScrollPastStart = Boolean(
      localProfile && localProfile.snapshot.effectiveDate >= localToday,
    );
    if (!shouldScrollPastStart) {
      scroll.scrollLeft = 0;
      updateDayViewport();
      return;
    }
    scroll.scrollLeft =
      ledgerRef.current?.offsetLeft ?? timelineLayout.mobileStartColumnWidth;
    updateDayViewport();
  }, [updateDayViewport]);

  useLayoutEffect(() => {
    updateDayViewport();
  }, [categoryRailCompact, updateDayViewport]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    updateDayViewport();
    let frame: number | null = null;
    const onPassiveScroll = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        updateDayViewport();
      });
    };
    scroll.addEventListener("scroll", onPassiveScroll, { passive: true });
    const observer = new ResizeObserver(updateDayViewport);
    observer.observe(scroll);
    if (ledgerRef.current) observer.observe(ledgerRef.current);
    return () => {
      scroll.removeEventListener("scroll", onPassiveScroll);
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
    };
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
      resourceDetails
        ? forecastResourceTypes.filter(
            (resource) => !hiddenResources.includes(resource),
          )
        : [],
    [resourceDetails, hiddenResources],
  );
  const startPullBudget = useMemo(
    () =>
      forecastPullBudget(
        startingBalances.SAINT_QUARTZ,
        startingBalances.SUMMON_TICKET,
        pullFragments ? startingBalances.SAINT_QUARTZ_FRAGMENT : 0,
      ),
    [
      pullFragments,
      startingBalances.SAINT_QUARTZ,
      startingBalances.SAINT_QUARTZ_FRAGMENT,
      startingBalances.SUMMON_TICKET,
    ],
  );
  const { pullBudgets, pullSnapshots } = useMemo(() => {
    const budgets = new Map<string, PullBudget>();
    const snapshots = new Map<
      string,
      PullBudget & {
        sq: number;
        tickets: number;
        fragments: number;
        fragmentsCounted: boolean;
      }
    >();
    if (!forecastReady)
      return { pullBudgets: budgets, pullSnapshots: snapshots };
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
      const budget = forecastPullBudget(
        balance.SAINT_QUARTZ,
        balance.SUMMON_TICKET,
        pullFragments ? balance.SAINT_QUARTZ_FRAGMENT : 0,
      );
      budgets.set(day, budget);
      snapshots.set(day, {
        ...budget,
        sq: balance.SAINT_QUARTZ,
        tickets: balance.SUMMON_TICKET,
        fragments: balance.SAINT_QUARTZ_FRAGMENT,
        fragmentsCounted: pullFragments,
      });
    }
    return { pullBudgets: budgets, pullSnapshots: snapshots };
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
      const matchingSessions = findMatchingSummonSessions(summonSessions, {
        bannerId: pickup.id,
        campaignKey: pickup.campaignKey ?? pickup.key,
        servantId,
      });
      const existingSession = matchingSessions[0];
      const day =
        existingSession &&
        existingSession.day >= calendar.today &&
        existingSession.day <= scheduleEndDay
          ? existingSession.day
          : pickupPlanningDay(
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
        } catch (error) {
          if (!controller.signal.aborted && !isAbortError(error)) {
            setTimelineLoadError(true);
          }
          return false;
        }
      }
      lastSidebar.current = captureSidebarContext();
      setIsChoosingSummonDate(false);
      setSelectedKey(null);
      if (existingSession?.day === day) {
        setSelectedDayBannerId(existingSession.banner.id);
        setSelectedDaySessionId(existingSession.id);
        setSelectedDayServantId(null);
      } else {
        setSelectedDayBannerId(pickup.id);
        setSelectedDaySessionId(null);
        setSelectedDayServantId(servantId ?? null);
      }
      setSelectedDay(day);
      return true;
    },
    [
      calendar.timeZone,
      calendar.today,
      captureSidebarContext,
      loadedTimeline.throughDay,
      scheduleEndDay,
      summonSessions,
    ],
  );

  const nextPickupMatches = useMemo(() => {
    const matches = new Map<
      string,
      { day: string; name: string; pickup: CampaignPickup }
    >();
    if (!unavailableSessionIds.size || !pickups.length) return matches;
    for (const session of summonSessions) {
      if (
        !unavailableSessionIds.has(session.id) ||
        session.target.servantId === null
      ) {
        continue;
      }
      const next = findNextAvailablePickupForServant(
        pickups,
        session.target.servantId,
        calendar.today,
        scheduleEndDay,
        calendar.timeZone,
      );
      if (next) {
        matches.set(session.id, {
          day: next.day,
          name: next.pickup.name,
          pickup: next.pickup,
        });
      }
    }
    return matches;
  }, [
    calendar.timeZone,
    calendar.today,
    pickups,
    scheduleEndDay,
    summonSessions,
    unavailableSessionIds,
  ]);

  const openNextPickupForSession = useCallback(
    async (session: SummonSession) => {
      const match = nextPickupMatches.get(session.id);
      if (!match) return;
      await openPickupPlan(match.pickup, session.target.servantId ?? undefined);
    },
    [nextPickupMatches, openPickupPlan],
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
    (
      entry: Pick<
        TimelineSearchEntry,
        "startsAt" | "startsAtPrecision" | "format"
      >,
    ) => {
      if (!isStandardPlannableBanner(entry.format)) return undefined;
      const starts = calendarDayKey(
        entry.startsAt,
        entry.startsAtPrecision,
        calendar.timeZone,
      );
      const activeNow = starts <= calendar.today;
      const day = activeNow ? calendar.today : starts;
      const budget = pullBudgets.get(day);
      return budget ? pullForecastTemporalLabel(budget, activeNow) : undefined;
    },
    [calendar, pullBudgets],
  );

  const pullSnapshotForEntry = useCallback(
    (
      entry: Pick<
        TimelineSearchEntry,
        "startsAt" | "startsAtPrecision" | "format"
      >,
    ) => {
      const starts = calendarDayKey(
        entry.startsAt,
        entry.startsAtPrecision,
        calendar.timeZone,
      );
      const activeNow = starts <= calendar.today;
      const day = activeNow ? calendar.today : starts;
      const snapshot = pullSnapshots.get(day);
      return snapshot ? { ...snapshot, activeNow } : undefined;
    },
    [calendar, pullSnapshots],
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
    if (!canEditBalances && current.snapshot.effectiveDate < calendar.today)
      return;
    const previous =
      current.snapshot.effectiveDate === calendar.today
        ? current.snapshot.balances
        : startingBalances;
    if (
      current.snapshot.effectiveDate === calendar.today &&
      previous[resource] === amount
    )
      return;
    const advancedLogins = advanceLoginCountsForDate(current, calendar.today);
    saveProfile({
      ...current,
      ...advancedLogins,
      snapshot: {
        effectiveDate: calendar.today,
        balances: { ...previous, [resource]: amount },
      },
    });
  }

  const reanchorStartingBalancesToTodayRef = useRef<(() => void) | null>(null);
  reanchorStartingBalancesToTodayRef.current = () => {
    const current = inlineProfileRef.current;
    if (
      !current ||
      current.snapshot.effectiveDate >= calendar.today ||
      !canEditBalances
    ) {
      return;
    }
    const advancedLogins = advanceLoginCountsForDate(current, calendar.today);
    saveProfile({
      ...current,
      ...advancedLogins,
      snapshot: {
        effectiveDate: calendar.today,
        balances: { ...startingBalances },
      },
    });
  };
  const reanchorStartingBalancesToToday = useCallback(() => {
    reanchorStartingBalancesToTodayRef.current?.();
  }, []);

  function prepareAccountAction() {
    plannerSync.suspendSync();
    if (user?.id && hasMeaningfulPlannerData(plannerPayload)) {
      try {
        savePlannerLocalOwner(window.localStorage, user.id);
      } catch {
        // Ignore storage access errors while preparing account transition.
      }
    }
  }

  function cancelAccountAction() {
    plannerSync.resumeSync();
  }

  async function clearLocalAccountState() {
    plannerSync.suspendSync();
    const emptyPayload = createEmptyPlannerStatePayload();
    lastMirroredJsonRef.current = canonicalPlannerStateJson(emptyPayload);
    wasMeaningfulRef.current = false;
    replaceLocalPlannerState(emptyPayload);
    try {
      clearPlannerSyncMarker(window.localStorage);
      clearPlannerLocalOwner(window.localStorage);
    } catch {
      // Ignore storage access errors while signing out.
    }
    await clearPlannerMirror();
  }

  function resetPlannerState() {
    const emptyPayload = createEmptyPlannerStatePayload();
    lastMirroredJsonRef.current = canonicalPlannerStateJson(emptyPayload);
    wasMeaningfulRef.current = false;
    replaceLocalPlannerState(emptyPayload);
    void clearPlannerMirror();
    if (user?.id) {
      void plannerSync.syncReset(emptyPayload);
    }
  }

  const saveTimelinePreference = useCallback(
    (key: string, enabled: boolean) => {
      try {
        window.localStorage.setItem(key, String(enabled));
      } catch {
        setRewardStorageError(true);
      }
    },
    [],
  );

  function replaceLocalPlannerState(payload: typeof plannerPayload) {
    inlineProfileRef.current = payload.profile;
    setPlayerProfile(payload.profile);
    setPullFragments(payload.profile?.autoConvertFragments ?? true);
    const nextClassicStacking =
      payload.profile?.classicStacking ??
      defaultTimelineDisplaySettings.classicStacking;
    setClassicStacking(nextClassicStacking);
    setRewardPreferences(payload.rewardPreferences);
    setSummonSessions(payload.summonSessions);
    setWishlist(payload.wishlist);
    setGssrRatings(payload.gssrRatings);
    setDestinyOrderPicks(payload.destinyOrderPicks);
    setSummonStorageWarning(null);
    try {
      if (payload.profile) {
        savePlayerForecastProfile(window.localStorage, payload.profile);
      } else {
        clearPlayerForecastProfile(window.localStorage);
      }
      window.localStorage.setItem(
        timelineDisplayStorageKeys.pullFragments,
        String(
          payload.profile?.autoConvertFragments ??
            defaultTimelineDisplaySettings.includeFragmentsInPulls,
        ),
      );
      window.localStorage.setItem(
        timelineDisplayStorageKeys.classicStacking,
        String(nextClassicStacking),
      );
      saveRewardPreferences(window.localStorage, payload.rewardPreferences);
      saveSummonSessions(window.localStorage, payload.summonSessions);
      saveWishlist(window.localStorage, payload.wishlist);
      saveGssrRatings(payload.gssrRatings, window.localStorage);
      saveAllDestinyOrderPicks(payload.destinyOrderPicks, window.localStorage);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }
  replaceLocalPlannerStateRef.current = replaceLocalPlannerState;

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

  function openExcludedRewardsReview() {
    closePanel("settings");
    closePanel("account");
    closePanel("help");
    setSearchPanelOpen(false);
    setSelectedKey(null);
    setSelectedIncomeKey(null);
    setSelectedDay(null);
    setChangesPanelOpen(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const heading = document.getElementById(
          "timeline-excluded-rewards-heading",
        );
        heading?.scrollIntoView({ behavior: "smooth", block: "start" });
        heading?.focus({ preventScroll: true });
      });
    });
  }

  function saveRewardInclusions(
    updates: ReadonlyArray<{ rewardId: string; included: boolean | null }>,
  ) {
    const next = setRewardInclusions(rewardPreferences, updates);
    setRewardPreferences(next);
    try {
      saveRewardPreferences(window.localStorage, next);
      setRewardStorageError(false);
    } catch {
      setRewardStorageError(true);
    }
  }

  function persistSummonSessions(next: SummonSession[]): boolean {
    setSummonSessions(next);
    try {
      saveSummonSessions(window.localStorage, next);
      setSummonStorageWarning(null);
      setRewardStorageError(false);
      return true;
    } catch {
      setRewardStorageError(true);
      return false;
    }
  }

  function addSummonSession(session: SummonSession): boolean {
    return persistSummonSessions([...summonSessions, session]);
  }

  function replaceSummonSession(session: SummonSession): boolean {
    return persistSummonSessions(
      summonSessions.map((current) =>
        current.id === session.id ? session : current,
      ),
    );
  }

  function restoreSummonSession(session: SummonSession): boolean {
    if (summonSessions.some((current) => current.id === session.id)) {
      return true;
    }
    return persistSummonSessions([...summonSessions, session]);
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
    const firstDay = view.days[0];
    if (!firstDay || day < firstDay || day > loadedTimeline.throughDay)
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

  const scrollToDay = useCallback(
    (
      day: string,
      centre = false,
      options?: { includeStartingColumn?: boolean },
    ) => {
      const scroll = scrollRef.current;
      if (!scroll) return;
      const index = calendarDayDistance(calendar.today, day);
      const startOffset =
        ledgerRef.current?.offsetLeft ?? timelineLayout.startColumnWidth;
      const currentDayIndex = Math.max(
        0,
        Math.round((scroll.scrollLeft - startOffset) / timelineLayout.dayWidth),
      );
      const distanceDays = Math.abs(index - currentDayIndex);
      const centreOffset = centre
        ? (scroll.clientWidth - timelineLayout.dayWidth) / 2
        : 0;
      const isMobileViewport =
        window.matchMedia(mobileAutoScrollMediaQuery).matches ||
        window.matchMedia(compactLandscapeMediaQuery).matches;
      const left =
        index <= 0
          ? options?.includeStartingColumn || !isMobileViewport
            ? 0
            : startOffset
          : startOffset + index * timelineLayout.dayWidth - centreOffset;
      const instant =
        distanceDays > timelineLayout.instantScrollDistanceDays ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scroll.scrollTo({
        left: Math.max(0, left),
        top: index <= 0 ? 0 : scroll.scrollTop,
        behavior: instant ? "auto" : "smooth",
      });
      if (instant) updateDayViewport();
    },
    [calendar.today, updateDayViewport],
  );

  const jumpToDay = useCallback(
    (day: string) => scrollToDay(day, true),
    [scrollToDay],
  );

  function returnToToday(options?: { includeStartingColumn?: boolean }) {
    entryNavigationRef.current?.abort();
    const scroll = scrollRef.current;
    const startOffset =
      ledgerRef.current?.offsetLeft ?? timelineLayout.startColumnWidth;
    const currentDayIndex = scroll
      ? Math.max(
          0,
          Math.round(
            (scroll.scrollLeft - startOffset) / timelineLayout.dayWidth,
          ),
        )
      : 0;
    const instant =
      currentDayIndex > timelineLayout.instantScrollDistanceDays ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scheduleRef.current?.scrollIntoView({
      behavior: instant ? "auto" : "smooth",
      block: "start",
    });
    scrollToDay(calendar.today, false, options);
  }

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
    clearInitialFocus();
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
    } catch (error) {
      if (
        entryNavigationRef.current === controller &&
        !controller.signal.aborted &&
        !isAbortError(error)
      ) {
        setTimelineLoadError(true);
      }
    }
  }

  async function loadThroughDay(day: string, controller: AbortController) {
    const windows = timelineWindows(scheduleStartDay);
    const target = windows.find(
      (window) => window.fromDay <= day && window.throughDay >= day,
    );
    if (!target) throw new Error("The date is outside the timeline.");
    const needsTrailingWindow =
      calendarDayDistance(day, target.throughDay) <
      timelineLayout.monthJumpTrailingDays;
    const maxIndex = needsTrailingWindow ? target.index + 1 : target.index;
    const currentLoaded = loadedWindowsRef.current;
    const missing = windows.filter(
      (window) => window.index <= maxIndex && !currentLoaded.has(window.index),
    );
    if (missing.length > 0) {
      setLoadingWindowIndex(missing[0]!.index);
    }
    const fetched = await Promise.all(
      missing.map((window) =>
        awaitWithAbortSignal(
          fetchWindowDeduplicated(window.index),
          controller.signal,
        ),
      ),
    )
      .catch((error: unknown) => {
        controller.abort();
        throw error;
      })
      .finally(() => {
        if (entryNavigationRef.current === controller) {
          setLoadingWindowIndex(null);
        }
      });
    const combined = new Map(loadedWindowsRef.current);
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
    const mergedEntries = mergeContiguousTimelineWindows(combined).entries;
    const groupedEntries = groupTimelineCampaigns(
      mergedEntries,
      calendar.timeZone,
    );
    const exists =
      mergedEntries.some((item) => item.key === entry.key) ||
      groupedEntries.some((item) => item.key === entry.key);
    if (!exists) {
      throw new Error("This entry is no longer available.");
    }
    setLoadedWindows((current) => {
      const next = new Map(current);
      for (const window of fetched) next.set(window.index, window);
      return next;
    });
    setTimelineLoadError(false);
    setSettingsPanel(null);
    setSearchPanelOpen(false);
    setChangesPanelOpen(false);
    setSelectedDay(null);
    setSelectedIncomeKey(null);
    setSelectedKey(entry.key);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document
          .getElementById("timeline-details-heading")
          ?.focus({ preventScroll: true });
        const index = calendarDayDistance(calendar.today, day);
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

  const selectDayCell = useCallback(
    (day: string) => {
      lastSidebar.current = captureSidebarContext();
      setIsChoosingSummonDate(false);
      setSelectedKey(null);
      setSelectedIncomeKey(null);
      const daySessions = summonSessions
        .filter((session) => session.day === day)
        .sort(compareSummonSessions);
      const firstSession = daySessions[0] ?? null;
      setSelectedDayBannerId(firstSession?.banner.id ?? null);
      setSelectedDaySessionId(firstSession?.id ?? null);
      setSelectedDayServantId(null);
      setSelectedDay(day);
    },
    [captureSidebarContext, summonSessions],
  );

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

  useEffect(() => {
    const syncFocusFromLocation = () => {
      const target = readFocusTargetFromLocation(window.location);
      if (!target) return;
      initialFocus.current = target;
      setPendingFocusKey(target);
      setSelectedKey(null);
      setSelectedDay(null);
      setSelectedIncomeKey(null);
    };
    const initialTarget = readFocusTargetFromLocation(window.location);
    if (initialTarget) {
      initialFocus.current = initialTarget;
      setPendingFocusKey(initialTarget);
    }
    window.addEventListener("hashchange", syncFocusFromLocation);
    return () => {
      window.removeEventListener("hashchange", syncFocusFromLocation);
    };
  }, []);

  const focusTargetFound = useMemo(() => {
    if (!pendingFocusKey) return false;
    return Boolean(
      matchFocusEntry(entries, pendingFocusKey) ??
      matchFocusEntry(displayEntries, pendingFocusKey),
    );
  }, [displayEntries, entries, pendingFocusKey]);

  const locatingFocusBanner = Boolean(
    pendingFocusKey &&
    !focusTargetFound &&
    !timelineLoadError &&
    nextWindowIndex !== null,
  );

  useEffect(() => {
    if (
      !localPlannerReady ||
      !pendingFocusKey ||
      focusTargetFound ||
      pendingWindowIndexes.length === 0 ||
      timelineLoadError
    ) {
      return;
    }
    const signal = unmountControllerRef.current?.signal;
    for (const index of pendingWindowIndexes) {
      if (inFlightWindowFetchesRef.current.has(index)) continue;
      void fetchWindowDeduplicated(index)
        .then((windowData) => {
          if (signal?.aborted) return;
          startTransition(() => {
            setLoadedWindows((current) => {
              if (current.has(windowData.index)) return current;
              const next = new Map(current);
              next.set(windowData.index, windowData);
              return next;
            });
          });
        })
        .catch(() => {
          // Sequential background loader surfaces persistent load errors.
        });
    }
  }, [
    fetchWindowDeduplicated,
    focusTargetFound,
    localPlannerReady,
    pendingFocusKey,
    pendingWindowIndexes,
    timelineLoadError,
  ]);

  useEffect(() => {
    if (!localPlannerReady || !initialFocus.current) return;
    if (selectedKey || selectedDay || selectedIncomeKey) {
      clearInitialFocus();
      return;
    }
    const rawFocus = initialFocus.current;
    const entry =
      matchFocusEntry(entries, rawFocus) ??
      matchFocusEntry(displayEntries, rawFocus);
    if (!entry) {
      if (nextWindowIndex === null) {
        clearInitialFocus();
      }
      return;
    }
    clearInitialFocus();
    setSettingsPanel(null);
    setSearchPanelOpen(false);
    setChangesPanelOpen(false);
    selectScheduleEntry(entry);
    const start = calendarDayKey(
      entry.startsAt,
      entry.startsAtPrecision,
      calendar.timeZone,
    );
    scrollToDay(start < calendar.today ? calendar.today : start, true);
  }, [
    localPlannerReady,
    nextWindowIndex,
    entries,
    displayEntries,
    selectedKey,
    selectedDay,
    selectedIncomeKey,
    calendar,
    clearInitialFocus,
    selectScheduleEntry,
    scrollToDay,
    setSettingsPanel,
  ]);

  const returnToSearchFromEntry = useCallback(() => {
    setSelectedKey(null);
    setSearchPanelOpen(true);
  }, []);

  const visibleRibbonContentHeight = useCallback(
    (category: "EVENT" | "SUMMONING_CAMPAIGN") => {
      const track = ribbonLayouts?.[category];
      if (!track) return 0;
      if (!isCompactLandscape) return track.contentHeight;
      const minX =
        Math.max(0, viewportStart - timelineLayout.railOverscanDays) *
        timelineLayout.dayWidth;
      const maxX =
        (viewportEnd + timelineLayout.railOverscanDays) *
        timelineLayout.dayWidth;
      let maxBottom = 0;
      for (const ribbon of track.ribbonsByKey.values()) {
        if (ribbon.endX < minX || ribbon.startX > maxX) continue;
        const bot = ribbon.bboxTop + ribbon.bboxHeight;
        if (bot > maxBottom) maxBottom = bot;
      }
      return maxBottom > 0 ? Math.ceil(maxBottom + track.padding) : 0;
    },
    [isCompactLandscape, ribbonLayouts, viewportEnd, viewportStart],
  );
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
    "--timeline-event-content-height": `${Math.max(visibleRibbonContentHeight("EVENT"), timelineLayout.minimumScheduleCategoryHeight)}px`,
    "--timeline-summon-content-height": `${Math.max(visibleRibbonContentHeight("SUMMONING_CAMPAIGN"), timelineLayout.minimumScheduleCategoryHeight)}px`,
    "--timeline-income-resource-count": visibleResources.length,
    "--timeline-min-income-row-height": `${timelineLayout.incomeResourceMinRowHeight}px`,
    "--timeline-max-income-row-height": `${timelineLayout.incomeResourceMaxRowHeight}px`,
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
            if (
              entry.kind !== "BANNER" ||
              entry.campaignAggregate ||
              !isStandardPlannableBanner(entry.format)
            )
              return [];
            const { start, end } = pickupDayRange(entry, calendar.timeZone);
            return selectedDay >= start && selectedDay <= end
              ? [
                  {
                    id: entry.id,
                    name: entry.name,
                    familyId: entry.family?.id ?? null,
                    campaignKey: entry.campaignKey ?? null,
                    campaignGroupLabel:
                      entry.campaignName ?? entry.family?.name ?? null,
                    featuredServants: entry.featuredServants?.length
                      ? sortFeaturedServants(entry.featuredServants)
                      : undefined,
                    startDay: start,
                    endDay: end,
                  },
                ]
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
    [
      calendar.today,
      forecastReady,
      playerProfile,
      selectedDay,
      view.days,
      view.incomeCells,
    ],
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
  const eventRewardsByKey = useMemo(() => {
    const totals = new Map<string, EventRewardTotal>();
    for (const cell of view.incomeCells.values()) {
      for (const contribution of cell.contributions) {
        const eventId = contribution.rewardSource.event?.id;
        if (!eventId || !contribution.included) continue;
        if (
          contribution.itemType !== "SAINT_QUARTZ" &&
          contribution.itemType !== "SUMMON_TICKET"
        ) {
          continue;
        }
        const key = `event:${eventId}`;
        const existing = totals.get(key) ?? { quartz: 0, tickets: 0 };
        if (contribution.itemType === "SAINT_QUARTZ") {
          existing.quartz += contribution.amount;
        } else {
          existing.tickets += contribution.amount;
        }
        totals.set(key, existing);
      }
    }
    return totals;
  }, [view.incomeCells]);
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
    if (startPullBudget.total >= summonPityThreshold) {
      return {
        status: "reached" as const,
        count: Math.floor(startPullBudget.total / summonPityThreshold),
      };
    }
    for (const [day, budget] of pullBudgets) {
      if (day >= calendar.today && budget.total >= summonPityThreshold) {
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
  const hasDetailsSelection = Boolean(
    mobileOverviewOpen ||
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
            : mobileOverviewOpen
              ? "overview"
              : accountPanelOpen
                ? "account"
                : selectedIncomeCell
                  ? `income:${selectedIncomeCell.key}`
                  : selectedEntry
                    ? `entry:${selectedEntry.key}`
                    : "placeholder";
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
      setSearchBackTarget(null);
      document.getElementById("timeline-search-button")?.focus();
      return;
    }
    if (selectedDay) {
      closeSelectedDay();
      return;
    }
    setSelectedIncomeKey(null);
    setMobileOverviewOpen(false);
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
    const isTogglingActiveMobileTab =
      isMobileDetailsViewport &&
      ((tab === "details" &&
        hasDetailsSelection &&
        activeSidebar === "details") ||
        (tab === "search" && searchPanelOpen) ||
        (tab === "plans" && changesPanelOpen) ||
        (tab === "settings" && settingsPanelOpen));

    setHelpFromStart(false);
    setIsChoosingSummonDate(false);
    setSearchBackTarget(null);
    setSelectedDay(null);
    setSelectedIncomeKey(null);
    setSelectedKey(null);

    if (isTogglingActiveMobileTab) {
      setMobileOverviewOpen(false);
      setSearchPanelOpen(false);
      setChangesPanelOpen(false);
      setSettingsPanel(null);
      return;
    }

    if (tab === "details" && isMobileDetailsViewport) {
      setSearchPanelOpen(false);
      setChangesPanelOpen(false);
      setSettingsPanel(null);
      setMobileOverviewOpen(true);
      return;
    }

    setMobileOverviewOpen(false);
    setSearchPanelOpen(tab === "search");
    setChangesPanelOpen(tab === "plans");
    setSettingsPanel(tab === "settings" ? "settings" : null);
  }

  const openSearchForServant = useCallback(
    (query: string) => {
      setSearchBackTarget(
        changesPanelOpen
          ? { tab: "plans", key: null }
          : selectedKey
            ? { tab: "details", key: selectedKey }
            : null,
      );
      searchScrollPosition.current = 0;
      setSearchState({ query, expanded: [] });
      setSearchResultKey(null);
      setIsChoosingSummonDate(false);
      setSelectedDay(null);
      setSelectedIncomeKey(null);
      setSelectedKey(null);
      setChangesPanelOpen(false);
      setSettingsPanel(null);
      setSearchPanelOpen(true);
    },
    [changesPanelOpen, selectedKey, setSettingsPanel],
  );

  const returnFromSearch = useCallback(() => {
    if (!searchBackTarget) return;
    const target = searchBackTarget;
    setSearchBackTarget(null);
    setSearchPanelOpen(false);
    if (target.tab === "plans") {
      setChangesPanelOpen(true);
    } else if (target.key) {
      setSelectedKey(target.key);
    }
  }, [searchBackTarget]);

  function returnToPreviousSidebar() {
    const { tab, key, scrollTop } = lastSidebar.current;
    activateSidebar(tab);
    if (tab === "details") setSelectedKey(key);
    if (typeof scrollTop === "number" && scrollTop > 0) {
      requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>(".timeline-details");
        if (panel) panel.scrollTop = scrollTop;
      });
    }
  }

  function openStartingBalances() {
    if (hiddenResources.length === forecastResourceTypes.length) {
      settingsReturnFocusRef.current = "timeline-starting-balances-heading";
      setSettingsPanel("settings");
      return;
    }
    setMobileOverviewOpen(false);
    setSearchPanelOpen(false);
    setChangesPanelOpen(false);
    setSettingsPanel(null);
    setSelectedDay(null);
    setSelectedIncomeKey(null);
    setSelectedKey(null);
    setResourceDetails(true);
    saveTimelinePreference(timelineDisplayStorageKeys.resourceDetails, true);
    returnToToday({ includeStartingColumn: true });
    requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector<HTMLInputElement>(".timeline-start-resource input")
        ?.focus({ preventScroll: true }),
    );
  }

  const toggleCategoryRailCompact = useCallback(() => {
    const next = !categoryRailCompactRef.current;
    setCategoryRailCompact(next);
    saveTimelinePreference(
      timelineDisplayStorageKeys.categoryRailCompact,
      next,
    );
  }, [saveTimelinePreference]);

  const handleToggleResourceDetails = useCallback(
    (enabled: boolean) => {
      setResourceDetails(enabled);
      saveTimelinePreference(
        timelineDisplayStorageKeys.resourceDetails,
        enabled,
      );
    },
    [saveTimelinePreference],
  );

  function updateProfile(
    patch:
      | Partial<PlayerForecastProfile>
      | ((current: PlayerForecastProfile) => PlayerForecastProfile),
  ) {
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile(
      typeof patch === "function" ? patch(profile) : { ...profile, ...patch },
    );
  }

  function changeFragmentPreference(enabled: boolean) {
    setPullFragments(enabled);
    saveTimelinePreference(timelineDisplayStorageKeys.pullFragments, enabled);
    updateProfile({ autoConvertFragments: enabled });
  }

  function changeMainStory(mainWarId: number | null) {
    updateProfile((profile) => ({
      ...profile,
      storyProgress: {
        mainWarId,
        optionalWarIds: profile.storyProgress?.optionalWarIds ?? [],
      },
    }));
  }

  function changeOptionalStories(optionalWarIds: number[]) {
    updateProfile((profile) => ({
      ...profile,
      storyProgress: {
        mainWarId: profile.storyProgress?.mainWarId ?? null,
        optionalWarIds,
      },
    }));
  }

  function changeConsecutiveLoginDay(consecutiveLoginDay: number | null) {
    updateProfile({ consecutiveLoginDay });
  }

  function changeTotalLogins(cumulativeLoginCount: number) {
    updateProfile({ cumulativeLoginCount });
  }

  function changeMonthlyTickets(includeMonthlyManaPrismTickets: boolean) {
    updateProfile({ includeMonthlyManaPrismTickets });
  }

  function changeWeeklyMissions(includeWeeklyMasterMissions: boolean) {
    updateProfile({ includeWeeklyMasterMissions });
  }

  function changeReservePulls(reservePulls: number) {
    updateProfile({ reservePulls });
  }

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
        : current.includes(resource)
          ? current
          : [...current, resource],
    );
    saveTimelinePreference(
      timelineDisplayStorageKeys.resourceVisibility(resource),
      visible,
    );
  }

  const resourceRowOptions = forecastResourceTypes.map((resource) => (
    <label
      className="summon-checkbox-field"
      key={resource}
      data-resource={resource}
    >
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

  function changeClassicStacking(enabled: boolean) {
    setClassicStacking(enabled);
    saveTimelinePreference(timelineDisplayStorageKeys.classicStacking, enabled);
    const profile =
      inlineProfileRef.current ??
      createDefaultPlayerForecastProfile(calendar.today);
    saveProfile({ ...profile, classicStacking: enabled });
  }

  function focusOrOpenSearch() {
    if (searchPanelOpen) {
      const input = document.getElementById("timeline-search-input");
      focusAndSelectInput(input instanceof HTMLInputElement ? input : null);
      return;
    }
    setHelpFromStart(false);
    setIsChoosingSummonDate(false);
    setSearchBackTarget(null);
    setSelectedDay(null);
    setSelectedIncomeKey(null);
    setSelectedKey(null);
    setMobileOverviewOpen(false);
    setChangesPanelOpen(false);
    setSettingsPanel(null);
    setSearchPanelOpen(true);
  }

  const keyboardActions = useRef({
    openSearch: focusOrOpenSearch,
    today: returnToToday,
    close: closeActiveDetails,
    toggleCategoryRail: toggleCategoryRailCompact,
    hasDetailsSelection,
  });
  keyboardActions.current = {
    openSearch: focusOrOpenSearch,
    today: returnToToday,
    close: closeActiveDetails,
    toggleCategoryRail: toggleCategoryRailCompact,
    hasDetailsSelection,
  };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (isCommandKShortcut(event)) {
        if (isCommandKBlocked(event.target)) return;
        event.preventDefault();
        keyboardActions.current.openSearch();
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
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
      if (isSlashShortcutBlocked(event.target, ".timeline-details")) return;
      if (event.key === "/") {
        event.preventDefault();
        keyboardActions.current.openSearch();
      } else if (event.key === "[" && !event.shiftKey) {
        event.preventDefault();
        keyboardActions.current.toggleCategoryRail();
      } else if (event.key.toLowerCase() === "t") {
        event.preventDefault();
        clearInitialFocus();
        keyboardActions.current.today();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        clearInitialFocus();
        const direction = event.key === "ArrowLeft" ? -1 : 1;
        scrollRef.current?.scrollBy({
          left: direction * timelineLayout.dayWidth * (event.shiftKey ? 1 : 7),
        });
        event.preventDefault();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearInitialFocus]);

  const catchingUpBalances = Boolean(
    !forecastReady &&
    playerProfile &&
    playerProfile.snapshot.effectiveDate < calendar.today,
  );

  return (
    <section
      ref={scheduleRef}
      className="timeline-shell"
      aria-label="Two-year schedule"
      data-stacking-mode={classicStacking ? "classic" : "ribbon"}
      data-sync-status={plannerSync.status}
      data-catching-up={catchingUpBalances ? "true" : undefined}
      data-has-plan-pins={forecastSessions.some(
        ({ day, status }) => status === "PLANNED" && day >= calendar.today,
      )}
      style={timelineStyle}
    >
      <h2 className="sr-only">Two-year schedule</h2>
      <TimelineToolbar
        monthJumps={monthJumps}
        visibleMonth={visibleMonth}
        onToday={() => {
          clearInitialFocus();
          setIsChoosingSummonDate(false);
          setSearchPanelOpen(false);
          returnToToday();
        }}
        onJumpToMonth={(day) => void jumpToMonth(day)}
      />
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
        <p
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          Your browser could not save forecast settings. Changes apply until you
          reload this page.
        </p>
      ) : null}
      {user && plannerSync.status === "LOCAL_ONLY" ? (
        <div
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          <span>
            Cloud sync is unavailable. Changes are still saved in this browser.
          </span>
          <button type="button" onClick={() => void plannerSync.retrySync()}>
            Retry sync
          </button>
        </div>
      ) : null}
      {user &&
      plannerSync.status === "CONFLICT" &&
      !plannerSync.conflict?.open ? (
        <div
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          <span>Cloud sync is paused until you choose which copy to keep.</span>
          <button type="button" onClick={plannerSync.openConflict}>
            Choose a copy
          </button>
        </div>
      ) : null}
      {entries.length === 0 ? (
        <p
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          No events or banners are available for this period. Balances and
          summon planning are still available.
        </p>
      ) : null}
      {summonStorageWarning ? (
        <p
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          {summonStorageWarning} Other saved sessions remain available.
        </p>
      ) : null}
      {timelineLoadError ? (
        <div
          className="timeline-preference-notice"
          role="status"
          data-nosnippet=""
        >
          <span>
            The timeline is available through{" "}
            <time dateTime={loadedTimeline.throughDay}>
              {formatCalendarDay(loadedTimeline.throughDay)}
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
      {locatingFocusBanner ? (
        <div
          className="timeline-preference-notice timeline-focus-status"
          role="status"
          aria-live="polite"
          data-nosnippet=""
        >
          <span>Locating banner…</span>
        </div>
      ) : null}
      {loadingWindowIndex !== null ? (
        <p className="sr-only" role="status" data-nosnippet="">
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
              aria-current={
                activeSidebar === value &&
                (!isMobileDetailsViewport || hasDetailsSelection)
                  ? "page"
                  : undefined
              }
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
        <TimelineGrid
          scrollFrameRef={scrollFrameRef}
          scrollRef={scrollRef}
          ledgerRef={ledgerRef}
          gridStyle={gridStyle}
          loadingWindowIndex={loadingWindowIndex}
          timelineLoadingComplete={timelineLoadingComplete}
          mainStoryWarId={playerProfile?.storyProgress?.mainWarId ?? null}
          totalLogins={currentTotalLogins}
          reservePulls={currentReservePulls}
          autoConvertFragments={pullFragments}
          includeMonthlyTickets={currentMonthlyTickets}
          includeWeeklyMissions={currentWeeklyMissions}
          onMainStoryChange={changeMainStory}
          onTotalLoginsChange={changeTotalLogins}
          onReservePullsChange={changeReservePulls}
          onAutoConvertFragmentsChange={changeFragmentPreference}
          onMonthlyTicketsChange={changeMonthlyTickets}
          onWeeklyMissionsChange={changeWeeklyMissions}
          onOpenSettings={() => {
            setHelpFromStart(false);
            settingsReturnFocusRef.current =
              "timeline-forecast-profile-heading";
            setSettingsPanel("settings");
          }}
          onOpenHelp={() => {
            if (isMobileDetailsViewport) {
              setSearchPanelOpen(false);
              setChangesPanelOpen(false);
              setSettingsPanel(null);
              setSelectedDay(null);
              setSelectedIncomeKey(null);
              setSelectedKey(null);
              setMobileOverviewOpen(true);
              return;
            }
            setHelpFromStart(true);
            setSettingsPanel("help");
          }}
          availability={availability}
          allDays={view.days}
          visibleDays={visibleDays}
          viewportStart={viewportStart}
          classicStacking={classicStacking}
          ribbonLayouts={ribbonLayouts}
          dayLabels={dayLabels}
          changeMarkers={changeMarkers}
          selectedDayIndex={selectedDayIndex}
          selectedDay={selectedDay}
          isChoosingSummonDate={isChoosingSummonDate}
          onSelectDay={selectDayCell}
          layouts={view.layouts}
          selectedKey={selectedKey}
          timeZone={calendar.timeZone}
          onSelectEntry={selectScheduleEntry}
          onOpenRailPlan={openRailPlan}
          pullDisplay={pullDisplay}
          pullBudgets={pullBudgets}
          startPullBudget={startPullBudget}
          forecastSessionsByDay={forecastSessionsByDay}
          sessionBalances={daySessionBalances}
          eventRewardsByKey={eventRewardsByKey}
          planShortfalls={planShortfalls}
          reserveWarningDays={reserveWarningDays}
          onOpenPlan={(session) => {
            void navigateToSession(session).catch((error: unknown) => {
              if (!isAbortError(error)) setTimelineLoadError(true);
            });
          }}
          incomeCells={view.incomeCells}
          selectedIncomeKey={selectedIncomeKey}
          visibleResources={visibleResources}
          startingBalances={startingBalances}
          staleSnapshotDate={
            playerProfile &&
            playerProfile.snapshot.effectiveDate < calendar.today
              ? playerProfile.snapshot.effectiveDate
              : null
          }
          today={calendar.today}
          onReanchorBalances={
            canEditBalances ? reanchorStartingBalancesToToday : undefined
          }
          onSaveStartingBalance={
            canEditBalances ? saveStartingBalance : undefined
          }
          onSelectIncomeCell={selectIncomeCell}
          visibleMonth={visibleMonth}
          wishlistByKey={wishlistByKey}
          categoryRailCompact={categoryRailCompact}
          onToggleCategoryRailCompact={toggleCategoryRailCompact}
          onToggleResourceDetails={handleToggleResourceDetails}
        />

        <TimelineSidebar
          active={hasDetailsSelection}
          mobileOverviewOpen={mobileOverviewOpen}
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
          settingsPanelOpen={settingsPanelOpen}
          changesPanelOpen={changesPanelOpen}
          searchPanelOpen={searchPanelOpen}
          methodologyPanelOpen={methodologyPanelOpen}
          accountPanelOpen={accountPanelOpen}
          helpFromStart={helpFromStart}
          onReturnToSettings={returnToSettings}
          lastCheckedAt={lastCheckedAt}
          plannerPayload={plannerPayload}
          onRestorePlannerState={(payload) => {
            replaceLocalPlannerState(payload);
            if (user?.id) {
              void plannerSync.syncRestored(payload);
            }
          }}
          onResetPlannerState={resetPlannerState}
          signedIn={Boolean(user)}
          authError={authError}
          hasUnsyncedChanges={plannerSync.hasUnsyncedChanges}
          onPrepareAccountAction={prepareAccountAction}
          onCancelAccountAction={cancelAccountAction}
          onBeforeSignOut={clearLocalAccountState}
          settingsReturnFocusRef={settingsReturnFocusRef}
          pullDisplay={pullDisplay}
          onChangePullDisplay={changePullDisplay}
          classicStacking={classicStacking}
          onChangeClassicStacking={changeClassicStacking}
          resourceRowOptions={resourceRowOptions}
          showExtraResourceBalances={
            visibleResources.includes("HOLY_GRAIL") ||
            visibleResources.includes("CRYSTALLIZED_LORE")
          }
          startingBalances={startingBalances}
          forecastReady={forecastReady}
          onSaveStartingBalance={saveStartingBalance}
          pullFragments={pullFragments}
          onChangeFragmentPreference={changeFragmentPreference}
          playerProfile={playerProfile}
          today={calendar.today}
          onSaveProfileFromSettings={(profile) =>
            saveProfile({
              ...profile,
              snapshot: inlineProfileRef.current?.snapshot ?? profile.snapshot,
            })
          }
          onMainStoryChange={changeMainStory}
          onOptionalStoriesChange={changeOptionalStories}
          onTotalLoginsChange={changeTotalLogins}
          onConsecutiveLoginDayChange={changeConsecutiveLoginDay}
          onMonthlyTicketsChange={changeMonthlyTickets}
          onWeeklyMissionsChange={changeWeeklyMissions}
          onReservePullsChange={changeReservePulls}
          summonSessions={summonSessions}
          unavailableSessionIds={unavailableSessionIds}
          nextPickupBySessionId={nextPickupMatches}
          rewardPreferences={rewardPreferences}
          rewardChoices={rewardChoices}
          planServants={planServants}
          incomeCells={view.incomeCells}
          loadedThroughDay={loadedTimeline.throughDay}
          entries={entries}
          timeZone={calendar.timeZone}
          scheduleStartDay={scheduleStartDay}
          scheduleEndDay={scheduleEndDay}
          onOpenSession={navigateToSession}
          onOpenSessionBanner={async (session) => {
            const matched = entries.find(
              (candidate) =>
                candidate.kind === "BANNER" &&
                (candidate.id === session.banner.id ||
                  candidate.key === `banner:${session.banner.id}` ||
                  (session.banner.campaignKey &&
                    candidate.campaignKey === session.banner.campaignKey)),
            );
            if (matched) {
              await navigateToEntry(matched);
            } else if (
              session.day >= calendar.today &&
              session.day <= scheduleEndDay
            ) {
              await navigateToEntry({
                key: `banner:${session.banner.id}`,
                startsAt: new Date(`${session.day}T00:00:00Z`),
                startsAtPrecision: "DATE_ONLY",
              });
            }
          }}
          onDeleteSession={(sessionId) =>
            persistSummonSessions(
              deleteSummonSession(summonSessions, sessionId),
            )
          }
          onOpenNextPickup={openNextPickupForSession}
          onToggleMuted={(session, muted) =>
            persistSummonSessions(
              updateSummonSession(summonSessions, session.id, { muted }),
            )
          }
          onOpenEntry={navigateToEntry}
          onResetReward={(id) => saveRewardInclusion(id, null)}
          onSetRewardInclusions={saveRewardInclusions}
          onOpenExcludedRewards={openExcludedRewardsReview}
          wishlist={wishlist}
          onSetWishlistTier={handleSetWishlistTier}
          onRemoveWishlistItem={handleRemoveWishlistItem}
          gssrRatings={gssrRatings}
          onChangeGssrRatings={handleChangeGssrRatings}
          destinyOrderPicks={destinyOrderPicks}
          onChangeDestinyOrderPicks={handleChangeDestinyOrderPicks}
          onOpenWishlistItem={async (item) => {
            await navigateToEntry({
              key: item.key,
              startsAt: new Date(item.startsAtIso),
              startsAtPrecision: "EXACT",
            });
          }}
          pullEstimateForEntry={pullEstimateForEntry}
          pullSnapshotForEntry={pullSnapshotForEntry}
          searchState={searchState}
          onSearchStateChange={setSearchState}
          searchScrollPosition={searchScrollPosition}
          searchResultKey={searchResultKey}
          onSearchServant={openSearchForServant}
          onBackFromSearch={searchBackTarget ? returnFromSearch : undefined}
          onSelectSearchEntry={async (entry) => {
            await navigateToEntry(entry);
            setSearchResultKey(entry.key);
          }}
          onPlanSearchEntry={async (entry, servantId) => {
            const entryBannerId = entry.key.startsWith("banner:")
              ? entry.key.slice("banner:".length)
              : null;
            const matchingSessions = findMatchingSummonSessions(
              summonSessions,
              {
                bannerId: entryBannerId,
                campaignKey: entry.key,
                servantId,
              },
            );
            const existingSession = matchingSessions[0];
            const firstDay = calendarDayKey(
              entry.startsAt,
              entry.startsAtPrecision,
              calendar.timeZone,
            );
            const defaultDay =
              firstDay < calendar.today
                ? calendar.today
                : firstDay > scheduleEndDay
                  ? scheduleEndDay
                  : firstDay;
            const day =
              existingSession &&
              existingSession.day >= calendar.today &&
              existingSession.day <= scheduleEndDay
                ? existingSession.day
                : defaultDay;
            const controller = new AbortController();
            entryNavigationRef.current?.abort();
            entryNavigationRef.current = controller;
            const { fetched } = await loadThroughDay(day, controller);
            if (controller.signal.aborted) return;
            setLoadedWindows((current) => {
              const next = new Map(current);
              for (const window of fetched) next.set(window.index, window);
              return next;
            });
            setTimelineLoadError(false);
            lastSidebar.current = captureSidebarContext();
            setSearchPanelOpen(false);
            setChangesPanelOpen(false);
            setSelectedKey(null);
            setSelectedIncomeKey(null);
            if (existingSession?.day === day) {
              setSelectedDayBannerId(existingSession.banner.id);
              setSelectedDaySessionId(existingSession.id);
              setSelectedDayServantId(null);
            } else {
              setSelectedDayBannerId(entryBannerId);
              setSelectedDayServantId(servantId ?? null);
              setSelectedDaySessionId(null);
            }
            setSelectedDay(day);
            requestAnimationFrame(() => scrollToDay(day, true));
          }}
          onReturnToSearchFromEntry={returnToSearchFromEntry}
          onReturnToSearchFromEvent={() => {
            setSelectedKey(null);
            setSearchPanelOpen(true);
          }}
          selectedDay={selectedDay}
          forecastHistoryMessage={forecastHistoryMessage}
          forecastHistoryFailed={historyFailed}
          onCloseSelectedDay={closeSelectedDay}
          onUpdateBalancesFromDay={() => {
            setSelectedDay(null);
            openStartingBalances();
          }}
          selectedDayBannerId={selectedDayBannerId}
          selectedDayServantId={selectedDayServantId}
          selectedDaySessionId={selectedDaySessionId}
          selectedDayBanners={selectedDayBanners}
          selectedDayBalances={selectedDayBalances}
          selectedDaySessions={selectedDaySessions}
          daySessionBalances={daySessionBalances}
          onAddSummonSession={addSummonSession}
          onReplaceSummonSession={replaceSummonSession}
          onCopySummonSession={copySummonSession}
          onChangeSummonSessionDay={changeSummonSessionDay}
          onRemoveSummonSession={removeSummonSession}
          onRestoreSummonSession={restoreSummonSession}
          onOpenDay={(targetDay, sessionId) => {
            const matchedSession = sessionId
              ? summonSessions.find((s) => s.id === sessionId)
              : null;
            setSelectedDayBannerId(matchedSession?.banner.id ?? null);
            setSelectedDaySessionId(sessionId ?? null);
            setSelectedDayServantId(null);
            setSelectedDay(targetDay);
            requestAnimationFrame(() => scrollToDay(targetDay, true));
          }}
          findAffordableDay={findAffordableDay}
          viewStartDay={view.days[0]}
          viewEndDay={view.days.at(-1)}
          onReturnToPreviousSidebar={returnToPreviousSidebar}
          selectedIncomeCell={selectedIncomeCell}
          onSetRewardInclusion={saveRewardInclusion}
          onOpenProfileFromIncome={() => {
            setSelectedIncomeKey(null);
            openStartingBalances();
          }}
          onCloseIncomeCell={() => setSelectedIncomeKey(null)}
          selectedCampaignEntry={selectedCampaignEntry}
          selectedKey={selectedKey}
          onSelectSiblingKey={(key) => setSelectedKey(key)}
          onPreviewAvailability={setAvailabilityPreview}
          onPlanPickup={openPickupPlan}
          selectedEntry={selectedEntry}
          onOpenStartingBalances={openStartingBalances}
          onJumpToDay={jumpToDay}
          nextPity={nextPity}
          startPullBudget={startPullBudget}
        />
      </div>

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
