"use client";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import {
  normaliseServantClassName,
  sortBannerFeaturedTargets,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { DecimalRangeInput } from "./decimal-range-input";
import {
  CAMPAIGN_THUMBNAIL_STACK_MAX,
  formatServantRosterLabel,
  groupCampaignBanners,
  INLINE_TARGET_RADIO_MAX,
  MAX_CAMPAIGN_ROSTER_LABEL_SERVANTS,
  PlanCampaignListbox,
  PlanTargetListbox,
  PlanTargetRadioGroup,
  stripTrailingRosterSuffix,
  type PlanCampaignOption,
  type PlanTargetOption,
} from "./plan-selector";
import { normaliseSearchText } from "~/shared/timeline-search";
import { ServantThumbnail } from "./servant-thumbnail";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import {
  formatCalendarDay,
  formatPlannerDayCountdown,
  formatScheduleDayRange,
  formatSignedDelta,
} from "../_lib/schedule-date";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import {
  SummonPlanPanel,
  type SummonPlanSpending,
} from "~/app/timeline/_components/summon-plan-panel";
import {
  SummonProbabilityPanel,
  type SummonProbabilitySettings,
} from "~/app/timeline/_components/summon-probability-panel";
import type { ForecastBalances } from "~/app/timeline/_lib/player-forecast";
import type { summonSessionBalances } from "~/app/timeline/_lib/income-ledger";
import {
  isEffectiveSoloRateUp,
  resolveAutomaticSummonRate,
  standardSoloSsrRate,
  standardSummonRateEvidenceUrl,
} from "~/app/timeline/_lib/summon-rate";
import {
  allocatePresetPulls,
  calculateSummonCost,
  formatSessionSpendSummary,
  fragmentsPerQuartz,
  standardSsrOdds,
  summonPityThreshold,
} from "~/app/timeline/_lib/summon-cost";
import type { SummonSession } from "~/app/timeline/_lib/summon-session";
import { pickupIncludesDay } from "../_lib/banner-campaign";
import {
  servantThumbnailSizes,
  timelineSchedule,
} from "~/app/timeline/_lib/timeline-layout-config";
import { api } from "~/trpc/react";

export type TimelineDayBanner = {
  id: string;
  name: string;
  familyId?: string | null;
  campaignKey?: string | null;
  campaignGroupLabel?: string | null;
  featuredServants?: readonly FeaturedServant[];
  startDay?: string;
  endDay?: string;
};

const initialSpending: SummonPlanSpending = {
  multis: 1,
  quartzSingles: 0,
  tickets: 0,
  fragmentsConverted: 0,
  startingBonusCount: 0,
  autoConvertFragments: false,
};

function spendingForSession(session: SummonSession): SummonPlanSpending {
  return {
    ...session.spending,
    startingBonusCount: session.startingBonusCount,
    autoConvertFragments: false,
  };
}

function formatRateLabel(rate: number): string {
  const pct = rate * 100;
  return Number.isInteger(pct) ? `${pct}%` : `${Number(pct.toFixed(2))}%`;
}

function compactBannerTitle(
  bannerName: string,
  servantNames: string | readonly string[],
): string {
  const candidates = (
    typeof servantNames === "string" ? [servantNames] : servantNames
  ).filter(Boolean);
  for (const servantName of candidates) {
    const escaped = servantName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trimmed = bannerName
      .replace(new RegExp(`\\s*[:\\-–—]\\s*${escaped}\\s*$`, "i"), "")
      .trim();
    if (trimmed && trimmed !== bannerName) return trimmed;
  }
  return bannerName;
}

type StatusToast = {
  id: number;
  tone: "success" | "error";
  message: string;
  undo?: () => void;
  viewDay?: { day: string; label: string; sessionId?: string };
};

type PendingGuardAction = {
  label: string;
  run: () => void;
};

const summonTabs = ["PLAN", "PROBABILITY"] as const;
const manualTargetValue = "manual";
const planFormId = "summon-plan-form";
type SummonTab = (typeof summonTabs)[number];

export function TimelineDayDetails({
  day,
  banners,
  balances,
  sessions,
  initialBannerId,
  initialServantId,
  initialSessionId,
  sessionBalances,
  unavailableSessionIds,
  onSave,
  onUpdate,
  onDuplicate,
  onMove,
  onDelete,
  onRestoreSession,
  onOpenDay,
  findAffordableDay,
  today,
  scheduleStartDay,
  scheduleEndDay,
  timeZone,
  autoConvertFragments = true,
  onClose,
  onBack,
}: {
  day: string;
  banners: TimelineDayBanner[];
  balances: ForecastBalances;
  sessions: SummonSession[];
  initialBannerId?: string | null;
  initialServantId?: number | null;
  initialSessionId?: string | null;
  sessionBalances?: ReturnType<typeof summonSessionBalances>;
  onSave: (session: SummonSession) => boolean | void;
  onUpdate: (session: SummonSession) => boolean | void;
  unavailableSessionIds?: ReadonlySet<string>;
  onDuplicate: (sessionId: string) => string | void;
  onMove: (sessionId: string, day: string) => string | void;
  onDelete: (sessionId: string) => void;
  onRestoreSession?: (session: SummonSession) => boolean | void;
  onOpenDay?: (day: string, sessionId?: string) => void;
  findAffordableDay?: (
    spending: SummonPlanSpending,
    excludedSessionId?: string,
  ) => string | null;
  today?: string;
  scheduleStartDay?: string;
  scheduleEndDay?: string;
  timeZone: string;
  autoConvertFragments?: boolean;
  onClose: () => void;
  onBack?: () => void;
}) {
  const initialSession = sessions.find(
    (session) => session.id === initialSessionId && session.day === day,
  );
  const { formatServantName } = useCommunitySpellings();
  const [tab, setTab] = useState<SummonTab>("PLAN");
  const [summaryOutOfView, setSummaryOutOfView] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<SummonTab, HTMLButtonElement | null>>({
    PLAN: null,
    PROBABILITY: null,
  });
  const deleteTriggerRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const cancelDeleteRef = useRef<HTMLButtonElement | null>(null);
  const editButtonRefs = useRef(new Map<string, HTMLButtonElement | null>());

  useLayoutEffect(() => {
    const header = headerRef.current;
    const scroller = panelRef.current;
    if (!header || !scroller) return;
    const property = "--timeline-panel-header-height";
    const previous = scroller.style.getPropertyValue(property);
    const update = () =>
      scroller.style.setProperty(
        property,
        `${header.getBoundingClientRect().height}px`,
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => {
      observer.disconnect();
      if (previous) scroller.style.setProperty(property, previous);
      else scroller.style.removeProperty(property);
    };
  }, []);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel) panel.scrollTop = 0;
  }, [tab]);

  useEffect(() => {
    const summaryEl = summaryRef.current;
    const rootEl = panelRef.current;
    if (
      !summaryEl ||
      !rootEl ||
      typeof IntersectionObserver === "undefined" ||
      tab !== "PLAN"
    ) {
      setSummaryOutOfView(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setSummaryOutOfView(!entry.isIntersecting);
        }
      },
      { root: rootEl, threshold: 0.1 },
    );
    observer.observe(summaryEl);
    return () => observer.disconnect();
  }, [tab]);

  const [selectedBannerId, setSelectedBannerId] = useState(
    initialSession?.banner.id ?? initialBannerId ?? banners[0]?.id ?? "",
  );
  const [selectedServantId, setSelectedServantId] = useState(
    String(
      initialSession
        ? (initialSession.target.servantId ?? manualTargetValue)
        : (initialServantId ?? ""),
    ),
  );
  const [selectedLineupId, setSelectedLineupId] = useState("");
  const [customTargetName, setCustomTargetName] = useState(
    initialSession?.target.name ?? "",
  );
  const [startingNp, setStartingNp] = useState(
    initialSession?.target.startingNp ?? 0,
  );
  const [rateSelection, setRateSelection] = useState<
    "AUTOMATIC" | "ENTERED" | null
  >(
    initialSession && initialSession.target.rateKind !== "STANDARD_PRESET"
      ? "ENTERED"
      : null,
  );
  const [customRatePercent, setCustomRatePercent] = useState(
    initialSession ? initialSession.target.rate * 100 : 0.8,
  );
  const [rateChanged, setRateChanged] = useState(false);
  const [customGuaranteedEligible, setCustomGuaranteedEligible] = useState(
    initialSession?.target.guaranteedEligible ?? true,
  );
  const [currentGuaranteedCount, setCurrentGuaranteedCount] = useState(
    initialSession?.startingGuaranteedCount ?? 0,
  );
  const [spending, setSpending] = useState<SummonPlanSpending>(() =>
    initialSession ? spendingForSession(initialSession) : initialSpending,
  );
  const [statusToast, setStatusToast] = useState<StatusToast | null>(null);
  const [srAnnouncement, setSrAnnouncement] = useState<string>("");
  const [justSaved, setJustSaved] = useState(false);
  const [highlightApplied, setHighlightApplied] = useState(false);
  const [sessionActionError, setSessionActionError] = useState<string | null>(
    null,
  );
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [movingSessionId, setMovingSessionId] = useState<string | null>(null);
  const [moveTargetDay, setMoveTargetDay] = useState(day);
  const [pendingGuard, setPendingGuard] = useState<PendingGuardAction | null>(
    null,
  );
  const [editingSessionId, setEditingSessionId] = useState<string | null>(
    initialSessionId ?? null,
  );
  const toastCounterRef = useRef(0);

  const editingSession = editingSessionId
    ? (sessions.find(
        (session) => session.id === editingSessionId && session.day === day,
      ) ?? null)
    : null;

  const showToast = useCallback((toast: Omit<StatusToast, "id">) => {
    toastCounterRef.current += 1;
    setStatusToast({ ...toast, id: toastCounterRef.current });
  }, []);

  useEffect(() => {
    if (!statusToast || statusToast.tone === "error") return;
    const timeout = window.setTimeout(
      () =>
        setStatusToast((current) =>
          current?.id === statusToast.id ? null : current,
        ),
      statusToast.undo ? 5000 : 3200,
    );
    return () => window.clearTimeout(timeout);
  }, [statusToast]);

  useEffect(() => {
    if (!justSaved) return;
    const timeout = window.setTimeout(() => setJustSaved(false), 1800);
    return () => window.clearTimeout(timeout);
  }, [justSaved]);

  useEffect(() => {
    if (!highlightApplied) return;
    const timeout = window.setTimeout(() => setHighlightApplied(false), 400);
    return () => window.clearTimeout(timeout);
  }, [highlightApplied]);

  useEffect(() => {
    if (pendingDeleteId) {
      cancelDeleteRef.current?.focus();
    }
  }, [pendingDeleteId]);

  const details = api.timeline.details.useQuery(
    { kind: "BANNER", id: selectedBannerId || "unselected" },
    {
      enabled: Boolean(selectedBannerId),
      staleTime: timelineSchedule.detailsStaleTimeMs,
    },
  );
  const data =
    details.data?.kind === "BANNER" && details.data.id === selectedBannerId
      ? details.data
      : undefined;
  const waitingForBanner =
    Boolean(selectedBannerId) && !data && !details.isError;
  const bannerFeatured = useMemo(() => data?.featured ?? [], [data?.featured]);
  const lineups = useMemo(
    () => data?.summonLineups ?? [],
    [data?.summonLineups],
  );
  const activeLineups = useMemo(
    () =>
      lineups.filter((lineup) =>
        pickupIncludesDay(
          { ...lineup, startsAtPrecision: "EXACT", endsAtPrecision: "EXACT" },
          day,
          timeZone,
        ),
      ),
    [day, lineups, timeZone],
  );
  const savedLineupKey =
    editingSession?.banner.id === selectedBannerId
      ? editingSession.banner.lineupKey
      : undefined;
  const hasSavedLineup = Boolean(
    savedLineupKey && savedLineupKey !== `banner:${selectedBannerId}`,
  );
  const savedLineupMissing =
    hasSavedLineup &&
    !activeLineups.some(({ sourceKey }) => sourceKey === savedLineupKey);
  const selectedLineup =
    activeLineups.find((lineup) => lineup.id === selectedLineupId) ??
    (savedLineupMissing
      ? undefined
      : (activeLineups.find(({ sourceKey }) => sourceKey === savedLineupKey) ??
        activeLineups.find((lineup) =>
          lineup.featured.some(
            ({ servant }) => String(servant.id) === selectedServantId,
          ),
        ) ??
        activeLineups[0]));
  const rawFeatured = selectedLineup?.featured ?? bannerFeatured;
  const featured = useMemo(
    () => sortBannerFeaturedTargets(rawFeatured),
    [rawFeatured],
  );
  const matchedFeatured = featured.find(
    ({ servant }) => String(servant.id) === selectedServantId,
  );
  const selectedFeatured = selectedServantId ? matchedFeatured : featured[0];
  const selectedServant = selectedFeatured?.servant;
  const savedTargetIsOutsideLineup = Boolean(
    selectedServantId && !matchedFeatured && customTargetName.trim(),
  );
  const selectedBanner = banners.find(({ id }) => id === selectedBannerId);
  const savedBannerIsOutsideSchedule = Boolean(
    editingSession &&
    !selectedBanner &&
    editingSession.banner.id === selectedBannerId,
  );
  const targetName = selectedServant?.name ?? customTargetName.trim();
  const displayTargetName = targetName ? formatServantName(targetName) : "";
  const targetServantId =
    selectedServant?.id ??
    (selectedServantId && Number.isSafeInteger(Number(selectedServantId))
      ? Number(selectedServantId)
      : null);

  const thumbnailByServantId = useMemo(() => {
    const map = new Map<number, string | null>();
    for (const banner of banners) {
      for (const servant of banner.featuredServants ?? []) {
        if (!map.has(servant.id)) {
          map.set(servant.id, servant.thumbnailUrl ?? null);
        }
      }
    }
    for (const item of bannerFeatured) {
      map.set(item.servant.id, item.servant.thumbnailUrl ?? null);
    }
    return map;
  }, [bannerFeatured, banners]);

  const availabilityError =
    !selectedBanner && selectedBannerId
      ? "This pickup is no longer available on this date."
      : waitingForBanner
        ? null
        : !data && (hasSavedLineup || targetServantId !== null)
          ? "The pickup details must load before this plan can be saved."
          : (lineups.length || savedLineupMissing) && !selectedLineup
            ? "Choose a lineup that is available on this date."
            : targetServantId !== null && !selectedFeatured
              ? "Choose a target available in this pickup."
              : null;
  const originalCostIncluded =
    !editingSession ||
    (!unavailableSessionIds?.has(editingSession.id) &&
      (editingSession.status !== "PLANNED" || !editingSession.muted));
  const selectedIsSoloRateUp = selectedFeatured
    ? isEffectiveSoloRateUp(selectedFeatured, featured)
    : true;
  const sharedCount = selectedIsSoloRateUp
    ? 1
    : Math.max(
        2,
        featured.filter(
          (candidate) =>
            !isEffectiveSoloRateUp(candidate, featured) &&
            candidate.servant.rarity === selectedServant?.rarity,
        ).length,
      );
  const automaticRate = resolveAutomaticSummonRate({
    rarity: selectedServant?.rarity,
    soloRateUp: selectedIsSoloRateUp,
    sharedCount,
  });
  const effectiveRateSelection =
    rateSelection ?? (automaticRate ? "AUTOMATIC" : "ENTERED");
  const selectedAutomaticRate =
    effectiveRateSelection === "AUTOMATIC" ? automaticRate : null;
  const savedRate =
    editingSession &&
    !rateChanged &&
    editingSession.target.rateKind !== "STANDARD_PRESET"
      ? editingSession.target
      : null;
  const rate =
    savedRate?.rate ?? selectedAutomaticRate?.rate ?? customRatePercent / 100;
  const guaranteedEligible =
    savedRate?.guaranteedEligible ??
    selectedAutomaticRate?.guaranteedEligible ??
    customGuaranteedEligible;
  const probabilitySettings = useMemo<SummonProbabilitySettings>(
    () => ({
      startingNp,
      currentGuaranteedCount: guaranteedEligible ? currentGuaranteedCount : 0,
      rate,
      guaranteedEligible,
    }),
    [startingNp, guaranteedEligible, currentGuaranteedCount, rate],
  );
  const currentLineupKey =
    selectedLineup?.sourceKey ??
    (selectedBanner ? `banner:${selectedBanner.id}` : "");
  const planTarget = targetName
    ? {
        servantId: targetServantId,
        name: targetName,
        startingNp,
        rate,
        rateKind: savedRate
          ? savedRate.rateKind
          : selectedAutomaticRate
            ? ("STANDARD_PRESET" as const)
            : ("CUSTOM" as const),
        rateEvidenceUrl: savedRate
          ? savedRate.rateEvidenceUrl
          : selectedAutomaticRate
            ? standardSummonRateEvidenceUrl
            : null,
        guaranteedEligible,
        startingGuaranteedCount: guaranteedEligible
          ? currentGuaranteedCount
          : 0,
      }
    : null;
  const sortedSessions = useMemo(
    () =>
      [...sessions].sort(
        (left, right) =>
          left.createdAt.localeCompare(right.createdAt) ||
          left.id.localeCompare(right.id),
      ),
    [sessions],
  );
  const distinctBannerCount = useMemo(
    () => new Set(sortedSessions.map((session) => session.banner.id)).size,
    [sortedSessions],
  );
  const earliestAffordableDay = useMemo(
    () =>
      findAffordableDay?.(
        spending,
        originalCostIncluded ? editingSession?.id : undefined,
      ),
    [editingSession?.id, findAffordableDay, originalCostIncluded, spending],
  );

  const isDirty = useMemo(() => {
    if (!editingSession) {
      return (
        spending.multis !== initialSpending.multis ||
        spending.quartzSingles !== initialSpending.quartzSingles ||
        spending.tickets !== initialSpending.tickets ||
        spending.fragmentsConverted !== initialSpending.fragmentsConverted ||
        spending.startingBonusCount !== initialSpending.startingBonusCount ||
        rateChanged
      );
    }
    const bannerChanged = selectedBannerId !== editingSession.banner.id;
    const lineupChanged =
      !waitingForBanner &&
      Boolean(currentLineupKey) &&
      currentLineupKey !== editingSession.banner.lineupKey;
    const targetChanged =
      targetServantId !== editingSession.target.servantId ||
      (targetName && targetName !== editingSession.target.name);
    const rateDiffers =
      rateChanged &&
      (Math.abs(rate - editingSession.target.rate) > 1e-9 ||
        guaranteedEligible !== editingSession.target.guaranteedEligible);
    const spendingChanged =
      spending.multis !== editingSession.spending.multis ||
      spending.quartzSingles !== editingSession.spending.quartzSingles ||
      spending.tickets !== editingSession.spending.tickets ||
      spending.fragmentsConverted !==
        editingSession.spending.fragmentsConverted ||
      spending.startingBonusCount !== editingSession.startingBonusCount;
    return Boolean(
      bannerChanged ||
      lineupChanged ||
      targetChanged ||
      rateDiffers ||
      spendingChanged,
    );
  }, [
    currentLineupKey,
    editingSession,
    guaranteedEligible,
    rate,
    rateChanged,
    selectedBannerId,
    spending,
    targetName,
    targetServantId,
    waitingForBanner,
  ]);

  useEffect(() => {
    if (isDirty) {
      setStatusToast((current) =>
        current?.tone === "success" ? null : current,
      );
      setJustSaved(false);
    }
  }, [isDirty]);

  const activeBalances = editingSession
    ? (sessionBalances?.get(editingSession.id)?.after ?? balances)
    : balances;
  const previewBalances = useMemo(() => {
    if (!editingSession || !originalCostIncluded) return activeBalances;
    const originalCost = calculateSummonCost({
      ...editingSession.spending,
      startingBonusCount: editingSession.startingBonusCount,
    });
    return {
      ...activeBalances,
      SAINT_QUARTZ:
        activeBalances.SAINT_QUARTZ +
        originalCost.quartzSpent -
        originalCost.quartzFromFragments,
      SUMMON_TICKET: activeBalances.SUMMON_TICKET + originalCost.ticketsSpent,
      SAINT_QUARTZ_FRAGMENT:
        activeBalances.SAINT_QUARTZ_FRAGMENT + originalCost.fragmentsConverted,
    };
  }, [activeBalances, editingSession, originalCostIncluded]);

  const draftCost = useMemo(() => {
    try {
      return calculateSummonCost({
        ...spending,
        startingBonusCount: spending.startingBonusCount,
      });
    } catch {
      return null;
    }
  }, [spending]);

  const savedCost = useMemo(() => {
    if (!editingSession) return null;
    try {
      return calculateSummonCost({
        ...editingSession.spending,
        startingBonusCount: editingSession.startingBonusCount,
      });
    } catch {
      return null;
    }
  }, [editingSession]);

  const footerRemaining = draftCost
    ? {
        quartz:
          previewBalances.SAINT_QUARTZ +
          draftCost.quartzFromFragments -
          draftCost.quartzSpent,
        tickets: previewBalances.SUMMON_TICKET - draftCost.ticketsSpent,
        fragments:
          previewBalances.SAINT_QUARTZ_FRAGMENT - draftCost.fragmentsConverted,
      }
    : null;
  const footerOverBudget = Boolean(
    footerRemaining &&
    (footerRemaining.quartz < 0 ||
      footerRemaining.tickets < 0 ||
      footerRemaining.fragments < 0),
  );
  const footerOddsLabel = useMemo(() => {
    if (!draftCost) return null;
    const nextNp = Math.min(6, startingNp + 1);
    const activeRate = rate > 0 ? rate : standardSoloSsrRate;
    const reachesPity =
      guaranteedEligible &&
      draftCost.totalResults + currentGuaranteedCount >= summonPityThreshold;
    if (reachesPity) return "100% Pity";
    const odds = standardSsrOdds(
      draftCost.totalResults,
      activeRate,
      guaranteedEligible ? summonPityThreshold : Number.POSITIVE_INFINITY,
    );
    return `~${(odds * 100).toFixed(1)}% NP${nextNp}`;
  }, [currentGuaranteedCount, draftCost, guaranteedEligible, rate, startingNp]);

  const dirtyDeltaLabel = useMemo(() => {
    if (!editingSession || !isDirty || !draftCost || !savedCost) return null;
    const pullDelta = draftCost.totalResults - savedCost.totalResults;
    const netSqDraft = draftCost.quartzSpent - draftCost.quartzFromFragments;
    const netSqSaved = savedCost.quartzSpent - savedCost.quartzFromFragments;
    const sqDelta = -(netSqDraft - netSqSaved);
    const ticketDelta = -(draftCost.ticketsSpent - savedCost.ticketsSpent);
    const fragDelta =
      draftCost.fragmentsConverted - savedCost.fragmentsConverted;
    const parts: string[] = [];
    if (pullDelta !== 0) {
      parts.push(
        `${formatSignedDelta(pullDelta)} ${Math.abs(pullDelta) === 1 ? "pull" : "pulls"}`,
      );
    }
    if (sqDelta !== 0) {
      parts.push(`${formatSignedDelta(sqDelta)} SQ`);
    }
    if (ticketDelta !== 0) {
      parts.push(
        `${formatSignedDelta(ticketDelta)} ${Math.abs(ticketDelta) === 1 ? "ticket" : "tickets"}`,
      );
    }
    if (fragDelta !== 0 && fragDelta % fragmentsPerQuartz === 0) {
      const sqFromFrag = fragDelta / fragmentsPerQuartz;
      parts.push(`${formatSignedDelta(sqFromFrag)} SQ from fragments`);
    }
    return parts.length > 0 ? parts.join(" · ") : "Target updated";
  }, [draftCost, editingSession, isDirty, savedCost]);

  const resetDraftTo = useCallback(
    (session: SummonSession | null, options?: { keepBannerId?: string }) => {
      setPendingGuard(null);
      if (session) {
        setSelectedBannerId(session.banner.id);
        setSelectedLineupId("");
        setSelectedServantId(
          String(session.target.servantId ?? manualTargetValue),
        );
        setCustomTargetName(session.target.name);
        setStartingNp(session.target.startingNp);
        setRateSelection(
          session.target.rateKind === "STANDARD_PRESET" ? null : "ENTERED",
        );
        setCustomRatePercent(session.target.rate * 100);
        setRateChanged(false);
        setCustomGuaranteedEligible(session.target.guaranteedEligible);
        setCurrentGuaranteedCount(session.startingGuaranteedCount);
        setSpending(spendingForSession(session));
        setEditingSessionId(session.id);
      } else {
        const nextBannerId = options?.keepBannerId ?? banners[0]?.id ?? "";
        setEditingSessionId(null);
        setSelectedBannerId(nextBannerId);
        setSelectedLineupId("");
        setSelectedServantId("");
        setCustomTargetName("");
        setStartingNp(0);
        setRateSelection(null);
        setRateChanged(false);
        setCustomRatePercent(0.8);
        setCustomGuaranteedEligible(true);
        setCurrentGuaranteedCount(0);
        setSpending(initialSpending);
      }
      setTab("PLAN");
      setSessionActionError(null);
    },
    [banners],
  );

  function guardDirtyAction(label: string, action: () => void) {
    if (editingSession && isDirty) {
      setPendingGuard({ label, run: action });
      return;
    }
    action();
  }

  function editSession(session: SummonSession) {
    if (editingSessionId === session.id) return;
    guardDirtyAction(
      `switch to ${formatServantName(session.target.name)}`,
      () => {
        resetDraftTo(session);
        setStatusToast(null);
        if (panelRef.current) panelRef.current.scrollTop = 0;
      },
    );
  }

  function startNewPlan() {
    guardDirtyAction("start a new plan", () => {
      resetDraftTo(null, {
        keepBannerId: selectedBannerId || (banners[0]?.id ?? ""),
      });
      setStatusToast(null);
      if (panelRef.current) panelRef.current.scrollTop = 0;
    });
  }

  function handleMoveSession(session: SummonSession, nextDay: string) {
    if (!nextDay || nextDay === session.day) return;
    const moveError = onMove(session.id, nextDay) ?? null;
    setSessionActionError(moveError);
    if (moveError) {
      showToast({ tone: "error", message: moveError });
      return;
    }
    const previousDay = session.day;
    setMovingSessionId(null);
    if (editingSessionId === session.id && nextDay !== day) {
      const remainingOnDay = sortedSessions.filter((s) => s.id !== session.id);
      resetDraftTo(null, {
        keepBannerId: selectedBannerId || (banners[0]?.id ?? ""),
      });
      requestAnimationFrame(() => {
        const nextId = remainingOnDay[0]?.id;
        if (nextId && editButtonRefs.current.get(nextId)) {
          editButtonRefs.current.get(nextId)?.focus();
        } else {
          document.getElementById("timeline-day-heading")?.focus();
        }
      });
    }
    showToast({
      tone: "success",
      message: `Moved ${formatServantName(session.target.name)} to ${formatCalendarDay(nextDay)}.`,
      viewDay:
        onOpenDay && nextDay !== day
          ? {
              day: nextDay,
              label: `View ${formatCalendarDay(nextDay)}`,
              sessionId: session.id,
            }
          : undefined,
      undo: () => {
        const undoErr = onMove(session.id, previousDay) ?? null;
        if (undoErr) {
          showToast({ tone: "error", message: undoErr });
        } else {
          setStatusToast(null);
        }
      },
    });
  }

  function handleDeleteSession(session: SummonSession) {
    const remainingOnDay = sortedSessions.filter((s) => s.id !== session.id);
    if (editingSessionId === session.id) {
      resetDraftTo(null, {
        keepBannerId: selectedBannerId || (banners[0]?.id ?? ""),
      });
    }
    onDelete(session.id);
    setPendingDeleteId(null);
    showToast({
      tone: "success",
      message: `Deleted ${formatServantName(session.target.name)} plan.`,
      undo: onRestoreSession
        ? () => {
            const ok = onRestoreSession(session);
            if (ok === false) {
              showToast({
                tone: "error",
                message: "Could not save to browser storage.",
              });
            } else {
              setStatusToast(null);
            }
          }
        : undefined,
    });
    requestAnimationFrame(() => {
      const nextId = remainingOnDay[0]?.id;
      if (nextId && editButtonRefs.current.get(nextId)) {
        editButtonRefs.current.get(nextId)?.focus();
      } else {
        document.getElementById("timeline-day-heading")?.focus();
      }
    });
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentTab: SummonTab,
  ) {
    const currentIndex = summonTabs.indexOf(currentTab);
    let nextIndex: number | null = null;

    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % summonTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + summonTabs.length) % summonTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = summonTabs.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = summonTabs[nextIndex];
    if (!nextTab) return;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  const campaignOptions: PlanCampaignOption[] = useMemo(() => {
    const options: PlanCampaignOption[] = [];
    if (savedBannerIsOutsideSchedule && editingSession) {
      const savedTargetDisplay = editingSession.target.name.trim()
        ? formatServantName(editingSession.target.name.trim())
        : "";
      const savedCampaignTitle = compactBannerTitle(
        editingSession.banner.name,
        [savedTargetDisplay, editingSession.target.name],
      );
      const snapshotLabel = savedTargetDisplay || editingSession.banner.name;
      const snapshotSubtitle =
        savedTargetDisplay &&
        normaliseSearchText(savedCampaignTitle) !==
          normaliseSearchText(savedTargetDisplay)
          ? `${savedCampaignTitle} · saved snapshot`
          : "Saved snapshot · not active on this date";
      options.push({
        value: editingSession.banner.id,
        label: snapshotLabel,
        fullLabel: `${editingSession.banner.name} · saved snapshot`,
        sublabel: snapshotSubtitle,
        triggerSublabel: snapshotSubtitle,
        thumbnails:
          editingSession.target.servantId !== null
            ? [
                {
                  id: editingSession.target.servantId,
                  name: savedTargetDisplay || editingSession.banner.name,
                  thumbnailUrl:
                    thumbnailByServantId.get(editingSession.target.servantId) ??
                    null,
                },
              ]
            : undefined,
      });
    }
    for (const item of groupCampaignBanners(banners, formatServantName)) {
      const thumbnails = item.banner.featuredServants
        ?.slice(0, CAMPAIGN_THUMBNAIL_STACK_MAX)
        .map((servant) => ({
          id: servant.id,
          name: formatServantName(servant.name),
          thumbnailUrl: servant.thumbnailUrl,
        }));
      options.push({
        value: item.banner.id,
        label: item.shortLabel,
        fullLabel: item.banner.name,
        groupLabel: item.groupLabel,
        sublabel: item.optionSubtitle,
        triggerSublabel: item.subtitle,
        thumbnails,
        searchServants: item.banner.featuredServants,
      });
    }
    return options;
  }, [
    banners,
    editingSession,
    formatServantName,
    savedBannerIsOutsideSchedule,
    thumbnailByServantId,
  ]);

  const lineupOptions: PlanCampaignOption[] = useMemo(() => {
    const prepared = activeLineups.map((lineup) => {
      const sortedLineupFeatured = sortBannerFeaturedTargets(lineup.featured);
      const servants = sortedLineupFeatured.map(({ servant }) => servant);
      const rosterLabel =
        servants.length > 0 &&
        servants.length <= MAX_CAMPAIGN_ROSTER_LABEL_SERVANTS
          ? formatServantRosterLabel(servants, formatServantName)
          : "";
      return { lineup, servants, rosterLabel };
    });
    const nonEmptyRosters = prepared
      .map((item) => normaliseSearchText(item.rosterLabel))
      .filter(Boolean);
    const hasDistinctRosters =
      nonEmptyRosters.length === prepared.length &&
      new Set(nonEmptyRosters).size === prepared.length;

    return prepared.map(({ lineup, servants, rosterLabel }) => {
      const dateRange = formatScheduleDayRange(
        {
          startsAt: lineup.startsAt,
          startsAtPrecision: "EXACT",
          endsAt: lineup.endsAt,
          endsAtPrecision: "EXACT",
        },
        timeZone,
      );
      const useServantFirst = hasDistinctRosters && Boolean(rosterLabel);
      const primaryLabel = useServantFirst ? rosterLabel : lineup.name;
      const rotationNote =
        useServantFirst &&
        normaliseSearchText(lineup.name) !== normaliseSearchText(rosterLabel)
          ? lineup.name
          : null;
      const sublabel = [rotationNote, dateRange].filter(Boolean).join(" · ");
      return {
        value: lineup.id,
        label: primaryLabel,
        fullLabel: lineup.name,
        sublabel,
        triggerSublabel: sublabel,
        thumbnails: servants
          .slice(0, CAMPAIGN_THUMBNAIL_STACK_MAX)
          .map((servant) => ({
            id: servant.id,
            name: formatServantName(servant.name),
            thumbnailUrl: thumbnailByServantId.get(servant.id) ?? null,
          })),
        searchServants: servants,
      };
    });
  }, [activeLineups, formatServantName, thumbnailByServantId, timeZone]);

  const targetOptions: PlanTargetOption[] = useMemo(() => {
    const options: PlanTargetOption[] = [];
    if (savedTargetIsOutsideLineup) {
      options.push({
        value: selectedServantId,
        name: formatServantName(customTargetName.trim()),
        thumbnailUrl:
          targetServantId !== null
            ? (thumbnailByServantId.get(targetServantId) ?? null)
            : null,
        note: "Not in current lineup",
      });
    } else if (selectedServantId && !matchedFeatured) {
      options.push({
        value: selectedServantId,
        name: "Selected servant unavailable in this lineup",
        disabled: true,
      });
    }
    for (const candidate of featured) {
      const isSolo = isEffectiveSoloRateUp(candidate, featured);
      const candidateSharedCount = isSolo
        ? 1
        : Math.max(
            2,
            featured.filter(
              (other) =>
                !isEffectiveSoloRateUp(other, featured) &&
                other.servant.rarity === candidate.servant.rarity,
            ).length,
          );
      const candidateRate = resolveAutomaticSummonRate({
        rarity: candidate.servant.rarity,
        soloRateUp: isSolo,
        sharedCount: candidateSharedCount,
      });
      options.push({
        value: String(candidate.servant.id),
        name: formatServantName(candidate.servant.name),
        searchServant: candidate.servant,
        thumbnailUrl: thumbnailByServantId.get(candidate.servant.id) ?? null,
        rarity: candidate.servant.rarity,
        classLabel: normaliseServantClassName(candidate.servant.className),
        rateLabel: candidateRate
          ? formatRateLabel(candidateRate.rate)
          : "Custom rate",
        isShared: !isSolo,
      });
    }
    return options;
  }, [
    customTargetName,
    featured,
    formatServantName,
    matchedFeatured,
    savedTargetIsOutsideLineup,
    selectedServantId,
    targetServantId,
    thumbnailByServantId,
  ]);

  const subtitleBanner = useMemo(() => {
    if (!selectedBanner || !targetName) return null;
    const rosterServants = featured.length
      ? featured.map(({ servant }) => servant)
      : (selectedBanner.featuredServants ?? []);
    const stripped =
      rosterServants.length > 0
        ? stripTrailingRosterSuffix(
            selectedBanner.name,
            rosterServants,
            formatServantName,
          )
        : null;
    const label =
      stripped ??
      compactBannerTitle(selectedBanner.name, [displayTargetName, targetName]);
    return normaliseSearchText(label) !== normaliseSearchText(displayTargetName)
      ? label
      : null;
  }, [
    displayTargetName,
    featured,
    formatServantName,
    selectedBanner,
    targetName,
  ]);

  if (editingSessionId && !editingSession) {
    return (
      <TimelinePanel
        className="timeline-day-details"
        aria-labelledby="timeline-day-heading"
      >
        <TimelinePanelHeader
          title="Summon planning"
          headingId="timeline-day-heading"
          onClose={onClose}
          back={
            onBack
              ? { label: "Back to previous view", onClick: onBack }
              : undefined
          }
        />
        <div className="timeline-details-message" role="alert">
          <p>
            This plan is no longer available on this date. It may have been
            deleted or moved. Open Saved plans to select another plan.
          </p>
        </div>
      </TimelinePanel>
    );
  }

  const referenceToday = today ?? scheduleStartDay;
  const dayCountdown = referenceToday
    ? formatPlannerDayCountdown(
        day,
        referenceToday,
        data?.status === "PROJECTED",
      )
    : null;

  const formattedDay = formatCalendarDay(day);
  const headerTitle =
    displayTargetName || (selectedBanner?.name ?? formattedDay);
  const headerEyebrow =
    targetName || selectedBanner?.name
      ? editingSession
        ? "Editing plan"
        : "New plan"
      : "Summon planning";
  const showCampaignSelector =
    banners.length > 1 || savedBannerIsOutsideSchedule || banners.length === 0;
  const showLineupSelector = activeLineups.length > 1 || savedLineupMissing;
  const showServantSelector =
    featured.length > 1 ||
    savedTargetIsOutsideLineup ||
    (Boolean(selectedBannerId) && !waitingForBanner && featured.length === 0);
  const showRateFallbackFields =
    !waitingForBanner &&
    (effectiveRateSelection === "ENTERED" || !automaticRate);
  const showInlineSelectors =
    showCampaignSelector ||
    showLineupSelector ||
    showServantSelector ||
    waitingForBanner ||
    Boolean(details.isFetching) ||
    Boolean(details.isError) ||
    showRateFallbackFields;

  const loadingDetails = waitingForBanner;
  const canSaveDraft =
    !availabilityError &&
    !loadingDetails &&
    Boolean(selectedBanner && planTarget) &&
    (!editingSession || isDirty);
  const isCleanSaved = Boolean(editingSession && !isDirty);

  return (
    <TimelinePanel
      ref={panelRef}
      className="timeline-day-details"
      aria-labelledby="timeline-day-heading"
    >
      {/* Compact Solid Sticky Identity Header (Zero Overlap) */}
      <header
        ref={headerRef}
        className="timeline-panel-header summon-identity-header"
        data-has-back={onBack ? "true" : undefined}
      >
        {onBack ? (
          <button
            type="button"
            className="timeline-search-back summon-header-back"
            onClick={() => guardDirtyAction("go back", onBack)}
            aria-label="Back to previous view"
            title="Back to previous view"
          >
            <span aria-hidden="true">←</span>
          </button>
        ) : null}
        <div className="summon-identity-row">
          <ServantThumbnail
            url={
              targetServantId !== null
                ? (thumbnailByServantId.get(targetServantId) ?? null)
                : null
            }
            name={headerTitle}
            size={servantThumbnailSizes.header}
          />
          <div className="summon-identity-copy">
            <div className="summon-identity-eyebrow-row">
              <span className="timeline-type-label">
                {headerEyebrow} · {formattedDay}
              </span>
              {dayCountdown ? (
                <span
                  className="summon-readonly-tag"
                  data-state={dayCountdown.state}
                >
                  {dayCountdown.label}
                </span>
              ) : null}
            </div>
            <h2 id="timeline-day-heading" tabIndex={-1}>
              {headerTitle}
            </h2>
          </div>
        </div>
        <button
          type="button"
          className="timeline-close-button summon-header-close"
          onClick={() => guardDirtyAction("close", onClose)}
          aria-label="Close day details"
          title="Close day details"
        >
          <span aria-hidden="true">×</span>
        </button>
      </header>

      <div className="summon-tabs" role="tablist" aria-label="Summon tools">
        <button
          ref={(element) => {
            tabRefs.current.PLAN = element;
          }}
          id="summon-plan-tab"
          type="button"
          role="tab"
          aria-selected={tab === "PLAN"}
          aria-controls="summon-plan-panel"
          tabIndex={tab === "PLAN" ? 0 : -1}
          onClick={() => setTab("PLAN")}
          onKeyDown={(event) => handleTabKeyDown(event, "PLAN")}
        >
          Plan
        </button>
        <button
          ref={(element) => {
            tabRefs.current.PROBABILITY = element;
          }}
          id="summon-probability-tab"
          type="button"
          role="tab"
          aria-selected={tab === "PROBABILITY"}
          aria-controls="summon-probability-panel"
          tabIndex={tab === "PROBABILITY" ? 0 : -1}
          onClick={() => setTab("PROBABILITY")}
          onKeyDown={(event) => handleTabKeyDown(event, "PROBABILITY")}
        >
          Probability
        </button>
      </div>

      {sortedSessions.length >= 2 ? (
        <nav
          className="summon-session-switcher"
          aria-label="Plans on this date"
        >
          {sortedSessions.map((session) => {
            const isEditing = editingSessionId === session.id;
            const pulls = calculateSummonCost({
              ...session.spending,
              startingBonusCount: session.startingBonusCount,
            }).totalResults;
            return (
              <button
                key={session.id}
                type="button"
                className="summon-switcher-pill"
                aria-pressed={isEditing}
                data-active={isEditing ? "true" : undefined}
                onClick={() => editSession(session)}
              >
                <span className="summon-switcher-name">
                  {formatServantName(session.target.name)}
                </span>
                <span className="summon-switcher-pulls">
                  {pulls.toLocaleString("en-NZ")}{" "}
                  {pulls === 1 ? "pull" : "pulls"}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            className="summon-secondary-btn summon-switcher-add"
            aria-pressed={!editingSessionId}
            data-active={!editingSessionId ? "true" : undefined}
            onClick={startNewPlan}
          >
            + Add plan
          </button>
        </nav>
      ) : null}

      {!showCampaignSelector && subtitleBanner ? (
        <p className="summon-single-campaign-line">{subtitleBanner}</p>
      ) : null}

      {showInlineSelectors ? (
        <section
          className="summon-campaign-fields summon-inline-selectors"
          aria-labelledby="summon-campaign-heading"
        >
          <h3 id="summon-campaign-heading" className="sr-only">
            Campaign and target
          </h3>
          {showCampaignSelector ? (
            banners.length > 0 ? (
              <div className="summon-field">
                <span id="summon-campaign-label" className="summon-field-label">
                  Summoning campaign
                </span>
                <PlanCampaignListbox
                  labelId="summon-campaign-label"
                  options={campaignOptions}
                  selectedValue={selectedBannerId}
                  placeholder="Choose a campaign"
                  filterPlaceholder="Filter campaigns or Servants…"
                  emptyFilterMessage="No active campaigns match this filter."
                  onSelect={(nextBannerId) => {
                    setSelectedBannerId(nextBannerId);
                    setSelectedServantId("");
                    setCustomTargetName("");
                    setSelectedLineupId("");
                    setRateSelection(null);
                    setRateChanged(true);
                    setStatusToast(null);
                  }}
                />
                {savedBannerIsOutsideSchedule ? (
                  <small>This saved campaign is not active on this date.</small>
                ) : null}
              </div>
            ) : (
              <p className="timeline-details-note">
                No banner is active on this date.
              </p>
            )
          ) : null}

          {showLineupSelector ? (
            <div className="summon-field">
              <span id="summon-lineup-label" className="summon-field-label">
                Summon lineup
              </span>
              <PlanCampaignListbox
                labelId="summon-lineup-label"
                options={lineupOptions}
                selectedValue={selectedLineup?.id ?? ""}
                placeholder="Choose a lineup"
                filterPlaceholder="Filter lineups or Servants…"
                emptyFilterMessage="No active lineups match this filter."
                onSelect={(nextLineupId) => {
                  setSelectedLineupId(nextLineupId);
                  const nextLineup = activeLineups.find(
                    (lineup) => lineup.id === nextLineupId,
                  );
                  const stillFeatured =
                    Boolean(selectedServantId) &&
                    Boolean(
                      nextLineup?.featured.some(
                        ({ servant }) =>
                          String(servant.id) === selectedServantId,
                      ),
                    );
                  if (!stillFeatured) {
                    setSelectedServantId("");
                    setCustomTargetName("");
                  }
                  setRateSelection(null);
                  setRateChanged(true);
                  setStatusToast(null);
                }}
              />
            </div>
          ) : null}
          {waitingForBanner ? (
            <p
              className="timeline-details-note"
              data-state="loading"
              role="status"
            >
              Loading featured Servants…
            </p>
          ) : null}
          {selectedBannerId && details.isError ? (
            <div
              className="timeline-details-message"
              data-state="error"
              role="alert"
            >
              <p>
                {data
                  ? "Showing the last loaded lineup. The update failed."
                  : "Featured servants could not load. You can enter a target manually."}
              </p>
              <button type="button" onClick={() => details.refetch()}>
                Retry banner details
              </button>
            </div>
          ) : data && details.isFetching ? (
            <p
              className="timeline-details-note"
              data-state="refreshing"
              role="status"
            >
              Updating banner details…
            </p>
          ) : null}
          {data && featured.length === 0 ? (
            <p>No featured Servants listed.</p>
          ) : null}

          {showServantSelector ? (
            featured.length > 0 ? (
              <div className="summon-field">
                <span id="summon-target-label" className="summon-field-label">
                  Target Servant
                </span>
                {targetOptions.length <= INLINE_TARGET_RADIO_MAX ? (
                  <PlanTargetRadioGroup
                    labelId="summon-target-label"
                    options={targetOptions}
                    selectedValue={
                      selectedServantId || String(selectedServant?.id ?? "")
                    }
                    onSelect={(nextServantId) => {
                      setSelectedServantId(nextServantId);
                      setRateSelection(null);
                      setRateChanged(true);
                    }}
                  />
                ) : (
                  <PlanTargetListbox
                    labelId="summon-target-label"
                    options={targetOptions}
                    selectedValue={
                      selectedServantId || String(selectedServant?.id ?? "")
                    }
                    onSelect={(nextServantId) => {
                      setSelectedServantId(nextServantId);
                      setRateSelection(null);
                      setRateChanged(true);
                    }}
                  />
                )}
                {savedTargetIsOutsideLineup ? (
                  <small>
                    This saved target is not in the current lineup data.
                  </small>
                ) : null}
              </div>
            ) : selectedBannerId && !waitingForBanner ? (
              <label className="summon-field">
                Target Servant
                <input
                  type="text"
                  value={customTargetName}
                  onChange={(event) => {
                    setCustomTargetName(event.target.value);
                    setSelectedServantId(manualTargetValue);
                    setRateChanged(true);
                  }}
                  placeholder="e.g. Artoria Caster"
                />
              </label>
            ) : null
          ) : null}

          {showRateFallbackFields ? (
            <div className="summon-field-grid summon-shared-settings">
              <label className="summon-field">
                Target rate
                <select
                  value={effectiveRateSelection}
                  onChange={(event) => {
                    setRateSelection(
                      event.target.value as "AUTOMATIC" | "ENTERED",
                    );
                    setRateChanged(true);
                  }}
                >
                  {automaticRate ? (
                    <option value="AUTOMATIC">{automaticRate.label}</option>
                  ) : null}
                  <option value="ENTERED">Custom rate…</option>
                </select>
                {automaticRate || waitingForBanner ? null : (
                  <small>Rarity is unavailable. Enter the target rate.</small>
                )}
              </label>
              {effectiveRateSelection === "ENTERED" ? (
                <label className="summon-field">
                  Rate percentage
                  <DecimalRangeInput
                    value={customRatePercent}
                    min={0.0001}
                    max={100}
                    onChange={(next) => {
                      setCustomRatePercent(next);
                      setRateChanged(true);
                    }}
                  />
                </label>
              ) : null}
              {effectiveRateSelection === "ENTERED" ? (
                <label className="summon-checkbox-field">
                  <input
                    type="checkbox"
                    checked={customGuaranteedEligible}
                    onChange={(event) => {
                      setCustomGuaranteedEligible(event.target.checked);
                      setRateChanged(true);
                    }}
                  />
                  Apply the 330-summon guarantee
                </label>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "PLAN" ? (
        <div
          id="summon-plan-panel"
          role="tabpanel"
          aria-labelledby="summon-plan-tab"
        >
          <SummonPlanPanel
            key={editingSession?.id ?? "new"}
            formId={planFormId}
            externalFooter
            summaryRef={summaryRef}
            highlightApplied={highlightApplied}
            day={day}
            banner={
              selectedBanner
                ? {
                    ...selectedBanner,
                    lineupKey:
                      selectedLineup?.sourceKey ??
                      `banner:${selectedBanner.id}`,
                  }
                : null
            }
            target={planTarget}
            balances={activeBalances}
            spending={spending}
            onSpendingChange={setSpending}
            onSave={(session) => {
              const savedOk = editingSession
                ? onUpdate(session)
                : onSave(session);
              if (savedOk === false) {
                showToast({
                  tone: "error",
                  message: "Could not save to browser storage.",
                });
                return false;
              }
              setEditingSessionId(session.id);
              setRateChanged(false);
              setJustSaved(true);
              setStatusToast(null);
              const totalPulls = calculateSummonCost({
                ...session.spending,
                startingBonusCount: session.startingBonusCount,
              }).totalResults;
              setSrAnnouncement(
                `Plan saved, ${totalPulls.toLocaleString("en-NZ")} ${totalPulls === 1 ? "pull" : "pulls"}.`,
              );
              return true;
            }}
            earliestAffordableDay={earliestAffordableDay}
            editingSession={editingSession}
            onNewPlan={startNewPlan}
            onMoveToDay={
              editingSession
                ? (nextDay) => handleMoveSession(editingSession, nextDay)
                : undefined
            }
            availabilityError={availabilityError}
            loadingDetails={loadingDetails}
            autoConvertFragments={autoConvertFragments}
            originalCostIncluded={originalCostIncluded}
            onShowOdds={() => setTab("PROBABILITY")}
          />
        </div>
      ) : (
        <div
          id="summon-probability-panel"
          role="tabpanel"
          aria-labelledby="summon-probability-tab"
        >
          <SummonProbabilityPanel
            settings={probabilitySettings}
            plannedMultis={spending.multis}
            plannedSingles={spending.quartzSingles + spending.tickets}
            startingBonusCount={spending.startingBonusCount}
            onUsePlan={({ multis, singles }) => {
              setSpending((current) => {
                if (current.tickets <= 0) {
                  return {
                    ...current,
                    multis,
                    quartzSingles: singles,
                    tickets: 0,
                  };
                }
                const targetPulls = calculateSummonCost({
                  multis,
                  quartzSingles: singles,
                  tickets: 0,
                  fragmentsConverted: 0,
                  startingBonusCount: current.startingBonusCount,
                }).totalResults;
                const allocation = allocatePresetPulls({
                  targetPulls,
                  availableTickets: current.tickets,
                  startingBonusCount: current.startingBonusCount,
                });
                return {
                  ...current,
                  multis: allocation.multis,
                  quartzSingles: allocation.quartzSingles,
                  tickets: allocation.tickets,
                };
              });
              setHighlightApplied(true);
              setTab("PLAN");
            }}
          />
        </div>
      )}

      {sortedSessions.length === 0 ? (
        <p className="summon-empty-sessions-note">
          No summons planned for this date.
        </p>
      ) : null}
      {sortedSessions.length > 0 ? (
        <section
          className="summon-saved-sessions"
          aria-labelledby="saved-sessions-heading"
        >
          <div className="summon-saved-sessions-head">
            <h3 id="saved-sessions-heading">
              {sortedSessions.length >= 2
                ? (() => {
                    const dayTotalPulls = sortedSessions.reduce(
                      (sum, session) =>
                        sum +
                        calculateSummonCost({
                          ...session.spending,
                          startingBonusCount: session.startingBonusCount,
                        }).totalResults,
                      0,
                    );
                    return `Plans on this day (${sortedSessions.length} · ${dayTotalPulls.toLocaleString("en-NZ")} ${dayTotalPulls === 1 ? "pull" : "pulls"} total)`;
                  })()
                : `Plans on this day (${sortedSessions.length})`}
            </h3>
            <button
              type="button"
              className="summon-secondary-btn summon-add-inline-btn"
              onClick={startNewPlan}
            >
              + Add plan
            </button>
          </div>
          <ul>
            {sortedSessions.map((session, sessionIndex) => {
              const isEditing = editingSessionId === session.id;
              const isMoving = movingSessionId === session.id;
              const duplicateCountForTarget = sortedSessions.filter(
                (candidate) => candidate.target.name === session.target.name,
              ).length;
              const duplicateOrdinal =
                duplicateCountForTarget > 1
                  ? sortedSessions
                      .slice(0, sessionIndex + 1)
                      .filter(
                        (candidate) =>
                          candidate.target.name === session.target.name,
                      ).length
                  : null;
              const sessionBanner = banners.find(
                (candidate) => candidate.id === session.banner.id,
              );
              const sessionThumb =
                session.target.servantId !== null
                  ? (thumbnailByServantId.get(session.target.servantId) ?? null)
                  : null;
              const moveValid =
                Boolean(moveTargetDay) &&
                moveTargetDay !== session.day &&
                (!scheduleStartDay || moveTargetDay >= scheduleStartDay) &&
                (!scheduleEndDay || moveTargetDay <= scheduleEndDay);
              const spendSummary = formatSessionSpendSummary(
                session.spending,
                session.startingBonusCount,
              );
              return (
                <li
                  key={session.id}
                  data-editing={isEditing ? "true" : undefined}
                  aria-current={isEditing ? "true" : undefined}
                >
                  <div className="summon-session-card-head">
                    <div className="summon-session-identity">
                      <ServantThumbnail
                        url={sessionThumb}
                        name={formatServantName(session.target.name)}
                        size={servantThumbnailSizes.compact}
                      />
                      <strong className="summon-session-name">
                        {formatServantName(session.target.name)}
                        {duplicateOrdinal !== null
                          ? ` #${duplicateOrdinal}`
                          : ""}
                      </strong>
                    </div>
                    {isEditing ? (
                      <span className="summon-editing-badge">Editing</span>
                    ) : null}
                  </div>
                  <p className="summon-session-spend">
                    {spendSummary}
                    {distinctBannerCount > 1 ? ` · ${session.banner.name}` : ""}
                  </p>
                  <div className="summon-session-actions">
                    {!isEditing ? (
                      <button
                        ref={(el) => {
                          editButtonRefs.current.set(session.id, el);
                        }}
                        type="button"
                        className="summon-secondary-btn"
                        onClick={() => editSession(session)}
                      >
                        Edit
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="summon-secondary-btn"
                      onClick={() => {
                        const err = onDuplicate(session.id) ?? null;
                        setSessionActionError(err);
                        if (err) {
                          showToast({ tone: "error", message: err });
                        } else {
                          setSrAnnouncement(
                            `Duplicated ${formatServantName(session.target.name)} plan.`,
                          );
                        }
                      }}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      className="summon-secondary-btn"
                      aria-expanded={isMoving}
                      onClick={() => {
                        if (isMoving) {
                          setMovingSessionId(null);
                        } else {
                          setMovingSessionId(session.id);
                          setMoveTargetDay(session.day);
                        }
                      }}
                    >
                      Move
                    </button>
                    {pendingDeleteId === session.id ? (
                      <div className="summon-delete-confirm-group">
                        <button
                          type="button"
                          className="summon-danger-button"
                          data-confirm-danger="true"
                          onClick={() => handleDeleteSession(session)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.stopPropagation();
                              setPendingDeleteId(null);
                              deleteTriggerRefs.current
                                .get(session.id)
                                ?.focus();
                            }
                          }}
                        >
                          Confirm delete
                        </button>
                        <button
                          ref={cancelDeleteRef}
                          type="button"
                          className="summon-secondary-btn"
                          onClick={() => {
                            setPendingDeleteId(null);
                            deleteTriggerRefs.current.get(session.id)?.focus();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.stopPropagation();
                              setPendingDeleteId(null);
                              deleteTriggerRefs.current
                                .get(session.id)
                                ?.focus();
                            }
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        ref={(el) => {
                          deleteTriggerRefs.current.set(session.id, el);
                        }}
                        type="button"
                        className="summon-delete-trigger summon-danger-button"
                        onClick={() => setPendingDeleteId(session.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  {isMoving ? (
                    <form
                      className="summon-move-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (moveValid) {
                          handleMoveSession(session, moveTargetDay);
                        }
                      }}
                    >
                      <label className="summon-field">
                        <span>
                          Move to date{" "}
                          {moveTargetDay ? (
                            <small className="summon-move-preview">
                              · {formatCalendarDay(moveTargetDay)}
                            </small>
                          ) : null}
                        </span>
                        <input
                          type="date"
                          name="day"
                          value={moveTargetDay}
                          min={scheduleStartDay}
                          max={scheduleEndDay}
                          required
                          onChange={(event) =>
                            setMoveTargetDay(event.target.value)
                          }
                        />
                      </label>
                      <button type="submit" disabled={!moveValid}>
                        Confirm move
                      </button>
                      {sessionBanner?.startDay ||
                      sessionBanner?.endDay ||
                      (isEditing &&
                        earliestAffordableDay &&
                        earliestAffordableDay !== session.day) ? (
                        <div className="summon-move-chips">
                          {sessionBanner?.startDay &&
                          sessionBanner.startDay !== session.day ? (
                            <button
                              type="button"
                              className="summon-move-chip"
                              onClick={() =>
                                setMoveTargetDay(sessionBanner.startDay!)
                              }
                            >
                              Banner start (
                              {formatCalendarDay(sessionBanner.startDay)})
                            </button>
                          ) : null}
                          {sessionBanner?.endDay &&
                          sessionBanner.endDay !== session.day &&
                          sessionBanner.endDay !== sessionBanner.startDay ? (
                            <button
                              type="button"
                              className="summon-move-chip"
                              onClick={() =>
                                setMoveTargetDay(sessionBanner.endDay!)
                              }
                            >
                              Banner end (
                              {formatCalendarDay(sessionBanner.endDay)})
                            </button>
                          ) : null}
                          {isEditing &&
                          earliestAffordableDay &&
                          earliestAffordableDay !== session.day ? (
                            <button
                              type="button"
                              className="summon-move-chip"
                              onClick={() =>
                                setMoveTargetDay(earliestAffordableDay)
                              }
                            >
                              Earliest affordable (
                              {formatCalendarDay(earliestAffordableDay)})
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {sessionActionError ? (
            <p role="alert" className="timeline-form-error">
              {sessionActionError}
            </p>
          ) : null}
        </section>
      ) : null}

      <span className="sr-only" role="status" aria-live="polite">
        {srAnnouncement}
      </span>

      {tab === "PLAN" || pendingGuard || statusToast ? (
        <div className="summon-sticky-footer">
          {pendingGuard ? (
            <div className="summon-unsaved-guard" role="alert">
              <span>Discard unsaved changes to {pendingGuard.label}?</span>
              <div className="summon-unsaved-guard-actions">
                <button
                  type="button"
                  className="summon-danger-button"
                  onClick={() => {
                    const run = pendingGuard.run;
                    setPendingGuard(null);
                    run();
                  }}
                >
                  Discard
                </button>
                <button
                  type="button"
                  className="summon-secondary-btn"
                  onClick={() => setPendingGuard(null)}
                >
                  Keep editing
                </button>
              </div>
            </div>
          ) : null}

          {statusToast ? (
            <div
              className="summon-status-banner"
              data-tone={statusToast.tone}
              role={statusToast.tone === "error" ? "alert" : "status"}
              aria-live={statusToast.tone === "error" ? undefined : "polite"}
            >
              <span>{statusToast.message}</span>
              <div className="summon-status-banner-actions">
                {statusToast.viewDay && onOpenDay ? (
                  <button
                    type="button"
                    className="summon-status-action"
                    onClick={() => {
                      const target = statusToast.viewDay!;
                      setStatusToast(null);
                      onOpenDay(target.day, target.sessionId);
                    }}
                  >
                    {statusToast.viewDay.label}
                  </button>
                ) : null}
                {statusToast.undo ? (
                  <button
                    type="button"
                    className="summon-status-action"
                    onClick={() => {
                      const undo = statusToast.undo!;
                      setStatusToast(null);
                      undo();
                    }}
                  >
                    Undo
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {tab === "PLAN" ? (
            <>
              {editingSession && isDirty ? (
                <div className="summon-footer-dirty-bar">
                  <span className="summon-footer-unsaved-cue">
                    <span aria-hidden="true">●</span> Unsaved
                    {dirtyDeltaLabel ? ` · ${dirtyDeltaLabel}` : ""}
                  </span>
                  <button
                    type="button"
                    className="summon-footer-discard-btn"
                    onClick={() => resetDraftTo(editingSession)}
                  >
                    Discard
                  </button>
                </div>
              ) : summaryOutOfView && draftCost && footerRemaining ? (
                <div
                  className="summon-footer-readout"
                  data-over-budget={footerOverBudget ? "true" : undefined}
                >
                  <span className="summon-footer-pulls">
                    <strong
                      key={draftCost.totalResults}
                      className="summon-value-tick"
                    >
                      {draftCost.totalResults.toLocaleString("en-NZ")}{" "}
                      {draftCost.totalResults === 1 ? "pull" : "pulls"}
                    </strong>
                    {footerOddsLabel ? ` · ${footerOddsLabel}` : ""}
                  </span>
                  <span className="summon-footer-balances">
                    <span>
                      SQ {footerRemaining.quartz.toLocaleString("en-NZ")} ·
                      Tickets {footerRemaining.tickets.toLocaleString("en-NZ")}
                      {spending.fragmentsConverted > 0
                        ? ` · Fragments ${footerRemaining.fragments.toLocaleString("en-NZ")}`
                        : ""}
                    </span>
                  </span>
                </div>
              ) : null}

              <div className="timeline-form-actions summon-footer-actions">
                <button
                  type="submit"
                  form={planFormId}
                  className={
                    isCleanSaved || justSaved
                      ? "summon-save-confirmed-btn"
                      : "timeline-primary-button summon-save-primary-btn"
                  }
                  disabled={!canSaveDraft}
                >
                  {justSaved
                    ? "✓ Saved"
                    : editingSession
                      ? isDirty
                        ? "Save changes"
                        : "✓ Saved"
                      : "Save plan"}
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </TimelinePanel>
  );
}
