"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import Link from "next/link";
import { api } from "~/trpc/react";
import {
  defaultPaidSqCost,
  formatPoolOddsPercent,
  isPaidBannerFormat,
} from "~/shared/banner-format";
import {
  normaliseServantClassName,
  servantAtlasUrl,
} from "~/shared/featured-servants";
import { servantPath } from "~/shared/servant-slug";
import { hasJapaneseScheduleTitle } from "~/shared/schedule-display-title";
import {
  timelineSearchLimits,
  servantMatchesSearch,
  type TimelineSearchEntry,
} from "~/shared/timeline-search";
import { ServantIdentity, ServantThumbnail } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import type { WishlistItem, WishlistTier } from "../_lib/wishlist";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { PullEstimateFormatted } from "./timeline-pull-forecast";
import { timelineLayout } from "../_lib/timeline-layout-config";
import {
  scheduleStatusNames as statuses,
  formatScheduleDate,
  formatSearchAvailabilityInfo,
} from "../_lib/schedule-date";
import { calendarDayKey } from "../_lib/schedule-layout";

export type TimelineSearchState = { query: string; expanded: string[] };

function SearchServants({
  servants,
  matching = false,
}: {
  servants: TimelineSearchEntry["servants"];
  matching?: boolean;
}) {
  return (
    <span className="timeline-search-servants">
      {servants.map((servant) => (
        <span
          key={servant.id}
          className="timeline-search-servant"
          data-matching={matching ? "true" : undefined}
        >
          <ServantIdentity
            name={servant.name}
            className={servant.className}
            thumbnailUrl={servant.thumbnailUrl}
            size={timelineLayout.servantSearchThumbnailSize}
            highlighted={matching}
          />
        </span>
      ))}
    </span>
  );
}

function computeRerunLabel(
  entry: TimelineSearchEntry,
  allBanners: readonly TimelineSearchEntry[],
  primaryServantId?: number,
  hasMore = false,
): string | null {
  if (entry.kind !== "BANNER" || !primaryServantId) return null;
  if (isPaidBannerFormat(entry.format)) return null;
  const entryStartMs = entry.startsAt.getTime();
  let earliestNextMs: number | null = null;
  for (const candidate of allBanners) {
    if (candidate.key === entry.key) continue;
    if (isPaidBannerFormat(candidate.format)) continue;
    const candidateMs = candidate.startsAt.getTime();
    if (candidateMs <= entryStartMs + 24 * 60 * 60 * 1000) continue;
    if (!candidate.servants.some((s) => s.id === primaryServantId)) continue;
    if (earliestNextMs === null || candidateMs < earliestNextMs) {
      earliestNextMs = candidateMs;
    }
  }
  if (earliestNextMs === null) {
    return hasMore ? null : "No known rerun in 2y";
  }
  const months = Math.max(
    1,
    Math.round((earliestNextMs - entryStartMs) / (30 * 24 * 60 * 60 * 1000)),
  );
  return `Next rerun: ~${months} mo`;
}

type MatchedServantSummary = {
  servant: TimelineSearchEntry["servants"][number];
  count: number;
  firstIndex: number;
  nextFreeSqBanner: TimelineSearchEntry | null;
  hasPaidBanner: boolean;
};

function collectMatchedServants(
  results: readonly TimelineSearchEntry[],
  query: string,
  scheduleStartDay: string,
  timeZone: string,
): MatchedServantSummary[] {
  const byId = new Map<number, MatchedServantSummary>();
  let order = 0;

  for (const entry of results) {
    const isBanner = entry.kind === "BANNER";
    const isPaid = isBanner && isPaidBannerFormat(entry.format);
    const ended = Boolean(
      entry.endsAt &&
      calendarDayKey(
        entry.endsAt,
        entry.endsAtPrecision ?? "DATE_ONLY",
        timeZone,
      ) < scheduleStartDay,
    );

    for (const servant of entry.servants) {
      if (!servantMatchesSearch(servant, query)) continue;
      let existing = byId.get(servant.id);
      if (!existing) {
        existing = {
          servant,
          count: 0,
          firstIndex: order++,
          nextFreeSqBanner: null,
          hasPaidBanner: false,
        };
        byId.set(servant.id, existing);
      } else {
        // Fill in optional metadata if an earlier hit omitted it.
        if (existing.servant.rarity == null && servant.rarity != null) {
          existing.servant = { ...existing.servant, rarity: servant.rarity };
        }
        if (
          existing.servant.atlasNaAvailable === undefined &&
          servant.atlasNaAvailable !== undefined
        ) {
          existing.servant = {
            ...existing.servant,
            atlasNaAvailable: servant.atlasNaAvailable,
          };
        }
      }
      existing.count += 1;
      if (isBanner && !ended) {
        if (isPaid) {
          existing.hasPaidBanner = true;
        } else if (
          !existing.nextFreeSqBanner ||
          entry.startsAt.getTime() <
            existing.nextFreeSqBanner.startsAt.getTime()
        ) {
          existing.nextFreeSqBanner = entry;
        }
      }
    }
  }

  return [...byId.values()].sort(
    (a, b) => b.count - a.count || a.firstIndex - b.firstIndex,
  );
}

function MatchedServantCards({
  servants,
  now,
  timeZone,
}: {
  servants: readonly MatchedServantSummary[];
  now: Date;
  timeZone: string;
}) {
  return (
    <section
      className="timeline-matched-servants"
      aria-label={
        servants.length === 1 ? "Matched servant" : "Matched servants"
      }
    >
      {servants.map(({ servant, nextFreeSqBanner, hasPaidBanner }) => {
        const classLabel = normaliseServantClassName(servant.className);
        const atlasUrl = servantAtlasUrl({
          id: servant.id,
          atlasNaAvailable: servant.atlasNaAvailable,
        });
        const availability = nextFreeSqBanner
          ? formatSearchAvailabilityInfo(nextFreeSqBanner, now, timeZone)
          : null;
        return (
          <div key={servant.id} className="timeline-matched-servant-card">
            <div className="timeline-matched-servant-top">
              <ServantThumbnail
                url={servant.thumbnailUrl}
                name={servant.name}
                size={48}
              />
              <div className="timeline-matched-servant-info">
                <div className="timeline-matched-servant-title-row">
                  <strong className="timeline-matched-servant-name">
                    {servant.name}
                  </strong>
                  <span className="sheet-pill">
                    {servant.rarity ? `${servant.rarity}★ ` : ""}
                    {classLabel}
                  </span>
                </div>
                <p className="timeline-matched-servant-meta">
                  {nextFreeSqBanner && availability ? (
                    <>
                      Next banner:{" "}
                      {formatScheduleDate(
                        nextFreeSqBanner.startsAt,
                        nextFreeSqBanner.startsAtPrecision,
                        timeZone,
                      )}{" "}
                      · {availability.label}
                    </>
                  ) : hasPaidBanner ? (
                    "Paid SQ only in next 2y"
                  ) : (
                    "No upcoming banners in next 2y"
                  )}
                </p>
              </div>
            </div>
            <div className="timeline-matched-servant-actions">
              <Link
                className="timeline-matched-servant-action"
                href={servantPath(servant.id, servant.name)}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open banners ↗
              </Link>
              <ServantShareButton
                servantId={servant.id}
                servantName={servant.name}
                variant="pill"
                label="Share"
              />
              <a
                className="timeline-matched-servant-action"
                href={atlasUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${servant.name} - Atlas Academy Servant Page (opens in a new tab)`}
              >
                Atlas ↗
              </a>
            </div>
          </div>
        );
      })}
    </section>
  );
}

export function TimelineSearchResult({
  entry,
  query,
  timeZone,
  disabled,
  opening = false,
  failed = false,
  now,
  expanded,
  onExpandedChange,
  onSelect,
  onPlan,
  wishlistTier,
  onToggleWishlist,
  pullEstimate,
  rerunLabel,
  showServantShare = true,
}: {
  entry: TimelineSearchEntry;
  query: string;
  timeZone: string;
  disabled: boolean;
  pullEstimate?: string;
  rerunLabel?: string | null;
  opening?: boolean;
  failed?: boolean;
  now: Date;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onSelect: () => void;
  onPlan?: (servantId?: number) => void;
  wishlistTier?: WishlistTier | null;
  onToggleWishlist?: () => void;
  showServantShare?: boolean;
}) {
  const matching = entry.servants.filter((servant) =>
    servantMatchesSearch(servant, query),
  );
  const matchingIds = new Set(matching.map((servant) => servant.id));
  const isPaid = entry.kind === "BANNER" && isPaidBannerFormat(entry.format);
  const matchedPaidPools =
    isPaid && matching.length > 0 && entry.paidPools?.length
      ? entry.paidPools.filter((pool) =>
          pool.servantIds.some((id) => matchingIds.has(id)),
        )
      : [];
  const matchedPaidPoolServantIds =
    matchedPaidPools.length > 0
      ? new Set(matchedPaidPools.flatMap((pool) => pool.servantIds))
      : null;
  const others = entry.servants.filter(
    (servant) =>
      !matchingIds.has(servant.id) &&
      (!matchedPaidPoolServantIds || matchedPaidPoolServantIds.has(servant.id)),
  );
  const preview = matching.length
    ? matching
    : others.slice(0, timelineLayout.servantSearchPreviewCount);
  const remaining = matching.length ? others : others.slice(preview.length);
  const primaryServantId = matching[0]?.id ?? entry.servants[0]?.id;
  const availability = formatSearchAvailabilityInfo(entry, now, timeZone);
  const paidSearchSummary = (() => {
    if (!isPaid) return null;
    const cost = entry.paidSqCost ?? defaultPaidSqCost(entry.format) ?? 15;
    const costLabel =
      entry.paidMaxSummons && entry.paidMaxSummons > 1
        ? `Paid SQ (${cost} × ${entry.paidMaxSummons})`
        : `Paid SQ (${cost})`;
    const pools = entry.paidPools ?? [];
    const matchedPool =
      primaryServantId !== undefined
        ? pools.find((pool) => pool.servantIds.includes(primaryServantId))
        : undefined;
    if (entry.format === "DESTINY_ORDER") {
      const k = pools.length;
      const odds = k > 0 ? formatPoolOddsPercent(k) : null;
      if (matchedPool && k > 0) {
        return `${costLabel} · ${matchedPool.label} slot (1 in ${k} · ${odds})`;
      }
      return k > 0
        ? `${costLabel} · Pick ${k} SSRs (${odds} each)`
        : `${costLabel} · Destiny Order`;
    }
    if (matchedPool) {
      const n = matchedPool.servantIds.length;
      return `${costLabel} · ${matchedPool.label} (1 in ${n} · ${formatPoolOddsPercent(n)})`;
    }
    return pools.length > 0
      ? `${costLabel} · ${pools.length} ${pools.length === 1 ? "pool" : "pools"}`
      : `${costLabel} · Lucky Bag`;
  })();
  return (
    <li className="timeline-search-result-row">
      <button
        type="button"
        className="timeline-search-result"
        disabled={disabled}
        data-opening={opening ? "true" : undefined}
        aria-busy={opening || undefined}
        onClick={onSelect}
      >
        <span className="timeline-search-card-header">
          <strong className="timeline-search-result-title">
            {entry.name}
            {hasJapaneseScheduleTitle(entry.name) ? (
              <>
                {" "}
                <span className="timeline-jp-title" title="Japanese title">
                  JP
                </span>
              </>
            ) : null}
          </strong>
          <span
            className="sheet-pill timeline-search-result-status"
            data-tone={entry.status === "OFFICIAL" ? "positive" : undefined}
            data-status={entry.status}
          >
            {statuses[entry.status]}
          </span>
        </span>
        <span className="timeline-search-result-meta">
          <strong
            className="timeline-availability-chip timeline-search-availability"
            data-state={availability.state}
          >
            {availability.label}
          </strong>
          {formatScheduleDate(
            entry.startsAt,
            entry.startsAtPrecision,
            timeZone,
          )}
          {entry.endsAt
            ? ` – ${formatScheduleDate(entry.endsAt, entry.endsAtPrecision, timeZone)}`
            : ""}
        </span>
        {paidSearchSummary ? (
          <span className="timeline-pull-estimate paid-search-summary">
            <strong>{paidSearchSummary}</strong>
          </span>
        ) : pullEstimate ? (
          <span className="timeline-pull-estimate">
            <PullEstimateFormatted text={pullEstimate} />
          </span>
        ) : null}
        {preview.length ? (
          <SearchServants servants={preview} matching={matching.length > 0} />
        ) : null}
      </button>
      {(entry.kind === "BANNER" &&
        (rerunLabel || onPlan || isPaid || onToggleWishlist)) ||
      (showServantShare && matching.length > 0) ? (
        <div className="timeline-search-card-footer">
          {rerunLabel && !isPaid ? (
            <span className="timeline-rerun-pill">{rerunLabel}</span>
          ) : isPaid ? (
            <span className="sheet-pill" data-tone="warning">
              Paid SQ
            </span>
          ) : (
            <span />
          )}
          <div className="timeline-search-card-actions">
            {showServantShare && matching[0] ? (
              <ServantShareButton
                servantId={matching[0].id}
                servantName={matching[0].name}
                variant="icon"
              />
            ) : null}
            {entry.kind === "BANNER" && onToggleWishlist ? (
              <button
                type="button"
                className="timeline-tonal-button timeline-search-plan-button"
                aria-pressed={Boolean(wishlistTier)}
                aria-label={
                  wishlistTier
                    ? `Remove ${entry.name} from wishlist`
                    : `Add ${entry.name} to wishlist`
                }
                onClick={onToggleWishlist}
              >
                {wishlistTier ? "★ Wishlisted" : "☆ Wishlist"}
              </button>
            ) : null}
            {entry.kind === "BANNER" && isPaid ? (
              <button
                type="button"
                className="timeline-tonal-button timeline-search-plan-button"
                disabled={disabled}
                onClick={onSelect}
                aria-label={`View ${entry.format === "DESTINY_ORDER" ? "slots" : "pool"} for ${entry.name}`}
              >
                {entry.format === "DESTINY_ORDER" ? "View slots" : "View pool"}
              </button>
            ) : entry.kind === "BANNER" && onPlan ? (
              <button
                type="button"
                className="timeline-primary-button timeline-search-plan-button"
                disabled={disabled}
                onClick={() => onPlan(primaryServantId)}
                aria-label={`Plan summons on ${entry.name}`}
              >
                Plan
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {opening ? (
        <p className="timeline-search-row-message" role="status">
          Opening {entry.kind === "BANNER" ? "campaign" : "event"}…
        </p>
      ) : null}
      {failed ? (
        <p className="timeline-search-row-message" role="alert">
          Could not open this result. Select it again to retry.
        </p>
      ) : null}
      {remaining.length ? (
        <details
          className="timeline-search-other-servants"
          open={expanded}
          onToggle={(event) => {
            if (event.currentTarget.open !== expanded)
              onExpandedChange(event.currentTarget.open);
          }}
        >
          <summary>
            {expanded ? "Hide" : "Show"} {remaining.length} other{" "}
            {remaining.length === 1 ? "servant" : "servants"}
          </summary>
          {expanded ? <SearchServants servants={remaining} /> : null}
        </details>
      ) : null}
    </li>
  );
}

export function TimelineSearchDetails({
  scheduleStartDay,
  timeZone,
  onSelect,
  onPlan,
  wishlist,
  onSetWishlistTier,
  onBack,
  onClose,
  state,
  onStateChange,
  scrollPosition,
  pullEstimateForEntry,
}: {
  scheduleStartDay: string;
  timeZone: string;
  onSelect: (entry: TimelineSearchEntry) => Promise<void>;
  onPlan?: (entry: TimelineSearchEntry, servantId?: number) => Promise<void>;
  wishlist?: readonly WishlistItem[];
  onSetWishlistTier?: (
    item: Omit<WishlistItem, "tier">,
    tier: WishlistTier | null,
  ) => void;
  onBack?: () => void;
  onClose: () => void;
  state: TimelineSearchState;
  onStateChange: Dispatch<SetStateAction<TimelineSearchState>>;
  scrollPosition: RefObject<number>;
  pullEstimateForEntry?: (entry: TimelineSearchEntry) => string | undefined;
}) {
  const query = state.query;
  const [debounced, setDebounced] = useState(query.trim());
  const [selecting, setSelecting] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(new Date()),
      timelineSearchLimits.availabilityRefreshMs,
    );
    return () => window.clearInterval(timer);
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoredScroll = useRef(false);
  useEffect(() => {
    // Run after the shared details layer focuses its close button.
    let secondFrame = 0;
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() =>
        inputRef.current?.focus({ preventScroll: true }),
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(secondFrame);
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebounced(query.trim()),
      timelineSearchLimits.debounceMs,
    );
    return () => window.clearTimeout(timer);
  }, [query]);
  const enabled =
    debounced.length >= timelineSearchLimits.minimumQueryCharacters;
  const search = api.timeline.search.useQuery(
    { scheduleStartDay, query: debounced },
    { enabled, refetchOnWindowFocus: false },
  );
  const current = query.trim() === debounced;
  const matchedServants = useMemo(() => {
    if (!enabled || !current || !search.data?.results.length) return [];
    return collectMatchedServants(
      search.data.results,
      debounced,
      scheduleStartDay,
      timeZone,
    );
  }, [current, debounced, enabled, scheduleStartDay, search.data, timeZone]);
  const showMatchedServantCard =
    matchedServants.length >= 1 && matchedServants.length <= 3;
  const wishlistByKey = useMemo(
    () => new Map((wishlist ?? []).map((item) => [item.key, item.tier])),
    [wishlist],
  );
  useLayoutEffect(() => {
    if (restoredScroll.current || !current || (enabled && !search.data)) return;
    if (panelRef.current) panelRef.current.scrollTop = scrollPosition.current;
    restoredScroll.current = true;
  }, [current, enabled, search.data, scrollPosition]);
  async function select(entry: TimelineSearchEntry) {
    if (selecting) return;
    const resultKey = entry.resultKey ?? entry.key;
    setSelecting(resultKey);
    setSelectionError(null);
    try {
      await onSelect(entry);
    } catch {
      setSelectionError(resultKey);
    } finally {
      setSelecting(null);
    }
  }
  async function plan(entry: TimelineSearchEntry, servantId?: number) {
    if (!onPlan || selecting) return;
    const resultKey = entry.resultKey ?? entry.key;
    setSelecting(resultKey);
    setSelectionError(null);
    try {
      await onPlan(entry, servantId);
    } catch {
      setSelectionError(resultKey);
    } finally {
      setSelecting(null);
    }
  }
  return (
    <TimelinePanel
      className="timeline-search-details"
      aria-label="Search timeline"
    >
      <div className="timeline-search-controls">
        <TimelinePanelHeader
          title="Search"
          headingId="timeline-search-heading"
          back={onBack ? { label: "Back", onClick: onBack } : undefined}
          onClose={onClose}
        />
        <label
          className="timeline-search-field"
          htmlFor="timeline-search-input"
        >
          <span>Servant, banner or event name</span>
          <input
            ref={inputRef}
            id="timeline-search-input"
            type="search"
            value={query}
            placeholder="Search servants, events, or banners…"
            maxLength={timelineSearchLimits.maximumQueryCharacters}
            autoComplete="off"
            onChange={(event) => {
              scrollPosition.current = 0;
              if (panelRef.current) panelRef.current.scrollTop = 0;
              setSelectionError(null);
              onStateChange({ query: event.target.value, expanded: [] });
            }}
            aria-describedby="timeline-search-status"
          />
        </label>
        <p
          id="timeline-search-status"
          className="timeline-search-status"
          role="status"
        >
          {query.trim().length < timelineSearchLimits.minimumQueryCharacters
            ? "Enter at least two characters."
            : !current || !enabled
              ? "Searching…"
              : search.isError
                ? search.data
                  ? "Results could not refresh. Showing the last results."
                  : "Search could not load. Try again."
                : search.isFetching
                  ? search.data
                    ? "Updating results…"
                    : "Searching…"
                  : search.data?.results.length
                    ? `${search.data.results.length} results${search.data.hasMore ? ". Refine your search to see more." : "."}`
                    : "No matching banners or events. Try a servant name or a shorter title."}
        </p>
        {enabled && current && search.isError ? (
          <button
            type="button"
            className="timeline-tonal-button"
            onClick={() => void search.refetch()}
          >
            Retry search
          </button>
        ) : null}
      </div>
      <div
        className="timeline-search-results"
        ref={panelRef}
        onScroll={(event) => {
          if (restoredScroll.current)
            scrollPosition.current = event.currentTarget.scrollTop;
        }}
      >
        {showMatchedServantCard ? (
          <MatchedServantCards
            servants={matchedServants}
            now={now}
            timeZone={timeZone}
          />
        ) : null}
        {enabled && current && search.data
          ? (["BANNER", "EVENT"] as const).map((kind) => {
              const entries = search.data.results.filter(
                (entry) => entry.kind === kind,
              );
              return entries.length ? (
                <section
                  key={kind}
                  className="timeline-search-group"
                  aria-label={kind === "BANNER" ? "Banners" : "Events"}
                >
                  <h3>{kind === "BANNER" ? "Banners" : "Events"}</h3>
                  <ul>
                    {entries.map((entry) => {
                      const resultKey = entry.resultKey ?? entry.key;
                      const matchedServant = entry.servants.find((servant) =>
                        servantMatchesSearch(servant, debounced),
                      );
                      const rerunLabel =
                        kind === "BANNER" && matchedServant
                          ? computeRerunLabel(
                              entry,
                              entries,
                              matchedServant.id,
                              search.data.hasMore,
                            )
                          : null;
                      const ended = Boolean(
                        entry.endsAt &&
                        calendarDayKey(
                          entry.endsAt,
                          entry.endsAtPrecision ?? "DATE_ONLY",
                          timeZone,
                        ) < scheduleStartDay,
                      );
                      return (
                        <TimelineSearchResult
                          key={resultKey}
                          entry={entry}
                          query={debounced}
                          timeZone={timeZone}
                          disabled={selecting !== null}
                          opening={selecting === resultKey}
                          failed={selectionError === resultKey}
                          now={now}
                          pullEstimate={
                            entry.kind === "BANNER"
                              ? pullEstimateForEntry?.(entry)
                              : undefined
                          }
                          rerunLabel={rerunLabel}
                          showServantShare={!showMatchedServantCard}
                          expanded={state.expanded.includes(resultKey)}
                          onExpandedChange={(expanded) =>
                            onStateChange((current) => ({
                              ...current,
                              expanded: expanded
                                ? [...new Set([...current.expanded, resultKey])]
                                : current.expanded.filter(
                                    (key) => key !== resultKey,
                                  ),
                            }))
                          }
                          onSelect={() => void select(entry)}
                          onPlan={
                            kind === "BANNER" && onPlan && !ended
                              ? (servantId) => void plan(entry, servantId)
                              : undefined
                          }
                          wishlistTier={
                            wishlistByKey.get(entry.wishlistKey ?? entry.key) ??
                            null
                          }
                          onToggleWishlist={
                            kind === "BANNER" && onSetWishlistTier
                              ? () => {
                                  const wishlistKey =
                                    entry.wishlistKey ?? entry.key;
                                  onSetWishlistTier(
                                    {
                                      key: wishlistKey,
                                      name: entry.name,
                                      startsAtIso: entry.startsAt.toISOString(),
                                      servantName:
                                        matchedServant?.name ??
                                        entry.servants[0]?.name,
                                    },
                                    wishlistByKey.has(wishlistKey)
                                      ? null
                                      : "MUST_PULL",
                                  );
                                }
                              : undefined
                          }
                        />
                      );
                    })}
                  </ul>
                </section>
              ) : null;
            })
          : null}
      </div>
    </TimelinePanel>
  );
}
