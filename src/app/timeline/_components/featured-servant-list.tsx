"use client";

import { memo, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import type { AvailabilityAction } from "../_lib/banner-campaign";
import {
  sortFeaturedServants,
  emptyServantRosterFilters,
  servantMatchesRosterFilters,
  type ServantRosterFilters,
  servantAtlasUrl,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { servantPath } from "~/shared/servant-slug";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { ServantIdentity } from "./servant-thumbnail";
import { ServantShareButton } from "./servant-share-button";
import {
  servantMatchesSearch,
  servantSearchQuery,
} from "~/shared/timeline-search";

type Featured = {
  servant: FeaturedServant & { className: string };
};

export const FeaturedServantList = memo(function FeaturedServantList({
  featured,
  showFilterControls = true,
  filterControl,
  canPlanServant,
  searchQuery,
  onPlanSummons,
  onAvailabilityChange,
  pinnedServantId,
  detailsByServant,
  onSearchServant,
}: {
  featured: readonly Featured[];
  showFilterControls?: boolean;
  filterControl?: {
    value: ServantRosterFilters;
    onChange: (filters: ServantRosterFilters) => void;
  };
  canPlanServant?: (id: number) => boolean;
  searchQuery?: string;
  onPlanSummons?: (servantId: number) => void;
  onAvailabilityChange?: (id: number, action: AvailabilityAction) => void;
  pinnedServantId?: number;
  detailsByServant?: ReadonlyMap<number, ReactNode>;
  onSearchServant?: (query: string) => void;
}) {
  const filterId = useId();
  const [localFilters, setLocalFilters] = useState(emptyServantRosterFilters);
  const selectedFilters = filterControl?.value ?? localFilters;
  const setFilters = filterControl?.onChange ?? setLocalFilters;
  const { query, className, rarity: selectedRarity } = selectedFilters;
  const { allServants, classes, rarityOptions } = useMemo(() => {
    const allServants = sortFeaturedServants(
      featured.map(({ servant }) => servant),
    );
    return {
      allServants,
      classes: [
        ...new Set(allServants.map((servant) => servant.className)),
      ].sort(),
      rarityOptions: [...new Set(allServants.map((servant) => servant.rarity))],
    };
  }, [featured]);
  const { servants, groups } = useMemo(() => {
    const filtered = allServants.filter((servant) =>
      servantMatchesRosterFilters(servant, selectedFilters),
    );
    const grouped = new Map<number | null, typeof filtered>();
    for (const servant of filtered) {
      const group = grouped.get(servant.rarity) ?? [];
      group.push(servant);
      grouped.set(servant.rarity, group);
    }
    return { servants: filtered, groups: grouped };
  }, [allServants, selectedFilters]);
  return (
    <div className="timeline-featured-servants">
      {showFilterControls ? (
        <div className="timeline-roster-filters">
          <label htmlFor={`${filterId}-name`}>Find a servant</label>
          <input
            id={`${filterId}-name`}
            type="search"
            value={query}
            placeholder="Filter by servant name…"
            onChange={(event) =>
              setFilters({ ...selectedFilters, query: event.target.value })
            }
          />
          <div className="timeline-roster-filter-selects">
            <label>
              Class
              <select
                value={className}
                onChange={(event) =>
                  setFilters({
                    ...selectedFilters,
                    className: event.target.value,
                  })
                }
              >
                <option value="">All classes</option>
                {classes.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Rarity
              <select
                value={selectedRarity}
                onChange={(event) =>
                  setFilters({ ...selectedFilters, rarity: event.target.value })
                }
              >
                <option value="">All rarities</option>
                {rarityOptions.map((rarity) => (
                  <option key={String(rarity)} value={String(rarity)}>
                    {rarity === null ? "Unknown" : `${rarity}★`}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="timeline-roster-filter-summary">
            <span role="status">
              {servants.length} of {allServants.length} servants
            </span>
            {query || className || selectedRarity ? (
              <button
                type="button"
                className="timeline-tonal-button"
                onClick={() => {
                  setFilters(emptyServantRosterFilters);
                }}
              >
                Reset filters
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {servants.length === 0 ? (
        <p>
          {allServants.length
            ? "No servants match these filters."
            : "No featured servants are recorded."}
        </p>
      ) : null}
      {[...groups].map(([rarity, servants]) => (
        <div key={rarity ?? "unknown"} className="timeline-servant-group">
          <h4>{rarity === null ? "Unknown rarity" : `${rarity}★ Servants`}</h4>
          <ul>
            {servants.map((servant) => (
              <li
                key={servant.id}
                onPointerEnter={
                  onAvailabilityChange
                    ? (event) => {
                        if (event.pointerType !== "touch")
                          onAvailabilityChange(servant.id, "hover");
                      }
                    : undefined
                }
                onPointerLeave={
                  onAvailabilityChange
                    ? () => onAvailabilityChange(servant.id, "leave")
                    : undefined
                }
                onFocus={
                  onAvailabilityChange
                    ? () => onAvailabilityChange(servant.id, "focus")
                    : undefined
                }
                onBlur={
                  onAvailabilityChange
                    ? (event) => {
                        if (!event.currentTarget.contains(event.relatedTarget))
                          onAvailabilityChange(servant.id, "blur");
                      }
                    : undefined
                }
                data-plannable={onPlanSummons ? "true" : undefined}
              >
                {onSearchServant ? (
                  <button
                    type="button"
                    className="timeline-servant-link timeline-servant-search-button"
                    data-search-match={
                      searchQuery && servantMatchesSearch(servant, searchQuery)
                        ? "true"
                        : undefined
                    }
                    onClick={() => onSearchServant(servantSearchQuery(servant))}
                    aria-label={`Search upcoming banners for ${servant.name}`}
                  >
                    <ServantIdentity
                      name={servant.name}
                      className={servant.className}
                      rarity={servant.rarity}
                      thumbnailUrl={servant.thumbnailUrl}
                      size={timelineLayout.servantDetailsThumbnailSize}
                    />
                  </button>
                ) : (
                  <Link
                    className="timeline-servant-link"
                    data-search-match={
                      searchQuery && servantMatchesSearch(servant, searchQuery)
                        ? "true"
                        : undefined
                    }
                    href={servantPath(servant.id, servant.name)}
                    aria-label={`${servant.name} — upcoming NA banners`}
                  >
                    <ServantIdentity
                      name={servant.name}
                      className={servant.className}
                      rarity={servant.rarity}
                      thumbnailUrl={servant.thumbnailUrl}
                      size={timelineLayout.servantDetailsThumbnailSize}
                    />
                  </Link>
                )}
                {detailsByServant?.get(servant.id) ? (
                  <div className="timeline-servant-schedule">
                    {detailsByServant.get(servant.id)}
                  </div>
                ) : null}
                <div className="timeline-servant-actions">
                  {onPlanSummons && onAvailabilityChange ? (
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-servant-action-button"
                      aria-label={`Show pickup dates for ${servant.name} (${servant.className})`}
                      aria-pressed={pinnedServantId === servant.id}
                      onClick={() => onAvailabilityChange(servant.id, "pin")}
                    >
                      Dates
                    </button>
                  ) : null}
                  {onPlanSummons ? (
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-servant-action-button timeline-servant-plan-button"
                      aria-label={`Plan summons for ${servant.name} (${servant.className})`}
                      disabled={
                        canPlanServant ? !canPlanServant(servant.id) : undefined
                      }
                      onClick={() => onPlanSummons(servant.id)}
                    >
                      Plan
                    </button>
                  ) : null}
                  <ServantShareButton
                    servantId={servant.id}
                    servantName={servant.name}
                    variant="icon"
                  />
                  <a
                    className="timeline-pickup-atlas-link"
                    href={servantAtlasUrl(servant)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${servant.name} - Atlas Academy Servant Page (opens in a new tab)`}
                  >
                    Atlas ↗
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
});
