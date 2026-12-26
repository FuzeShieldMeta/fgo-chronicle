"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { handleSearchInputEscape } from "~/app/_lib/use-search-shortcut";
import {
  defaultPaidSqCost,
  formatPaidBannerCost,
  formatPoolOddsPercent,
  nextGssrRating,
  rankLuckyBagPools,
  type BannerFormat,
  type GssrServantRating,
} from "~/shared/banner-format";
import { normaliseFandomWikiUrl } from "~/shared/fandom-wiki.mjs";
import {
  normaliseServantClassName,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { servantPath } from "~/shared/servant-slug";
import {
  matchServantSearch,
  matchTextSearch,
  parseSearchQuery,
  searchMatchTier,
  servantSearchQuery,
  timelineSearchLimits,
  type ParsedSearchQuery,
} from "~/shared/timeline-search";
import {
  formatCalendarDay,
  formatScheduleDayRange,
  scheduleStatusNames as statusNames,
  shortTimeZoneLabel,
} from "../_lib/schedule-date";
import { calendarDayKey } from "../_lib/schedule-layout";
import {
  loadDestinyOrderPicks,
  loadGssrRatings,
  saveDestinyOrderPicks,
  saveGssrRatings,
  type GssrRatingsMap,
} from "../_lib/paid-planner-state";
import { formatCanvasExportError } from "../_lib/canvas-export-utils";
import {
  destinyOrderExportFilename,
  exportDestinyOrderPng,
} from "../_lib/destiny-order-export";
import type { WishlistTier } from "../_lib/wishlist";
import { servantThumbnailSizes } from "../_lib/timeline-layout-config";
import { ServantThumbnail } from "./servant-thumbnail";
import { ExternalReferenceLinks } from "./external-reference-links";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { TimelineTabs } from "./timeline-tabs";

function matchesServant(
  servant: FeaturedServant,
  parsedQuery: ParsedSearchQuery | null,
) {
  if (!parsedQuery) return false;
  return (
    matchServantSearch(
      { ...servant, className: normaliseServantClassName(servant.className) },
      parsedQuery,
    ) !== searchMatchTier.none
  );
}

const RATING_LABELS: Record<GssrServantRating, string> = {
  want: "Want",
  okay: "Okay",
  skip: "Skip",
};

export interface PaidBannerPool {
  id: string;
  sourceKey: string;
  label: string;
  groupTag: string | null;
  slotIndex: number | null;
  sortOrder: number;
  servants: readonly FeaturedServant[];
}

export interface PaidCampaignEntry {
  key: string;
  campaignKey?: string | null;
  name: string;
  startsAt: Date;
  endsAt: Date | null;
  startsAtPrecision: "EXACT" | "DATE_ONLY";
  endsAtPrecision: "EXACT" | "DATE_ONLY" | null;
  status: "OFFICIAL" | "CURATED" | "PROJECTED";
  format?: BannerFormat | null;
  paidSqCost?: number | null;
  paidMaxSummons?: number | null;
  siblingGroupKey?: string | null;
  sourceUrl?: string | null;
  globalSourceUrl?: string | null;
  wikiUrl?: string | null;
  paidPools?: readonly PaidBannerPool[];
}

export interface SiblingPaidCampaign {
  key: string;
  name: string;
}

function splitServantVariant(name: string): {
  base: string;
  variant: string | null;
} {
  const match = /^(.+?)\s*(\([^()]+\))$/.exec(name.trim());
  if (!match) return { base: name, variant: null };
  return { base: match[1]!.trim(), variant: match[2]! };
}

function renderBreakableName(text: string) {
  const parts = text.split(/(?<=[=-])/);
  if (parts.length <= 1) return text;
  return parts.map((part, idx) => (
    <Fragment key={idx}>
      {part}
      {idx < parts.length - 1 ? <wbr /> : null}
    </Fragment>
  ));
}

function PortraitServantName({ name }: { name: string }) {
  const { base, variant } = splitServantVariant(name);
  return (
    <span className="paid-portrait-name">
      <span className="paid-portrait-base">{renderBreakableName(base)}</span>
      {variant ? (
        <span className="paid-portrait-variant">{variant}</span>
      ) : null}
    </span>
  );
}

function PaidPoolPortraitTile({
  servant,
  matched,
  selected = false,
  onSearchServant,
}: {
  servant: FeaturedServant;
  matched: boolean;
  selected?: boolean;
  onSearchServant?: (query: string) => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const displayName = formatServantName(servant.name);
  const content = (
    <>
      <span className="paid-portrait-media">
        <ServantThumbnail
          url={servant.thumbnailUrl}
          name={displayName}
          size={servantThumbnailSizes.tile}
        />
        {selected ? (
          <span className="paid-selected-check" aria-hidden="true">
            ✓
          </span>
        ) : null}
      </span>
      <PortraitServantName name={displayName} />
    </>
  );

  if (onSearchServant) {
    return (
      <button
        type="button"
        className="paid-portrait-tile"
        data-matched={matched ? "true" : undefined}
        data-selected={selected ? "true" : undefined}
        title={displayName}
        aria-label={`Search upcoming banners for ${displayName}`}
        onClick={() => onSearchServant(servantSearchQuery(servant))}
      >
        {content}
      </button>
    );
  }

  return (
    <Link
      className="paid-portrait-tile"
      data-matched={matched ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      href={servantPath(servant.id, servant.name)}
      title={displayName}
      aria-label={`${displayName}: upcoming NA banners`}
    >
      {content}
    </Link>
  );
}

export const PaidCampaignDetails = memo(function PaidCampaignDetails({
  entry,
  timeZone,
  today,
  searchQuery,
  siblingCampaign,
  onSelectSibling,
  wishlistTier,
  onSetWishlistTier,
  gssrRatings: controlledRatings,
  onChangeGssrRatings,
  destinyOrderPicks: controlledDestinyPicks,
  onChangeDestinyOrderPicks,
  onSearchServant,
  onClose,
  onBack,
}: {
  entry: PaidCampaignEntry;
  timeZone: string;
  today: string;
  searchQuery?: string;
  siblingCampaign?: SiblingPaidCampaign | null;
  onSelectSibling?: (key: string) => void;
  wishlistTier?: WishlistTier | null;
  onSetWishlistTier?: (tier: WishlistTier | null) => void;
  gssrRatings?: GssrRatingsMap;
  onChangeGssrRatings?: (next: GssrRatingsMap) => void;
  destinyOrderPicks?: Record<string, number>;
  onChangeDestinyOrderPicks?: (
    campaignKey: string,
    picks: Record<string, number>,
  ) => void;
  onSearchServant?: (query: string) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const { formatServantName } = useCommunitySpellings();
  const format = entry.format ?? "LUCKY_BAG";
  const isDestinyOrder = format === "DESTINY_ORDER";
  const paidSqCost = entry.paidSqCost ?? defaultPaidSqCost(format) ?? 15;
  const maxSummons =
    entry.paidMaxSummons && entry.paidMaxSummons > 1 ? entry.paidMaxSummons : 1;
  const pools = useMemo(() => {
    const raw = entry.paidPools ?? [];
    return [...raw]
      .sort(
        (a, b) =>
          (a.slotIndex ?? a.sortOrder) - (b.slotIndex ?? b.sortOrder) ||
          a.label.localeCompare(b.label, "en") ||
          a.id.localeCompare(b.id),
      )
      .map((pool) => ({
        ...pool,
        servants: sortFeaturedServants(pool.servants),
      }));
  }, [entry.paidPools]);

  const canEvaluate = !isDestinyOrder && pools.length > 1;
  const [gssrTab, setGssrTab] = useState<"pools" | "evaluate">("pools");
  const [evalSortMode, setEvalSortMode] = useState<"default" | "want">(
    "default",
  );
  const [frozenPoolOrder, setFrozenPoolOrder] = useState<string[] | null>(null);
  const [orderStale, setOrderStale] = useState(false);
  const [confirmingResetRatings, setConfirmingResetRatings] = useState(false);
  const [confirmingClearDestiny, setConfirmingClearDestiny] = useState(false);

  const [destinyTab, setDestinyTab] = useState<"build" | "browse">("build");
  const [query, setQuery] = useState(searchQuery?.trim() ?? "");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [uncontrolledRatings, setUncontrolledRatings] =
    useState<GssrRatingsMap>({});
  const [uncontrolledDestinyPicks, setUncontrolledDestinyPicks] = useState<
    Record<string, number>
  >({});
  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [slotSearch, setSlotSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const slotButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const slotSearchInputRef = useRef<HTMLInputElement>(null);
  const filterSearchInputRef = useRef<HTMLInputElement>(null);
  const clearSlotSearch = useCallback(() => {
    setSlotSearch("");
    slotSearchInputRef.current?.focus();
  }, []);
  const clearFilterSearch = useCallback((resetGroup = false) => {
    setQuery("");
    if (resetGroup) setGroupFilter("ALL");
    filterSearchInputRef.current?.focus();
  }, []);

  const storageCampaignKey = entry.campaignKey ?? entry.key;
  const ratings = controlledRatings ?? uncontrolledRatings;
  const destinyPicks = controlledDestinyPicks ?? uncontrolledDestinyPicks;

  useEffect(() => {
    if (controlledRatings === undefined) {
      setUncontrolledRatings(loadGssrRatings());
    }
  }, [controlledRatings]);

  useEffect(() => {
    setConfirmingClearDestiny(false);
    setConfirmingResetRatings(false);
    setActiveSlotKey(null);
    setSlotSearch("");
    setQuery(searchQuery?.trim() ?? "");
    setGroupFilter("ALL");
    setGssrTab("pools");
    setDestinyTab("build");
    setFrozenPoolOrder(null);
    setOrderStale(false);
    setExportError(null);
  }, [searchQuery, storageCampaignKey]);

  useEffect(() => {
    if (isDestinyOrder && controlledDestinyPicks === undefined) {
      setUncontrolledDestinyPicks(loadDestinyOrderPicks(storageCampaignKey));
    }
  }, [controlledDestinyPicks, isDestinyOrder, storageCampaignKey]);

  useEffect(() => {
    if (!activeSlotKey) return;
    pickerRef.current?.focus?.({ preventScroll: true });
    pickerRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "nearest",
    });
  }, [activeSlotKey]);

  const dateRangeText = useMemo(
    () => formatScheduleDayRange(entry, timeZone),
    [entry, timeZone],
  );

  const campaignServantIds = useMemo(() => {
    const ids = new Set<string>();
    for (const pool of pools) {
      for (const s of pool.servants) ids.add(String(s.id));
    }
    return ids;
  }, [pools]);
  const totalSsrCount = campaignServantIds.size;
  const ratedInCampaignCount = useMemo(() => {
    let count = 0;
    for (const id of campaignServantIds) {
      if (ratings[id]) count += 1;
    }
    return count;
  }, [campaignServantIds, ratings]);

  const groupTags = useMemo(() => {
    const tags = new Set<string>();
    for (const pool of pools) {
      if (pool.groupTag) tags.add(pool.groupTag);
    }
    return [...tags];
  }, [pools]);

  const parsedQuery = useMemo(
    () =>
      parseSearchQuery(query, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [query],
  );

  const filteredPools = useMemo(() => {
    return pools.filter((pool) => {
      if (groupFilter !== "ALL" && pool.groupTag !== groupFilter) return false;
      if (!parsedQuery) return true;
      return (
        matchTextSearch(pool.label, parsedQuery) !== searchMatchTier.none ||
        pool.servants.some((s) => matchesServant(s, parsedQuery))
      );
    });
  }, [groupFilter, parsedQuery, pools]);

  // Live evaluation metrics for every pool, kept in frozen order while clicking
  const rankedFilteredPools = useMemo(() => {
    if (!canEvaluate) return [];
    return rankLuckyBagPools(
      filteredPools.map((pool) => ({
        ...pool,
        ssrServantIds: pool.servants.map((s) => s.id),
      })),
      ratings,
    );
  }, [canEvaluate, filteredPools, ratings]);

  const evaluatedById = useMemo(
    () => new Map(rankedFilteredPools.map((item) => [item.id, item])),
    [rankedFilteredPools],
  );

  const displayedEvalPools = useMemo(() => {
    if (!canEvaluate) return [];
    const items = filteredPools
      .map((pool) => evaluatedById.get(pool.id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    if (evalSortMode === "default") {
      return items;
    }
    if (frozenPoolOrder && frozenPoolOrder.length > 0) {
      const orderIndex = new Map(frozenPoolOrder.map((id, i) => [id, i]));
      return [...items].sort(
        (a, b) =>
          (orderIndex.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (orderIndex.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
    }
    return rankedFilteredPools;
  }, [
    canEvaluate,
    evalSortMode,
    evaluatedById,
    filteredPools,
    frozenPoolOrder,
    rankedFilteredPools,
  ]);

  function applySortByWant() {
    const ranked = rankLuckyBagPools(
      pools.map((pool) => ({
        ...pool,
        ssrServantIds: pool.servants.map((s) => s.id),
      })),
      ratings,
    );
    setEvalSortMode("want");
    setFrozenPoolOrder(ranked.map((pool) => pool.id));
    setOrderStale(false);
  }

  function applyDefaultOrder() {
    setEvalSortMode("default");
    setFrozenPoolOrder(null);
    setOrderStale(false);
  }

  function updateRatings(next: GssrRatingsMap) {
    if (evalSortMode === "want") {
      setOrderStale(true);
    }
    if (onChangeGssrRatings) {
      onChangeGssrRatings(next);
    } else {
      setUncontrolledRatings(next);
      saveGssrRatings(next);
    }
  }

  function cycleServantRating(servantId: number) {
    const key = String(servantId);
    const next = { ...ratings };
    const updated = nextGssrRating(ratings[key]);
    if (updated) next[key] = updated;
    else delete next[key];
    updateRatings(next);
  }

  function confirmResetRatings() {
    const next: GssrRatingsMap = {};
    for (const [servantId, rating] of Object.entries(ratings)) {
      if (!campaignServantIds.has(servantId)) {
        next[servantId] = rating;
      }
    }
    updateRatings(next);
    applyDefaultOrder();
    setConfirmingResetRatings(false);
  }

  function updateDestinyPicks(next: Record<string, number>) {
    if (onChangeDestinyOrderPicks) {
      onChangeDestinyOrderPicks(storageCampaignKey, next);
    } else {
      setUncontrolledDestinyPicks(next);
      saveDestinyOrderPicks(storageCampaignKey, next);
    }
  }

  function pickDestinyServant(poolSourceKey: string, servantId: number | null) {
    const next = { ...destinyPicks };
    if (servantId === null) delete next[poolSourceKey];
    else next[poolSourceKey] = servantId;
    updateDestinyPicks(next);
    setActiveSlotKey(null);
    setSlotSearch("");
  }

  function clearDestinyLineup() {
    updateDestinyPicks({});
  }

  const slotCount = pools.length;
  const selectedSlotCount = pools.filter((p) =>
    Boolean(destinyPicks[p.sourceKey]),
  ).length;
  const canExportDestiny = slotCount > 0 && selectedSlotCount > 0;
  const destinyOdds = formatPoolOddsPercent(slotCount);

  useEffect(() => {
    if (selectedSlotCount === 0 || destinyTab !== "build") {
      setConfirmingClearDestiny(false);
    }
  }, [destinyTab, selectedSlotCount]);

  useEffect(() => {
    if (ratedInCampaignCount === 0) {
      setConfirmingResetRatings(false);
    }
  }, [ratedInCampaignCount]);

  async function handleExportDestinyOrder() {
    if (exporting || !canExportDestiny) return;
    setExporting(true);
    setExportError(null);
    try {
      const theme =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      const tzLabel = shortTimeZoneLabel(
        timeZone,
        new Date(`${today}T12:00:00Z`),
      );
      const blob = await exportDestinyOrderPng({
        campaignName: entry.name,
        dateRange: dateRangeText,
        theme,
        paidSqCost,
        generatedAtLabel: `As of ${formatCalendarDay(today)} · ${tzLabel}`,
        slots: pools.map((pool) => {
          const pickedId = destinyPicks[pool.sourceKey];
          const servant = pool.servants.find((s) => s.id === pickedId);
          return {
            label: pool.label,
            servantName: servant ? formatServantName(servant.name) : null,
            thumbnailUrl: servant?.thumbnailUrl ?? null,
          };
        }),
      });
      const localYear = Number(
        calendarDayKey(entry.startsAt, entry.startsAtPrecision, timeZone).slice(
          0,
          4,
        ),
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = destinyOrderExportFilename(
        entry.name,
        Number.isFinite(localYear) ? localYear : new Date().getFullYear(),
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err: unknown) {
      setExportError(
        formatCanvasExportError(
          err,
          "Could not export the Destiny Order image. Try again.",
        ),
      );
    } finally {
      setExporting(false);
    }
  }

  const activeSlot = activeSlotKey
    ? (pools.find((p) => p.sourceKey === activeSlotKey) ?? null)
    : null;

  const activeSlotIndex = activeSlot
    ? pools.findIndex((p) => p.sourceKey === activeSlot.sourceKey)
    : -1;
  // Insert inline picker directly below the clicked slot's 2-column row
  const pickerInsertAfterIndex =
    activeSlotIndex < 0
      ? -1
      : activeSlotIndex === pools.length - 1 && pools.length % 2 === 1
        ? activeSlotIndex
        : Math.min(
            pools.length - 1,
            activeSlotIndex - (activeSlotIndex % 2) + 1,
          );

  const parsedSlotSearch = useMemo(
    () =>
      parseSearchQuery(slotSearch, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [slotSearch],
  );
  const activeSlotCandidates = useMemo(() => {
    if (!activeSlot) return [];
    const filtered = parsedSlotSearch
      ? activeSlot.servants.filter((s) => matchesServant(s, parsedSlotSearch))
      : activeSlot.servants;
    return [...filtered].sort((a, b) => {
      const score = (id: number) =>
        ratings[id] === "want" ? 0 : ratings[id] === "okay" ? 1 : 2;
      return score(a.id) - score(b.id);
    });
  }, [activeSlot, ratings, parsedSlotSearch]);

  return (
    <TimelinePanel aria-labelledby="timeline-details-heading">
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow={isDestinyOrder ? "Destiny Order" : "Paid SQ"}
        className="timeline-entry-header paid-entry-header"
        onClose={onClose}
        back={
          onBack ? { label: "Back to results", onClick: onBack } : undefined
        }
      />

      {/* 1.1 Single Header Row: confidence tag + Wishlist toggle, date range beneath */}
      <div className="paid-header-block">
        <div className="paid-header-row">
          <span className="timeline-status-chip" data-status={entry.status}>
            {statusNames[entry.status]}
          </span>
          {onSetWishlistTier ? (
            <div
              className="timeline-wishlist-toggles"
              role="group"
              aria-label="Wishlist priority"
            >
              <button
                type="button"
                className="timeline-wishlist-chip"
                data-tier="MUST_PULL"
                aria-pressed={wishlistTier === "MUST_PULL"}
                onClick={() =>
                  onSetWishlistTier(
                    wishlistTier === "MUST_PULL" ? null : "MUST_PULL",
                  )
                }
              >
                ★ Must-Pull
              </button>
              <button
                type="button"
                className="timeline-wishlist-chip"
                data-tier="MAYBE"
                aria-pressed={wishlistTier === "MAYBE"}
                onClick={() =>
                  onSetWishlistTier(wishlistTier === "MAYBE" ? null : "MAYBE")
                }
              >
                ☆ Maybe
              </button>
            </div>
          ) : null}
        </div>
        <p className="paid-header-dates">{dateRangeText}</p>
      </div>

      {/* 1.1 Single Flat Metadata Line with Paid SQ chip */}
      <p className="paid-meta-line">
        <span className="paid-cost-chip">
          <Image
            src="/icons/saint-quartz.png"
            alt=""
            width={14}
            height={14}
            className="paid-meta-sq-icon"
            aria-hidden="true"
          />
          {formatPaidBannerCost(paidSqCost, maxSummons)}
        </span>
        <span>
          {(() => {
            const hasPerGroupRule =
              !isDestinyOrder &&
              maxSummons > 1 &&
              groupTags.length === maxSummons;
            const rollLimitDetail =
              maxSummons > 1
                ? hasPerGroupRule
                  ? `(${paidSqCost * maxSummons} Paid SQ max · 1 roll per group) · `
                  : `(${paidSqCost * maxSummons} Paid SQ max) · `
                : "";
            if (isDestinyOrder) {
              return `${rollLimitDetail}Pick ${slotCount} · 1 guaranteed · Excluded from SQ forecast`;
            }
            return `${rollLimitDetail}${pools.length} ${pools.length === 1 ? "pool" : "pools"} · Excluded from SQ forecast`;
          })()}
        </span>
      </p>

      <ExternalReferenceLinks
        name={entry.name}
        status={entry.status}
        wikiUrl={entry.wikiUrl}
        officialSourceUrl={entry.globalSourceUrl ?? entry.sourceUrl}
      />

      {siblingCampaign && onSelectSibling ? (
        <button
          type="button"
          className="paid-sibling-switcher"
          onClick={() => onSelectSibling(siblingCampaign.key)}
        >
          <span>Also running: {siblingCampaign.name}</span>
        </button>
      ) : null}

      {pools.length === 0 ? (
        <section className="timeline-detail-section">
          <p className="timeline-details-message">
            Pool lineup not yet curated for this campaign. Check the official
            announcement link above for full details.
          </p>
        </section>
      ) : isDestinyOrder ? (
        <section className="timeline-detail-section">
          <TimelineTabs
            className="paid-subtabs"
            ariaLabel="Destiny Order views"
            value={destinyTab}
            onChange={setDestinyTab}
            tabs={[
              { value: "build", label: "Build lineup" },
              { value: "browse", label: `Browse slots (${slotCount})` },
            ]}
          />

          {destinyTab === "build" ? (
            <>
              <div className="paid-destiny-progress">
                <span>
                  <strong>
                    {selectedSlotCount} / {slotCount}
                  </strong>{" "}
                  selected · {destinyOdds} each
                </span>
                <div className="paid-destiny-actions">
                  {selectedSlotCount > 0 ? (
                    confirmingClearDestiny ? (
                      <>
                        <button
                          type="button"
                          className="timeline-tonal-button timeline-pickup-action-btn timeline-danger-button"
                          data-confirm-danger="true"
                          onClick={() => {
                            clearDestinyLineup();
                            setConfirmingClearDestiny(false);
                            setActiveSlotKey(null);
                            setSlotSearch("");
                          }}
                        >
                          Confirm clear
                        </button>
                        <button
                          type="button"
                          className="timeline-tonal-button timeline-pickup-action-btn"
                          onClick={() => setConfirmingClearDestiny(false)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="timeline-tonal-button timeline-pickup-action-btn"
                        onClick={() => setConfirmingClearDestiny(true)}
                      >
                        Clear
                      </button>
                    )
                  ) : null}
                  <button
                    type="button"
                    className="timeline-primary-button timeline-pickup-action-btn"
                    disabled={exporting || !canExportDestiny}
                    title={
                      !canExportDestiny
                        ? "Select at least 1 slot to export"
                        : undefined
                    }
                    onClick={() => void handleExportDestinyOrder()}
                  >
                    {exporting ? "Exporting…" : "Export PNG"}
                  </button>
                </div>
              </div>

              {exportError ? (
                <p className="timeline-details-message" role="alert">
                  {exportError}
                </p>
              ) : null}

              <div className="paid-destiny-grid">
                {pools.map((pool, index) => {
                  const pickedId = destinyPicks[pool.sourceKey];
                  const picked = pool.servants.find((s) => s.id === pickedId);
                  const isFullSpan =
                    pools.length % 2 === 1 && index === pools.length - 1;
                  return (
                    <Fragment key={pool.sourceKey}>
                      <div
                        className="paid-destiny-slot"
                        data-filled={picked ? "true" : "false"}
                        data-active={
                          activeSlotKey === pool.sourceKey ? "true" : undefined
                        }
                        data-full-span={isFullSpan ? "true" : undefined}
                      >
                        <button
                          ref={(node) => {
                            slotButtonRefs.current[pool.sourceKey] = node;
                          }}
                          type="button"
                          className="paid-destiny-slot-button"
                          aria-expanded={activeSlotKey === pool.sourceKey}
                          aria-controls={
                            activeSlotKey === pool.sourceKey
                              ? `paid-slot-picker-${pool.sourceKey}`
                              : undefined
                          }
                          onClick={() => {
                            setActiveSlotKey(
                              activeSlotKey === pool.sourceKey
                                ? null
                                : pool.sourceKey,
                            );
                            setSlotSearch("");
                          }}
                        >
                          <span className="paid-destiny-slot-label">
                            {pool.label}
                          </span>
                          {picked ? (
                            <span className="paid-destiny-slot-picked">
                              <ServantThumbnail
                                url={picked.thumbnailUrl}
                                name={formatServantName(picked.name)}
                                size={servantThumbnailSizes.feature}
                              />
                              <strong>{formatServantName(picked.name)}</strong>
                            </span>
                          ) : (
                            <span className="paid-destiny-slot-empty">
                              Pick ({pool.servants.length})
                            </span>
                          )}
                        </button>
                        {picked ? (
                          <button
                            type="button"
                            className="paid-destiny-slot-clear"
                            aria-label={`Clear ${pool.label} selection (${formatServantName(picked.name)})`}
                            onClick={() =>
                              pickDestinyServant(pool.sourceKey, null)
                            }
                          >
                            ×
                          </button>
                        ) : null}
                      </div>

                      {activeSlot && index === pickerInsertAfterIndex ? (
                        <div
                          ref={pickerRef}
                          id={`paid-slot-picker-${activeSlot.sourceKey}`}
                          tabIndex={-1}
                          className="paid-slot-picker"
                          role="region"
                          aria-label={`Pick ${activeSlot.label}`}
                          onKeyDown={(event) => {
                            if (event.key !== "Escape") return;
                            event.preventDefault();
                            event.stopPropagation();
                            const returnKey = activeSlot.sourceKey;
                            setActiveSlotKey(null);
                            requestAnimationFrame(() => {
                              slotButtonRefs.current[returnKey]?.focus();
                            });
                          }}
                        >
                          <div className="paid-slot-picker-sticky">
                            <div className="paid-slot-picker-header">
                              <h3>Select {activeSlot.label}</h3>
                              <button
                                type="button"
                                className="timeline-tonal-button timeline-pickup-action-btn"
                                onClick={() => {
                                  const returnKey = activeSlot.sourceKey;
                                  setActiveSlotKey(null);
                                  requestAnimationFrame(() => {
                                    slotButtonRefs.current[returnKey]?.focus();
                                  });
                                }}
                              >
                                Done
                              </button>
                            </div>
                            <div className="paid-slot-search-wrap">
                              <input
                                ref={slotSearchInputRef}
                                type="search"
                                className="paid-filter-input"
                                value={slotSearch}
                                aria-label={`Search ${activeSlot.label} servants`}
                                placeholder={`Search ${activeSlot.label} servants…`}
                                maxLength={
                                  timelineSearchLimits.maximumQueryCharacters
                                }
                                onChange={(e) => setSlotSearch(e.target.value)}
                                onKeyDown={(event) =>
                                  handleSearchInputEscape(
                                    event,
                                    slotSearch,
                                    () => setSlotSearch(""),
                                  )
                                }
                              />
                              {slotSearch ? (
                                <button
                                  type="button"
                                  className="paid-slot-search-clear"
                                  aria-label={`Clear ${activeSlot.label} search`}
                                  onClick={clearSlotSearch}
                                >
                                  Clear
                                </button>
                              ) : null}
                            </div>
                          </div>
                          {activeSlotCandidates.length === 0 ? (
                            <div
                              className="timeline-details-message timeline-filter-empty"
                              role="status"
                            >
                              <p>
                                No {activeSlot.label} Servants match “
                                {slotSearch.trim()}”.
                              </p>
                              <button
                                type="button"
                                className="timeline-tonal-button timeline-pickup-action-btn"
                                onClick={clearSlotSearch}
                              >
                                Clear filter
                              </button>
                            </div>
                          ) : (
                            <div className="paid-portrait-grid">
                              {activeSlotCandidates.map((servant) => {
                                const isPicked =
                                  destinyPicks[activeSlot.sourceKey] ===
                                  servant.id;
                                const isWant = ratings[servant.id] === "want";
                                const displayName = formatServantName(
                                  servant.name,
                                );
                                return (
                                  <button
                                    key={servant.id}
                                    type="button"
                                    className="paid-portrait-button"
                                    data-selected={
                                      isPicked ? "true" : undefined
                                    }
                                    data-rating={isWant ? "want" : undefined}
                                    title={displayName}
                                    onClick={() =>
                                      pickDestinyServant(
                                        activeSlot.sourceKey,
                                        servant.id,
                                      )
                                    }
                                  >
                                    <span className="paid-portrait-media">
                                      <ServantThumbnail
                                        url={servant.thumbnailUrl}
                                        name={displayName}
                                        size={servantThumbnailSizes.tile}
                                      />
                                      {isPicked ? (
                                        <span
                                          className="paid-selected-check"
                                          aria-hidden="true"
                                        >
                                          ✓
                                        </span>
                                      ) : null}
                                    </span>
                                    <PortraitServantName name={displayName} />
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </Fragment>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="paid-filter-bar">
                <div className="paid-slot-search-wrap paid-filter-search-wrap">
                  <input
                    ref={filterSearchInputRef}
                    type="search"
                    className="paid-filter-input"
                    value={query}
                    placeholder="Find a servant…"
                    aria-label="Find a servant"
                    maxLength={timelineSearchLimits.maximumQueryCharacters}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(event) =>
                      handleSearchInputEscape(event, query, () => setQuery(""))
                    }
                  />
                  {query.length > 0 ? (
                    <button
                      type="button"
                      className="paid-slot-search-clear"
                      aria-label="Clear servant search"
                      onClick={() => clearFilterSearch()}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
              {filteredPools.length === 0 ? (
                <div
                  className="timeline-details-message timeline-filter-empty"
                  role="status"
                >
                  <p>No slots match “{query.trim()}”.</p>
                  <button
                    type="button"
                    className="timeline-tonal-button timeline-pickup-action-btn"
                    onClick={() => clearFilterSearch()}
                  >
                    Clear filter
                  </button>
                </div>
              ) : (
                <div className="paid-pool-list">
                  {filteredPools.map((pool) => {
                    const pickedId = destinyPicks[pool.sourceKey];
                    return (
                      <details
                        key={pool.id}
                        className="paid-pool-card"
                        open={Boolean(parsedQuery) || pools.length <= 7}
                      >
                        <summary className="paid-pool-header">
                          <strong>{pool.label}</strong>
                          <span>{pool.servants.length} eligible SSRs</span>
                        </summary>
                        <div className="paid-portrait-grid">
                          {pool.servants.map((servant) => {
                            const matched = matchesServant(
                              servant,
                              parsedQuery,
                            );
                            const isPicked = pickedId === servant.id;
                            return (
                              <PaidPoolPortraitTile
                                key={servant.id}
                                servant={servant}
                                matched={matched}
                                selected={isPicked}
                                onSearchServant={onSearchServant}
                              />
                            );
                          })}
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <section className="timeline-detail-section">
          {canEvaluate ? (
            <TimelineTabs
              className="paid-subtabs"
              ariaLabel="Lucky Bag views"
              value={gssrTab}
              onChange={setGssrTab}
              tabs={[
                { value: "pools", label: `Pools (${pools.length})` },
                { value: "evaluate", label: "Evaluate" },
              ]}
            />
          ) : null}

          {totalSsrCount > 12 || groupTags.length > 1 ? (
            <div className="paid-filter-bar">
              <div className="paid-slot-search-wrap paid-filter-search-wrap">
                <input
                  ref={filterSearchInputRef}
                  type="search"
                  className="paid-filter-input"
                  value={query}
                  placeholder="Find a servant…"
                  aria-label="Find a servant"
                  maxLength={timelineSearchLimits.maximumQueryCharacters}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(event) =>
                    handleSearchInputEscape(event, query, () => setQuery(""))
                  }
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    className="paid-slot-search-clear"
                    aria-label="Clear servant search"
                    onClick={() => clearFilterSearch()}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              {groupTags.length > 1 ? (
                <select
                  aria-label="Filter pool group"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                >
                  <option value="ALL">All groups</option>
                  {groupTags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
          ) : null}

          {gssrTab === "evaluate" && canEvaluate ? (
            <>
              <div className="paid-evaluate-header">
                <p>
                  Tap portraits to cycle <strong>Want</strong> →{" "}
                  <strong>Okay</strong> → <strong>Skip</strong>.
                </p>
                {maxSummons > 1 ? (
                  <p>
                    {groupTags.length === maxSummons ? (
                      <>
                        Up to <strong>{maxSummons} rolls</strong> (1 per group,{" "}
                        {paidSqCost} Paid SQ each).
                      </>
                    ) : (
                      <>
                        Up to <strong>{maxSummons} rolls</strong> ({paidSqCost}{" "}
                        Paid SQ each).
                      </>
                    )}
                  </p>
                ) : null}
                <div className="paid-evaluate-controls">
                  <div
                    className="paid-sort-toggle"
                    role="group"
                    aria-label="Pool sort order"
                  >
                    <button
                      type="button"
                      aria-pressed={evalSortMode === "default"}
                      onClick={applyDefaultOrder}
                    >
                      Default order
                    </button>
                    <button
                      type="button"
                      aria-pressed={evalSortMode === "want"}
                      onClick={applySortByWant}
                    >
                      Sort by Want %
                    </button>
                  </div>
                  {orderStale ? (
                    <button
                      type="button"
                      className="timeline-primary-button timeline-pickup-action-btn"
                      onClick={applySortByWant}
                    >
                      Re-sort
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="timeline-tonal-button timeline-pickup-action-btn"
                    disabled={ratedInCampaignCount === 0}
                    onClick={() => setConfirmingResetRatings(true)}
                  >
                    Reset ratings
                  </button>
                </div>
                {confirmingResetRatings ? (
                  <div className="timeline-reset-confirm" role="alert">
                    <p>
                      Clear ratings for the {ratedInCampaignCount} rated{" "}
                      {ratedInCampaignCount === 1 ? "Servant" : "Servants"} in{" "}
                      {entry.name}? Shared ratings for these Servants will also
                      clear on other Lucky Bag campaigns; Servants not in this
                      campaign stay rated.
                    </p>
                    <div className="paid-evaluate-controls">
                      <button
                        type="button"
                        className="timeline-tonal-button timeline-pickup-action-btn timeline-danger-button"
                        data-confirm-danger="true"
                        onClick={confirmResetRatings}
                      >
                        Confirm reset
                      </button>
                      <button
                        type="button"
                        className="timeline-tonal-button timeline-pickup-action-btn"
                        onClick={() => setConfirmingResetRatings(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
              {displayedEvalPools.length === 0 ? (
                <div
                  className="timeline-details-message timeline-filter-empty"
                  role="status"
                >
                  <p>
                    No pools match the current filter
                    {query.trim() ? ` (“${query.trim()}”)` : ""}.
                  </p>
                  <button
                    type="button"
                    className="timeline-tonal-button timeline-pickup-action-btn"
                    onClick={() => clearFilterSearch(true)}
                  >
                    Clear filter
                  </button>
                </div>
              ) : (
                <div className="paid-pool-list">
                  {displayedEvalPools.map((pool) => {
                    const { evaluation } = pool;
                    return (
                      <article key={pool.id} className="paid-pool-card">
                        <div className="paid-pool-header">
                          <strong>{pool.label}</strong>
                          <span>
                            {pool.servants.length} SSRs ·{" "}
                            {formatPoolOddsPercent(pool.servants.length)} each
                          </span>
                        </div>
                        <div className="paid-portrait-grid">
                          {pool.servants.map((servant) => {
                            const rating = ratings[servant.id];
                            const matched = matchesServant(
                              servant,
                              parsedQuery,
                            );
                            const displayName = formatServantName(servant.name);
                            return (
                              <button
                                key={servant.id}
                                type="button"
                                className="paid-portrait-button"
                                data-rating={rating}
                                data-matched={matched ? "true" : undefined}
                                aria-label={`${displayName}: ${rating ?? "unrated"}. Click to change rating.`}
                                onClick={() => cycleServantRating(servant.id)}
                              >
                                <span className="paid-portrait-media">
                                  <ServantThumbnail
                                    url={servant.thumbnailUrl}
                                    name={displayName}
                                    size={servantThumbnailSizes.tile}
                                  />
                                  {rating ? (
                                    <span
                                      className="paid-rating-tag"
                                      data-rating={rating}
                                    >
                                      {RATING_LABELS[rating]}
                                    </span>
                                  ) : null}
                                </span>
                                <PortraitServantName name={displayName} />
                              </button>
                            );
                          })}
                        </div>
                        <div className="paid-eval-bar" aria-hidden="true">
                          {evaluation.wantPct > 0 ? (
                            <span
                              className="paid-eval-bar-want"
                              style={{ width: `${evaluation.wantPct}%` }}
                            />
                          ) : null}
                          {evaluation.okayPct > 0 ? (
                            <span
                              className="paid-eval-bar-okay"
                              style={{ width: `${evaluation.okayPct}%` }}
                            />
                          ) : null}
                          {evaluation.skipPct > 0 ? (
                            <span
                              className="paid-eval-bar-skip"
                              style={{ width: `${evaluation.skipPct}%` }}
                            />
                          ) : null}
                        </div>
                        <p className="paid-eval-readout">
                          Want {evaluation.wantPct.toFixed(1)}% (
                          {evaluation.wantCount}/{evaluation.total}) · Want +
                          Okay {evaluation.acceptablePct.toFixed(1)}% · Skip{" "}
                          {evaluation.skipPct.toFixed(1)}%
                          {evaluation.unratedCount > 0
                            ? ` · ${evaluation.unratedCount} unrated`
                            : ""}
                        </p>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : filteredPools.length === 0 ? (
            <div
              className="timeline-details-message timeline-filter-empty"
              role="status"
            >
              <p>
                No pools match the current filter
                {query.trim() ? ` (“${query.trim()}”)` : ""}.
              </p>
              <button
                type="button"
                className="timeline-tonal-button timeline-pickup-action-btn"
                onClick={() => {
                  setQuery("");
                  setGroupFilter("ALL");
                  filterSearchInputRef.current?.focus();
                }}
              >
                Clear filter
              </button>
            </div>
          ) : (
            <div className="paid-pool-list">
              {filteredPools.map((pool) => (
                <article key={pool.id} className="paid-pool-card">
                  <div className="paid-pool-header">
                    <strong>{pool.label}</strong>
                    <span>
                      {pool.servants.length} SSRs ·{" "}
                      {formatPoolOddsPercent(pool.servants.length)} each
                    </span>
                  </div>
                  <div className="paid-portrait-grid">
                    {pool.servants.map((servant) => {
                      const matched = matchesServant(servant, parsedQuery);
                      return (
                        <PaidPoolPortraitTile
                          key={servant.id}
                          servant={servant}
                          matched={matched}
                          onSearchServant={onSearchServant}
                        />
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {entry.sourceUrl &&
      entry.sourceUrl !== normaliseFandomWikiUrl(entry.wikiUrl) ? (
        <section className="timeline-detail-section">
          <h3>Source</h3>
          <ul className="timeline-source-links">
            <li>
              <a
                className="timeline-pickup-source paid-source-row btn-external-quiet"
                href={entry.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                {entry.status === "OFFICIAL"
                  ? "Official notice"
                  : "Reference source"}{" "}
                <span aria-hidden="true">↗</span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </section>
      ) : null}
    </TimelinePanel>
  );
});
