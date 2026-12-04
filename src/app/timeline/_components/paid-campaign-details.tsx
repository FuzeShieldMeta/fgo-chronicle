"use client";

import { memo, useEffect, useMemo, useState } from "react";
import {
  defaultPaidSqCost,
  formatPoolOddsPercent,
  nextGssrRating,
  rankLuckyBagPools,
  type BannerFormat,
} from "~/shared/banner-format";
import {
  servantAtlasUrl,
  sortFeaturedServants,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { servantMatchesSearch } from "~/shared/timeline-search";
import {
  formatScheduleDate,
  formatScheduleDayAvailability,
  formatScheduleDayRange,
  scheduleStatusNames as statusNames,
} from "../_lib/schedule-date";
import {
  loadDestinyOrderPicks,
  loadGssrRatings,
  saveDestinyOrderPicks,
  saveGssrRatings,
  type GssrRatingsMap,
} from "../_lib/paid-planner-state";
import { exportDestinyOrderPng } from "../_lib/destiny-order-export";
import type { WishlistTier } from "../_lib/wishlist";
import { ServantThumbnail } from "./servant-thumbnail";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";

function matchesServant(servant: FeaturedServant, q: string) {
  if (!q) return false;
  return (
    servantMatchesSearch(
      { ...servant, className: servant.className ?? "" },
      q,
    ) ||
    servant.name.toLowerCase().includes(q.toLowerCase()) ||
    (servant.className?.toLowerCase().includes(q.toLowerCase()) ?? false)
  );
}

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
  siblingGroupKey?: string | null;
  sourceUrl?: string | null;
  paidPools?: readonly PaidBannerPool[];
}

export interface SiblingPaidCampaign {
  key: string;
  name: string;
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
  onClose: () => void;
  onBack?: () => void;
}) {
  const format = entry.format ?? "LUCKY_BAG";
  const isDestinyOrder = format === "DESTINY_ORDER";
  const paidSqCost = entry.paidSqCost ?? defaultPaidSqCost(format) ?? 15;
  const pools = useMemo(() => {
    const raw = entry.paidPools ?? [];
    return [...raw].sort(
      (a, b) =>
        (a.slotIndex ?? a.sortOrder) - (b.slotIndex ?? b.sortOrder) ||
        a.label.localeCompare(b.label),
    );
  }, [entry.paidPools]);

  const canEvaluate = !isDestinyOrder && pools.length > 1;
  const [gssrTab, setGssrTab] = useState<"pools" | "evaluate">("pools");
  const [destinyTab, setDestinyTab] = useState<"build" | "browse">("build");
  const [query, setQuery] = useState(searchQuery?.trim() ?? "");
  const [groupFilter, setGroupFilter] = useState("ALL");
  const [uncontrolledRatings, setUncontrolledRatings] = useState<GssrRatingsMap>(
    {},
  );
  const [uncontrolledDestinyPicks, setUncontrolledDestinyPicks] = useState<
    Record<string, number>
  >({});
  const [activeSlotKey, setActiveSlotKey] = useState<string | null>(null);
  const [slotSearch, setSlotSearch] = useState("");
  const [exporting, setExporting] = useState(false);

  const storageCampaignKey = entry.campaignKey ?? entry.key;
  const ratings = controlledRatings ?? uncontrolledRatings;
  const destinyPicks = controlledDestinyPicks ?? uncontrolledDestinyPicks;

  useEffect(() => {
    if (controlledRatings === undefined) {
      setUncontrolledRatings(loadGssrRatings());
    }
  }, [controlledRatings]);

  useEffect(() => {
    if (isDestinyOrder && controlledDestinyPicks === undefined) {
      setUncontrolledDestinyPicks(loadDestinyOrderPicks(storageCampaignKey));
    }
  }, [controlledDestinyPicks, isDestinyOrder, storageCampaignKey]);

  const availability = useMemo(
    () => formatScheduleDayAvailability(entry, today, timeZone),
    [entry, today, timeZone],
  );

  const totalSsrCount = useMemo(() => {
    const ids = new Set<number>();
    for (const pool of pools) {
      for (const s of pool.servants) ids.add(s.id);
    }
    return ids.size;
  }, [pools]);

  const groupTags = useMemo(() => {
    const tags = new Set<string>();
    for (const pool of pools) {
      if (pool.groupTag) tags.add(pool.groupTag);
    }
    return [...tags];
  }, [pools]);

  const normalizedQuery = query.trim();

  const filteredPools = useMemo(() => {
    return pools.filter((pool) => {
      if (groupFilter !== "ALL" && pool.groupTag !== groupFilter) return false;
      if (!normalizedQuery) return true;
      return (
        pool.label.toLowerCase().includes(normalizedQuery.toLowerCase()) ||
        pool.servants.some((s) => matchesServant(s, normalizedQuery))
      );
    });
  }, [groupFilter, normalizedQuery, pools]);

  const rankedPools = useMemo(() => {
    if (!canEvaluate) return [];
    return rankLuckyBagPools(
      filteredPools.map((pool) => ({
        ...pool,
        ssrServantIds: pool.servants.map((s) => s.id),
      })),
      ratings,
    );
  }, [canEvaluate, filteredPools, ratings]);

  function updateRatings(next: GssrRatingsMap) {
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

  function resetRatings() {
    updateRatings({});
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
  const destinyOdds = formatPoolOddsPercent(slotCount);

  async function handleExportDestinyOrder() {
    if (exporting || !pools.length) return;
    setExporting(true);
    try {
      const theme =
        document.documentElement.dataset.theme === "dark" ? "dark" : "light";
      const blob = await exportDestinyOrderPng({
        campaignName: entry.name,
        dateRange: formatScheduleDayRange(entry, timeZone),
        paidSqCost,
        theme,
        slots: pools.map((pool) => {
          const pickedId = destinyPicks[pool.sourceKey];
          const servant = pool.servants.find((s) => s.id === pickedId);
          return {
            label: pool.label,
            servantName: servant?.name ?? null,
            thumbnailUrl: servant?.thumbnailUrl ?? null,
          };
        }),
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${storageCampaignKey.replace(/[^a-z0-9-_]+/gi, "-")}-destiny-order.png`;
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  const activeSlot = activeSlotKey
    ? pools.find((p) => p.sourceKey === activeSlotKey) ?? null
    : null;

  const activeSlotCandidates = useMemo(() => {
    if (!activeSlot) return [];
    const sorted = sortFeaturedServants(activeSlot.servants);
    const filtered = slotSearch.trim()
      ? sorted.filter((s) => matchesServant(s, slotSearch.trim()))
      : sorted;
    // Surface "want" rated servants first
    return [...filtered].sort((a, b) => {
      const score = (id: number) =>
        ratings[id] === "want" ? 0 : ratings[id] === "okay" ? 1 : 2;
      return score(a.id) - score(b.id);
    });
  }, [activeSlot, ratings, slotSearch]);

  return (
    <TimelinePanel aria-labelledby="timeline-details-heading">
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow={isDestinyOrder ? "Destiny Order" : "Paid summon"}
        className="timeline-entry-header"
        onClose={onClose}
        back={
          onBack ? { label: "Back to results", onClick: onBack } : undefined
        }
      />

      <div className="timeline-campaign-meta-bar">
        <div className="timeline-campaign-meta-badges">
          <span
            className="timeline-availability-chip"
            data-state={availability.state}
          >
            {availability.label}
          </span>
          <span className="timeline-schedule-badge" data-badge="Paid SQ">
            Paid SQ
          </span>
        </div>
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

      {siblingCampaign && onSelectSibling ? (
        <button
          type="button"
          className="paid-sibling-switcher"
          onClick={() => onSelectSibling(siblingCampaign.key)}
        >
          <span>Also running: {siblingCampaign.name}</span>
          <span aria-hidden="true">→</span>
        </button>
      ) : null}

      <div className="paid-cost-strip">
        <strong>
          {isDestinyOrder
            ? `${paidSqCost} Paid SQ · 11 summons · 1+ Guaranteed ★5${slotCount > 0 ? ` · Pick ${slotCount} SSRs (${destinyOdds} each)` : ""}`
            : `${paidSqCost} Paid SQ · 11 summons · 1+ Guaranteed ★5${pools.length > 0 ? ` · ${pools.length} ${pools.length === 1 ? "pool" : "pools"}` : ""}`}
        </strong>
        <p>Uses Paid SQ - excluded from your Free SQ forecast.</p>
      </div>

      <dl className="timeline-detail-facts timeline-entry-facts">
        <div>
          <dt>Status</dt>
          <dd>
            <span className="timeline-status-chip" data-status={entry.status}>
              {statusNames[entry.status]}
            </span>
          </dd>
        </div>
        <div>
          <dt>Starts</dt>
          <dd>
            {formatScheduleDate(
              entry.startsAt,
              entry.startsAtPrecision,
              timeZone,
            )}
          </dd>
        </div>
        <div>
          <dt>Ends</dt>
          <dd>
            {formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}
          </dd>
        </div>
      </dl>

      {pools.length === 0 ? (
        <section className="timeline-detail-section">
          <p className="timeline-details-message">
            Pool lineup not yet curated for this campaign. Check the official
            announcement link below for full details.
          </p>
        </section>
      ) : isDestinyOrder ? (
        <section className="timeline-detail-section">
          <div className="paid-subtabs" role="tablist" aria-label="Destiny Order views">
            <button
              type="button"
              role="tab"
              aria-selected={destinyTab === "build"}
              onClick={() => setDestinyTab("build")}
            >
              Build lineup
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={destinyTab === "browse"}
              onClick={() => setDestinyTab("browse")}
            >
              Browse slots ({slotCount})
            </button>
          </div>

          {destinyTab === "build" ? (
            <>
              <div className="paid-destiny-progress">
                <span>
                  <strong>
                    {selectedSlotCount} / {slotCount}
                  </strong>{" "}
                  selected · {destinyOdds} each · {paidSqCost} Paid SQ
                </span>
                <div className="paid-destiny-actions">
                  {selectedSlotCount > 0 ? (
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-pickup-action-btn"
                      onClick={clearDestinyLineup}
                    >
                      Clear
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="timeline-primary-button timeline-pickup-action-btn"
                    disabled={exporting}
                    onClick={() => void handleExportDestinyOrder()}
                  >
                    {exporting ? "Exporting…" : "Export PNG"}
                  </button>
                </div>
              </div>

              <div className="paid-destiny-grid">
                {pools.map((pool) => {
                  const pickedId = destinyPicks[pool.sourceKey];
                  const picked = pool.servants.find((s) => s.id === pickedId);
                  return (
                    <div
                      key={pool.sourceKey}
                      className="paid-destiny-slot"
                      data-filled={picked ? "true" : "false"}
                      data-active={
                        activeSlotKey === pool.sourceKey ? "true" : undefined
                      }
                    >
                      <button
                        type="button"
                        className="paid-destiny-slot-button"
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
                              name={picked.name}
                              size={56}
                            />
                            <strong>{picked.name}</strong>
                          </span>
                        ) : (
                          <span className="paid-destiny-slot-empty">
                            Pick SSR ({pool.servants.length})
                          </span>
                        )}
                      </button>
                      {picked ? (
                        <button
                          type="button"
                          className="paid-destiny-slot-clear"
                          aria-label={`Clear ${pool.label} selection`}
                          onClick={() =>
                            pickDestinyServant(pool.sourceKey, null)
                          }
                        >
                          ×
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {activeSlot ? (
                <div className="paid-slot-picker" role="region" aria-label={`Pick ${activeSlot.label}`}>
                  <div className="paid-slot-picker-header">
                    <h4>Select {activeSlot.label} SSR</h4>
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-pickup-action-btn"
                      onClick={() => setActiveSlotKey(null)}
                    >
                      Done
                    </button>
                  </div>
                  <input
                    type="search"
                    className="paid-filter-input"
                    value={slotSearch}
                    placeholder={`Search ${activeSlot.label} servants…`}
                    onChange={(e) => setSlotSearch(e.target.value)}
                  />
                  <div className="paid-portrait-grid">
                    {activeSlotCandidates.map((servant) => {
                      const isPicked =
                        destinyPicks[activeSlot.sourceKey] === servant.id;
                      const isWant = ratings[servant.id] === "want";
                      return (
                        <button
                          key={servant.id}
                          type="button"
                          className="paid-portrait-button"
                          data-selected={isPicked ? "true" : undefined}
                          data-rating={isWant ? "want" : undefined}
                          title={servant.name}
                          onClick={() =>
                            pickDestinyServant(activeSlot.sourceKey, servant.id)
                          }
                        >
                          <ServantThumbnail
                            url={servant.thumbnailUrl}
                            name={servant.name}
                            size={48}
                          />
                          <span>{servant.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <div className="paid-filter-bar">
                <input
                  type="search"
                  className="paid-filter-input"
                  value={query}
                  placeholder="Find a servant…"
                  aria-label="Find a servant"
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="paid-pool-list">
                {filteredPools.map((pool) => (
                  <details
                    key={pool.id}
                    className="paid-pool-card"
                    open={Boolean(normalizedQuery) || pools.length <= 7}
                  >
                    <summary className="paid-pool-header">
                      <strong>{pool.label}</strong>
                      <span>{pool.servants.length} eligible SSRs</span>
                    </summary>
                    <div className="paid-portrait-grid">
                      {sortFeaturedServants(pool.servants).map((servant) => {
                        const matched =
                          Boolean(normalizedQuery) &&
                          matchesServant(servant, normalizedQuery);
                        const atlasUrl = servantAtlasUrl(servant);
                        return (
                          <a
                            key={servant.id}
                            className="paid-portrait-tile"
                            data-matched={matched ? "true" : undefined}
                            href={atlasUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={servant.name}
                          >
                            <ServantThumbnail
                              url={servant.thumbnailUrl}
                              name={servant.name}
                              size={48}
                            />
                            <span>{servant.name}</span>
                          </a>
                        );
                      })}
                    </div>
                  </details>
                ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="timeline-detail-section">
          {canEvaluate ? (
            <div className="paid-subtabs" role="tablist" aria-label="Lucky Bag views">
              <button
                type="button"
                role="tab"
                aria-selected={gssrTab === "pools"}
                onClick={() => setGssrTab("pools")}
              >
                Pools ({pools.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={gssrTab === "evaluate"}
                onClick={() => setGssrTab("evaluate")}
              >
                Evaluate
              </button>
            </div>
          ) : null}

          {totalSsrCount > 12 || groupTags.length > 1 ? (
            <div className="paid-filter-bar">
              <input
                type="search"
                className="paid-filter-input"
                value={query}
                placeholder="Find a servant…"
                aria-label="Find a servant"
                onChange={(e) => setQuery(e.target.value)}
              />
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
                  Tap portraits to cycle{" "}
                  <strong>Want</strong> → <strong>Okay</strong> →{" "}
                  <strong>Skip</strong>.
                </p>
                <button
                  type="button"
                  className="timeline-tonal-button timeline-pickup-action-btn"
                  onClick={resetRatings}
                >
                  Reset ratings
                </button>
              </div>
              <div className="paid-pool-list">
                {rankedPools.map((pool) => {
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
                        {sortFeaturedServants(pool.servants).map((servant) => {
                          const rating = ratings[servant.id];
                          const matched =
                            Boolean(normalizedQuery) &&
                            matchesServant(servant, normalizedQuery);
                          return (
                            <button
                              key={servant.id}
                              type="button"
                              className="paid-portrait-button"
                              data-rating={rating}
                              data-matched={matched ? "true" : undefined}
                              aria-label={`${servant.name}: ${rating ?? "unrated"}. Click to change rating.`}
                              onClick={() => cycleServantRating(servant.id)}
                            >
                              <ServantThumbnail
                                url={servant.thumbnailUrl}
                                name={servant.name}
                                size={48}
                              />
                              <span>{servant.name}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div
                        className="paid-eval-bar"
                        aria-hidden="true"
                      >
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
                        {evaluation.wantCount}/{evaluation.total}) · Okay{" "}
                        {evaluation.okayPct.toFixed(1)}% · Skip{" "}
                        {evaluation.skipPct.toFixed(1)}%
                      </p>
                    </article>
                  );
                })}
              </div>
            </>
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
                    {sortFeaturedServants(pool.servants).map((servant) => {
                      const matched =
                        Boolean(normalizedQuery) &&
                        matchesServant(servant, normalizedQuery);
                      const atlasUrl = servantAtlasUrl(servant);
                      return (
                        <a
                          key={servant.id}
                          className="paid-portrait-tile"
                          data-matched={matched ? "true" : undefined}
                          href={atlasUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={servant.name}
                        >
                          <ServantThumbnail
                            url={servant.thumbnailUrl}
                            name={servant.name}
                            size={48}
                          />
                          <span>{servant.name}</span>
                        </a>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {entry.sourceUrl ? (
        <section className="timeline-detail-section">
          <h3>Source</h3>
          <ul className="timeline-source-links">
            <li>
              <a
                className="timeline-pickup-source"
                href={entry.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Official announcement
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          </ul>
        </section>
      ) : null}
    </TimelinePanel>
  );
});
