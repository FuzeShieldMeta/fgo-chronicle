"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { useServantLinkPreference } from "~/app/_components/servant-link-preference-provider";
import { handleSearchInputEscape } from "~/app/_lib/use-search-shortcut";
import {
  normaliseServantClassName,
  servantExternalLink,
  sortFeaturedServants,
} from "~/shared/featured-servants";
import { officialNaNoticeUrl } from "~/shared/fandom-wiki.mjs";
import { servantPath } from "~/shared/servant-slug";
import {
  matchServantSearch,
  matchTextSearch,
  parseSearchQuery,
  searchMatchTier,
  servantSearchQuery,
  timelineSearchLimits,
} from "~/shared/timeline-search";
import type {
  CampaignEntry,
  CampaignPickup,
  CampaignAvailabilityPreview,
  AvailabilityAction,
} from "../_lib/banner-campaign";
import {
  scheduleStatusNames as statusNames,
  formatScheduleDate,
  formatScheduleDayAvailability,
  formatScheduleDayRange,
} from "../_lib/schedule-date";
import { pickupPlanningDay } from "../_lib/banner-campaign";
import { ServantThumbnail } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import { ExternalReferenceLinks } from "./external-reference-links";
import { TimelinePanel } from "./timeline-panel";
import { TimelinePanelHeader } from "./timeline-panel-header";
import { PullEstimateFormatted } from "./timeline-pull-forecast";
import { servantThumbnailSizes } from "../_lib/timeline-layout-config";
import { getScheduleBadges } from "../_lib/schedule-badges";
import type { WishlistTier } from "../_lib/wishlist";

function CampaignFacts({
  entry,
  timeZone,
}: {
  entry: Pick<
    CampaignPickup,
    "status" | "startsAt" | "startsAtPrecision" | "endsAt" | "endsAtPrecision"
  > & { mixedStatus?: boolean };
  timeZone: string;
}) {
  return (
    <dl className="timeline-detail-facts timeline-entry-facts">
      {entry.mixedStatus ? (
        <div>
          <dt>Status</dt>
          <dd>Varies by pickup</dd>
        </div>
      ) : null}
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
  );
}

export const BannerCampaignDetails = memo(function BannerCampaignDetails({
  entry,
  timeZone,
  searchQuery,
  pullEstimate,
  pullEstimateForPickup,
  onPlan,
  onClose,
  onBack,
  selectedKey,
  today,
  endDay,
  onPreview,
  wishlistTier,
  onSetWishlistTier,
  onSearchServant,
  plannedBannerKeys,
}: {
  entry: CampaignEntry & { kind: "BANNER" };
  timeZone: string;
  searchQuery?: string;
  pullEstimate?: string;
  pullEstimateForPickup?: (pickup: CampaignPickup) => string | undefined;
  onPlan: (pickup: CampaignPickup, servantId?: number) => Promise<boolean>;
  onClose: () => void;
  onBack?: () => void;
  selectedKey: string | null;
  today: string;
  endDay: string;
  onPreview?: (preview: CampaignAvailabilityPreview | null) => void;
  wishlistTier?: WishlistTier | null;
  onSetWishlistTier?: (tier: WishlistTier | null) => void;
  onSearchServant?: (query: string) => void;
  plannedBannerKeys?: ReadonlySet<string>;
}) {
  const { formatServantName } = useCommunitySpellings();
  const { preference: servantLinkPreference } = useServantLinkPreference();
  const [servantFilter, setServantFilter] = useState(searchQuery?.trim() ?? "");
  const filterInputRef = useRef<HTMLInputElement>(null);
  const selectedPickupRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    setServantFilter(searchQuery?.trim() ?? "");
  }, [entry.key, searchQuery]);

  useEffect(() => {
    const pickup = selectedPickupRef.current;
    pickup?.focus({ preventScroll: true });
    pickup?.scrollIntoView?.({ block: "nearest" });
  }, [selectedKey]);

  const [opening, setOpening] = useState(false);
  const [planError, setPlanError] = useState(false);
  const pickups = useMemo(
    () => (entry.pickups?.length ? entry.pickups : [entry]),
    [entry],
  );
  const sortedServantsByPickupId = useMemo(
    () =>
      new Map(
        pickups.map((pickup) => [
          pickup.id,
          pickup.featuredServants?.length
            ? sortFeaturedServants(pickup.featuredServants)
            : [],
        ]),
      ),
    [pickups],
  );
  const showScheduleFilter = pickups.length > 1;
  const campaignAvailability = useMemo(
    () => formatScheduleDayAvailability(entry, today, timeZone),
    [entry, today, timeZone],
  );
  const badges = useMemo(() => getScheduleBadges(entry), [entry]);

  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const pinnedRef = useRef<string | null>(null);
  const focusedRef = useRef<string | null>(null);
  const hoveredRef = useRef<string | null>(null);
  const lastPreviewSignatureRef = useRef("");

  const emitPreview = useCallback(
    (
      nextPinned: string | null,
      nextFocused: string | null,
      nextHovered: string | null,
    ) => {
      const nextActive = nextPinned ?? nextFocused ?? nextHovered;
      const pickupKeys = nextActive ? [nextActive] : [];
      const signature = nextActive ? `${entry.key}:${nextActive}` : "";
      if (signature === lastPreviewSignatureRef.current) return;
      lastPreviewSignatureRef.current = signature;
      onPreview?.(nextActive ? { campaignKey: entry.key, pickupKeys } : null);
    },
    [entry.key, onPreview],
  );

  const clearPreview = useCallback(() => {
    pinnedRef.current = null;
    focusedRef.current = null;
    hoveredRef.current = null;
    setPinnedKey(null);
    emitPreview(null, null, null);
  }, [emitPreview]);

  const changePreview = useCallback(
    (pickupKey: string, action: AvailabilityAction) => {
      if (action === "hover") {
        hoveredRef.current = pickupKey;
      } else if (action === "leave") {
        hoveredRef.current = null;
      } else if (action === "focus") {
        focusedRef.current = pickupKey;
      } else if (action === "blur") {
        focusedRef.current = null;
      } else if (pinnedRef.current === pickupKey) {
        clearPreview();
        return;
      } else {
        pinnedRef.current = pickupKey;
        focusedRef.current = null;
        hoveredRef.current = null;
        setPinnedKey(pickupKey);
      }
      emitPreview(pinnedRef.current, focusedRef.current, hoveredRef.current);
    },
    [clearPreview, emitPreview],
  );

  useEffect(
    () => () => {
      lastPreviewSignatureRef.current = "";
      onPreview?.(null);
    },
    [onPreview],
  );

  const canPlan = useCallback(
    (pickup: CampaignPickup) =>
      pickupPlanningDay(pickup, today, endDay, timeZone) !== null,
    [today, endDay, timeZone],
  );

  const openPlan = useCallback(
    async (pickup: CampaignPickup, id?: number) => {
      if (opening) return;
      setOpening(true);
      setPlanError(false);
      try {
        if (!(await onPlan(pickup, id))) setPlanError(true);
      } catch {
        setPlanError(true);
      } finally {
        setOpening(false);
      }
    },
    [onPlan, opening],
  );

  const parsedFilter = useMemo(
    () =>
      parseSearchQuery(servantFilter, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [servantFilter],
  );
  const { shownPickups, pickupMatchInfo } = useMemo(() => {
    const matchInfo = new Map<
      string,
      {
        matchedIds: ReadonlySet<number>;
        targetServantId: number | undefined;
      }
    >();
    const filteredPickups: CampaignPickup[] = [];

    for (const pickup of pickups) {
      const sortedServants = sortedServantsByPickupId.get(pickup.id) ?? [];
      if (!parsedFilter) {
        matchInfo.set(pickup.id, {
          matchedIds: new Set<number>(),
          targetServantId: sortedServants[0]?.id,
        });
        filteredPickups.push(pickup);
        continue;
      }

      const titleMatches =
        matchTextSearch(pickup.name, parsedFilter) !== searchMatchTier.none;
      const matchedIds = new Set<number>();
      let bestMatchedServantId: number | undefined;
      let bestMatchedTier: number = searchMatchTier.unranked;

      for (const servant of sortedServants) {
        const tier = matchServantSearch(
          {
            ...servant,
            className: normaliseServantClassName(servant.className),
          },
          parsedFilter,
        );
        if (tier !== searchMatchTier.none) {
          matchedIds.add(servant.id);
          if (tier < bestMatchedTier) {
            bestMatchedTier = tier;
            bestMatchedServantId = servant.id;
          }
        }
      }

      if (!showScheduleFilter || titleMatches || matchedIds.size > 0) {
        matchInfo.set(pickup.id, {
          matchedIds,
          targetServantId: bestMatchedServantId ?? sortedServants[0]?.id,
        });
        filteredPickups.push(pickup);
      }
    }

    return { shownPickups: filteredPickups, pickupMatchInfo: matchInfo };
  }, [parsedFilter, pickups, showScheduleFilter, sortedServantsByPickupId]);

  useEffect(() => {
    const activeKey =
      pinnedRef.current ?? focusedRef.current ?? hoveredRef.current;
    if (activeKey && !shownPickups.some((pickup) => pickup.key === activeKey)) {
      clearPreview();
    }
  }, [clearPreview, shownPickups]);

  const resolvedWikiUrl = entry.wikiUrl;
  const resolvedOfficialSourceUrl = useMemo(() => {
    const candidateFor = (item: {
      sourceUrl?: string | null;
      globalSourceUrl?: unknown;
    }) =>
      (typeof item.globalSourceUrl === "string"
        ? item.globalSourceUrl
        : null) ?? item.sourceUrl;

    const entryCandidate = candidateFor(entry);
    if (officialNaNoticeUrl(entryCandidate)) return entryCandidate;
    for (const pickup of pickups) {
      const candidate = candidateFor(pickup);
      if (officialNaNoticeUrl(candidate)) return candidate;
    }
    return null;
  }, [entry, pickups]);

  const uniqueSources = useMemo(() => {
    const seen = new Set<string>();
    const links: { url: string; label: string }[] = [];
    for (const pickup of pickups) {
      if (
        !pickup.sourceUrl ||
        seen.has(pickup.sourceUrl) ||
        pickup.sourceUrl === resolvedWikiUrl
      )
        continue;
      seen.add(pickup.sourceUrl);
      links.push({
        url: pickup.sourceUrl,
        label:
          pickups.length === 1
            ? "Official notice"
            : pickup.name.startsWith(`${entry.name}: `)
              ? pickup.name.slice(entry.name.length + 2)
              : pickup.name,
      });
    }
    return links;
  }, [entry.name, pickups, resolvedWikiUrl]);

  return (
    <TimelinePanel
      aria-labelledby="timeline-details-heading"
      onKeyDown={(event) => {
        if (event.key === "Escape" && pinnedRef.current) {
          event.preventDefault();
          event.stopPropagation();
          clearPreview();
        }
      }}
    >
      <TimelinePanelHeader
        title={entry.name}
        headingId="timeline-details-heading"
        eyebrow="Summoning campaign"
        className="timeline-entry-header"
        onClose={onClose}
        back={
          onBack ? { label: "Back to results", onClick: onBack } : undefined
        }
      />
      <div className="timeline-campaign-meta-bar">
        <div className="timeline-campaign-meta-badges">
          {!entry.mixedStatus ? (
            <span className="timeline-status-chip" data-status={entry.status}>
              {statusNames[entry.status]}
            </span>
          ) : null}
          <span
            className="timeline-availability-chip"
            data-state={campaignAvailability.state}
          >
            {campaignAvailability.label}
          </span>
          {badges.map((badge) => (
            <span
              key={badge}
              className="timeline-schedule-badge"
              data-badge={badge}
            >
              {badge}
            </span>
          ))}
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
      <CampaignFacts entry={entry} timeZone={timeZone} />
      {pullEstimate ? (
        <p className="timeline-pull-estimate">
          <PullEstimateFormatted text={pullEstimate} />
        </p>
      ) : null}
      <ExternalReferenceLinks
        name={entry.name}
        status={entry.status}
        wikiUrl={resolvedWikiUrl}
        officialSourceUrl={resolvedOfficialSourceUrl}
      />
      {opening ? <p role="status">Opening plan…</p> : null}
      {planError ? (
        <p role="alert">Could not open the summon planner. Try again.</p>
      ) : null}

      <section className="timeline-detail-section">
        <div className="timeline-schedule-header">
          <h3>
            Pickup schedule ({shownPickups.length}
            {shownPickups.length !== pickups.length
              ? ` of ${pickups.length}`
              : ""}
            )
          </h3>
        </div>

        {showScheduleFilter ? (
          <div className="timeline-schedule-filter">
            <label className="timeline-schedule-filter-wrap">
              <span className="sr-only">Filter schedule by servant</span>
              <input
                ref={filterInputRef}
                type="search"
                value={servantFilter}
                placeholder="Filter schedule by servant…"
                maxLength={timelineSearchLimits.maximumQueryCharacters}
                onChange={(event) => setServantFilter(event.target.value)}
                onKeyDown={(event) =>
                  handleSearchInputEscape(event, servantFilter, () =>
                    setServantFilter(""),
                  )
                }
              />
              {servantFilter.length > 0 ? (
                <button
                  type="button"
                  className="timeline-schedule-filter-clear"
                  aria-label="Clear schedule filter"
                  onClick={() => {
                    setServantFilter("");
                    filterInputRef.current?.focus();
                  }}
                >
                  Clear
                </button>
              ) : null}
            </label>
          </div>
        ) : null}

        {shownPickups.length === 0 ? (
          <div
            className="timeline-details-message timeline-filter-empty"
            role="status"
          >
            <p>No pickup rotations match “{servantFilter}”.</p>
            <button
              type="button"
              className="timeline-tonal-button timeline-pickup-action-btn"
              onClick={() => {
                setServantFilter("");
                filterInputRef.current?.focus();
              }}
            >
              Clear filter
            </button>
          </div>
        ) : null}

        <ul className="timeline-campaign-pickups timeline-schedule-rows">
          {shownPickups.map((pickup) => {
            const title = pickup.name.startsWith(`${entry.name}: `)
              ? pickup.name.slice(entry.name.length + 2)
              : pickup.name;
            const sortedServants =
              sortedServantsByPickupId.get(pickup.id) ?? [];
            const repeatsRoster =
              title ===
                sortedServants.map((servant) => servant.name).join(" / ") ||
              title ===
                pickup.featuredServants
                  ?.map((servant) => servant.name)
                  .join(" / ");
            const rotationPulls = pullEstimateForPickup?.(pickup);
            const matchEntry = pickupMatchInfo.get(pickup.id);
            const matchedServantIds = matchEntry?.matchedIds;
            const targetServantId =
              matchEntry?.targetServantId ?? sortedServants[0]?.id;
            const pickupAvailability =
              pickups.length > 1
                ? formatScheduleDayAvailability(pickup, today, timeZone)
                : null;
            const isPickupPlanned = Boolean(
              (plannedBannerKeys?.has(pickup.key) ?? false) ||
              (plannedBannerKeys?.has(`banner:${pickup.id}`) ?? false),
            );

            return (
              <li
                key={pickup.id}
                className="timeline-pickup-row"
                onPointerEnter={
                  onPreview
                    ? (event) => {
                        if (event.pointerType !== "touch")
                          changePreview(pickup.key, "hover");
                      }
                    : undefined
                }
                onPointerLeave={
                  onPreview
                    ? () => changePreview(pickup.key, "leave")
                    : undefined
                }
                onFocus={
                  onPreview
                    ? () => changePreview(pickup.key, "focus")
                    : undefined
                }
                onBlur={
                  onPreview
                    ? (event) => {
                        if (!event.currentTarget.contains(event.relatedTarget))
                          changePreview(pickup.key, "blur");
                      }
                    : undefined
                }
                ref={selectedKey === pickup.key ? selectedPickupRef : undefined}
                tabIndex={-1}
                data-focused={selectedKey === pickup.key ? "true" : undefined}
              >
                <div className="timeline-pickup-row-top">
                  <div className="timeline-pickup-row-dates">
                    <strong
                      className="timeline-pickup-window"
                      title={`${formatScheduleDate(pickup.startsAt, pickup.startsAtPrecision, timeZone)} – ${formatScheduleDate(pickup.endsAt, pickup.endsAtPrecision, timeZone)}`}
                    >
                      {formatScheduleDayRange(pickup, timeZone)}
                    </strong>
                    {pickupAvailability ? (
                      <span
                        className="timeline-availability-chip"
                        data-state={pickupAvailability.state}
                      >
                        {pickupAvailability.label}
                      </span>
                    ) : null}
                    {entry.mixedStatus ? (
                      <span
                        className="timeline-status-chip"
                        data-status={pickup.status}
                      >
                        {statusNames[pickup.status]}
                      </span>
                    ) : null}
                    {isPickupPlanned ? (
                      <span className="sheet-pill" data-tone="positive">
                        Planned
                      </span>
                    ) : null}
                  </div>
                  <div className="timeline-pickup-row-actions">
                    {onPreview ? (
                      <button
                        type="button"
                        className="timeline-tonal-button timeline-pickup-action-btn"
                        aria-label={`Show pickup dates for ${pickup.name}`}
                        aria-pressed={pinnedKey === pickup.key}
                        onClick={() => changePreview(pickup.key, "pin")}
                      >
                        Dates
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="timeline-primary-button timeline-pickup-action-btn"
                      data-planned={isPickupPlanned ? "true" : undefined}
                      disabled={opening || !canPlan(pickup)}
                      onClick={() => void openPlan(pickup, targetServantId)}
                      aria-label={
                        isPickupPlanned
                          ? `Edit summon plan on ${pickup.name}`
                          : `Plan summons on ${pickup.name}`
                      }
                    >
                      {isPickupPlanned ? "Edit plan" : "Plan summons"}
                    </button>
                  </div>
                </div>

                {!repeatsRoster && title !== entry.name ? (
                  <h4 className="timeline-pickup-row-title">{title}</h4>
                ) : null}

                {pickup.wikiUrl && pickup.wikiUrl !== resolvedWikiUrl ? (
                  <ExternalReferenceLinks
                    name={pickup.name}
                    status={pickup.status}
                    wikiUrl={pickup.wikiUrl}
                  />
                ) : null}
                {sortedServants.length > 0 ? (
                  <ul className="timeline-pickup-servants">
                    {sortedServants.map((servant) => {
                      const displayName = formatServantName(servant.name);
                      const externalLink = servantExternalLink(
                        servant,
                        displayName,
                        servantLinkPreference,
                      );
                      const bannerPageHref = servantPath(
                        servant.id,
                        servant.name,
                      );
                      const identityContent = (
                        <>
                          <ServantThumbnail
                            url={servant.thumbnailUrl}
                            name={displayName}
                            size={servantThumbnailSizes.row}
                          />
                          <span className="timeline-pickup-servant-info">
                            <strong>{displayName}</strong>
                            <small>
                              {servant.rarity ? (
                                <span
                                  className="timeline-rarity-tag"
                                  data-rarity={servant.rarity}
                                >
                                  ★{servant.rarity}
                                </span>
                              ) : null}
                              <span>
                                {normaliseServantClassName(servant.className) ||
                                  "Unknown class"}
                              </span>
                            </small>
                          </span>
                        </>
                      );
                      return (
                        <li
                          key={servant.id}
                          className="timeline-pickup-servant"
                          data-matched={
                            matchedServantIds?.has(servant.id)
                              ? "true"
                              : undefined
                          }
                        >
                          {onSearchServant ? (
                            <button
                              type="button"
                              className="timeline-pickup-servant-link timeline-pickup-servant-button"
                              onClick={() =>
                                onSearchServant(servantSearchQuery(servant))
                              }
                              aria-label={`Search upcoming banners for ${displayName}`}
                            >
                              {identityContent}
                            </button>
                          ) : (
                            <Link
                              className="timeline-pickup-servant-link"
                              href={bannerPageHref}
                              aria-label={`${displayName}: upcoming NA banners`}
                            >
                              {identityContent}
                            </Link>
                          )}
                          <div className="timeline-pickup-servant-actions">
                            <ServantShareButton
                              servantId={servant.id}
                              servantName={servant.name}
                              displayName={displayName}
                              variant="pill"
                            />
                            <a
                              className="timeline-pickup-atlas-link"
                              href={externalLink.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={externalLink.ariaLabel}
                            >
                              {externalLink.label}{" "}
                              <span aria-hidden="true">↗</span>
                            </a>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}

                {rotationPulls ? (
                  <p className="timeline-pull-estimate timeline-pickup-pulls">
                    <PullEstimateFormatted text={rotationPulls} />
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>

      {uniqueSources.length > 0 ? (
        <section className="timeline-detail-section">
          <h3>Sources</h3>
          <ul className="timeline-source-links">
            {uniqueSources.map((source) => (
              <li key={source.url}>
                <a
                  className="timeline-pickup-source btn-external-quiet"
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {source.label} <span aria-hidden="true">↗</span>
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </TimelinePanel>
  );
});
