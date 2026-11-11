"use client";

import { useId, useMemo, useState } from "react";
import {
  sortFeaturedServants,
  servantAtlasUrl,
  type FeaturedServant,
} from "~/shared/featured-servants";
import { timelineLayout } from "../_lib/timeline-layout-config";
import { ServantIdentity } from "./servant-thumbnail";
import {
  normaliseSearchText,
  servantMatchesSearch,
} from "~/shared/timeline-search";

type Featured = {
  servant: FeaturedServant & { className: string };
  soloRateUp?: boolean;
};

export function FeaturedServantList({
  featured,
  searchQuery,
  onPlanSummons,
}: {
  featured: readonly Featured[];
  searchQuery?: string;
  onPlanSummons?: (servantId: number) => void;
}) {
  const filterId = useId();
  const [query, setQuery] = useState("");
  const [className, setClassName] = useState("");
  const [selectedRarity, setSelectedRarity] = useState("");
  const { allServants, classes, rarityOptions } = useMemo(() => {
    const allServants = sortFeaturedServants(
      featured.map(({ servant, soloRateUp }) => ({
        ...servant,
        soloRateUp,
        searchText: normaliseSearchText(`${servant.name} ${servant.className}`),
      })),
    );
    return {
      allServants,
      classes: [
        ...new Set(allServants.map((servant) => servant.className)),
      ].sort(),
      rarityOptions: [...new Set(allServants.map((servant) => servant.rarity))],
    };
  }, [featured]);
  const filterable =
    allServants.length >= timelineLayout.servantRosterFilterMinimum;
  const tokens = normaliseSearchText(query).split(/\s+/u).filter(Boolean);
  const servants = allServants.filter(
    (servant) =>
      (!className || servant.className === className) &&
      (!selectedRarity || String(servant.rarity) === selectedRarity) &&
      tokens.every((token) => servant.searchText.includes(token)),
  );
  const groups = new Map<number | null, typeof servants>();
  for (const servant of servants) {
    const group = groups.get(servant.rarity) ?? [];
    group.push(servant);
    groups.set(servant.rarity, group);
  }
  return (
    <div className="timeline-featured-servants">
      {filterable ? (
        <div className="timeline-roster-filters">
          <label htmlFor={`${filterId}-name`}>Find a servant</label>
          <input
            id={`${filterId}-name`}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="timeline-roster-filter-selects">
            <label>
              Class
              <select
                value={className}
                onChange={(event) => setClassName(event.target.value)}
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
                onChange={(event) => setSelectedRarity(event.target.value)}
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
            <span>
              {servants.length} of {allServants.length} servants
            </span>
            {query || className || selectedRarity ? (
              <button
                type="button"
                className="timeline-tonal-button"
                onClick={() => {
                  setQuery("");
                  setClassName("");
                  setSelectedRarity("");
                }}
              >
                Reset filters
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {servants.length === 0 ? <p>No servants match these filters.</p> : null}
      {[...groups].map(([rarity, servants]) => (
        <div key={rarity ?? "unknown"} className="timeline-servant-group">
          <h4>{rarity === null ? "Other Servants" : `${rarity}★ Servants`}</h4>
          <ul>
            {servants.map((servant) => (
              <li
                key={servant.id}
                data-plannable={onPlanSummons ? "true" : undefined}
              >
                <a
                  className="timeline-servant-link"
                  data-search-match={
                    searchQuery && servantMatchesSearch(servant, searchQuery)
                      ? "true"
                      : undefined
                  }
                  href={servantAtlasUrl(servant)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${servant.name} - Atlas Academy Servant Page (opens in a new tab)`}
                >
                  <ServantIdentity
                    name={servant.name}
                    className={servant.className}
                    thumbnailUrl={servant.thumbnailUrl}
                    size={timelineLayout.servantDetailsThumbnailSize}
                  />
                  {!onPlanSummons && servant.soloRateUp !== undefined ? (
                    <small className="timeline-servant-rate-up">
                      {servant.soloRateUp ? "Solo rate-up" : "Shared rate-up"}
                    </small>
                  ) : null}
                </a>
                {onPlanSummons ? (
                  <div className="timeline-servant-actions">
                    {servant.soloRateUp !== undefined ? (
                      <small className="timeline-servant-rate-up">
                        {servant.soloRateUp ? "Solo rate-up" : "Shared rate-up"}
                      </small>
                    ) : null}
                    <button
                      type="button"
                      className="timeline-tonal-button timeline-servant-plan-button"
                      aria-label={`Plan summons for ${servant.name} (${servant.className})`}
                      onClick={() => onPlanSummons(servant.id)}
                    >
                      <span className="timeline-servant-plan-label-full">
                        Plan summons
                      </span>
                      <span className="timeline-servant-plan-label-short">
                        Plan
                      </span>
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
