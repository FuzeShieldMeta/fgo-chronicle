"use client";

import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import {
  handleSearchInputEscape,
  useSearchShortcut,
} from "~/app/_lib/use-search-shortcut";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import { servantThumbnailSizes } from "~/app/timeline/_lib/timeline-layout-config";
import {
  createMonthYearFormatter,
  formatMonthYearUtc,
  type SerialisedScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { servantPath } from "~/shared/servant-slug";
import { UNKNOWN_RARITY_RANK } from "~/shared/featured-servants";
import {
  matchServantSearch,
  parseSearchQuery,
  searchMatchTier,
  timelineSearchLimits,
} from "~/shared/timeline-search";
import {
  isStandardServantClass,
  servantClassLabels,
} from "~/shared/servant-class.mjs";
import { useBrowserTimeZone } from "../[slug]/_components/local-banner-date";

const pageSize = 24;

type DirectorySort = "date" | "name" | "rarity" | "banners" | "id-desc";

function isDirectorySort(value: string | null): value is DirectorySort {
  return (
    value === "date" ||
    value === "name" ||
    value === "rarity" ||
    value === "banners" ||
    value === "id-desc"
  );
}

type DirectoryRow = readonly [
  id: number,
  name: string,
  className: string,
  rarity: number | null,
  thumbnail: string | null,
  nextBannerDate: SerialisedScheduleTime | null,
  bannerIndex: number,
  standard: number,
  paid: number,
  live: boolean,
];

export function ServantDirectoryClient({
  servants,
  bannerNames,
  thumbnailBase = "",
}: {
  bannerNames: (string | null)[];
  thumbnailBase?: string;
  servants: DirectoryRow[];
}) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [className, setClassName] = useState("");
  const [rarity, setRarity] = useState("");
  const [upcoming, setUpcoming] = useState(true);
  const [includePaid, setIncludePaid] = useState(false);
  const [sort, setSort] = useState<DirectorySort>("date");
  const [limit, setLimit] = useState(pageSize);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useSearchShortcut(searchInputRef);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const cls = params.get("class");
    const rar = params.get("rarity");
    const up = params.get("upcoming");
    const paid = params.get("paid");
    const srt = params.get("sort");
    if (q) setQuery(q);
    if (cls) setClassName(cls);
    if (rar) setRarity(rar);
    if (up === "0") setUpcoming(false);
    if (paid === "1") setIncludePaid(true);
    if (isDirectorySort(srt)) setSort(srt);
    setHydratedFromUrl(true);
  }, []);
  useEffect(() => {
    if (!hydratedFromUrl) return;
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const setOrDelete = (key: string, value: string | null) => {
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      };
      setOrDelete("q", query.trim() || null);
      setOrDelete("class", className || null);
      setOrDelete("rarity", rarity || null);
      setOrDelete("upcoming", upcoming ? null : "0");
      setOrDelete("paid", includePaid ? "1" : null);
      setOrDelete("sort", sort === "date" ? null : sort);
      window.history.replaceState(null, "", url.toString());
    }, timelineSearchLimits.debounceMs);
    return () => window.clearTimeout(timer);
  }, [hydratedFromUrl, query, className, rarity, upcoming, includePaid, sort]);
  const { formatServantName } = useCommunitySpellings();
  const timeZone = useBrowserTimeZone();
  const month = useMemo(
    () => createMonthYearFormatter(timeZone, "en-NZ"),
    [timeZone],
  );
  const catalogue = useMemo(
    () =>
      servants.map(
        ([
          id,
          name,
          role,
          rarity,
          thumbnail,
          date,
          banner,
          standard,
          paid,
          live,
        ]) => ({
          id,
          name,
          displayName: formatServantName(name),
          className: role,
          rarity,
          thumbnail,
          date,
          banner,
          standard,
          paid,
          live,
          sortDate: typeof date === "string" ? Date.parse(date) : date,
        }),
      ),
    [servants, formatServantName],
  );
  const classes = useMemo(() => {
    const available = new Set(catalogue.map((s) => s.className));
    return [...servantClassLabels, "Other"].filter((label) =>
      available.has(label),
    );
  }, [catalogue]);
  const parsedQuery = useMemo(
    () =>
      parseSearchQuery(deferredQuery, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [deferredQuery],
  );
  const { matches, hiddenWithPaidCount, hiddenWithoutUpcomingCount } =
    useMemo(() => {
      const rank = (s: (typeof catalogue)[number]) =>
        s.standard ? 0 : includePaid && s.paid ? 1 : 2;
      const tierById = parsedQuery ? new Map<number, number>() : null;
      const filtered: (typeof catalogue)[number][] = [];
      let paidHidden = 0;
      let nonUpcomingHidden = 0;

      for (const servant of catalogue) {
        if (className === "Extra") {
          if (
            servant.className === "Other" ||
            isStandardServantClass(servant.className)
          ) {
            continue;
          }
        } else if (className && servant.className !== className) {
          continue;
        }
        if (rarity === "low") {
          if (
            servant.rarity === null ||
            servant.rarity < 1 ||
            servant.rarity > 3
          ) {
            continue;
          }
        } else if (rarity && String(servant.rarity) !== rarity) {
          continue;
        }
        let tier: number = searchMatchTier.none;
        if (parsedQuery) {
          tier = matchServantSearch(servant, parsedQuery);
          if (tier === searchMatchTier.none) continue;
        }
        const meetsUpcoming =
          !upcoming ||
          servant.standard > 0 ||
          (includePaid && servant.paid > 0);
        if (!meetsUpcoming) {
          nonUpcomingHidden += 1;
          if (!includePaid && servant.paid > 0) {
            paidHidden += 1;
          }
          continue;
        }
        if (tierById) tierById.set(servant.id, tier);
        filtered.push(servant);
      }

      filtered.sort((a, b) => {
        if (tierById) {
          const tierDiff =
            (tierById.get(a.id) ?? searchMatchTier.unranked) -
            (tierById.get(b.id) ?? searchMatchTier.unranked);
          if (tierDiff !== 0) return tierDiff;
        }
        if (sort === "date") {
          const order = rank(a) - rank(b);
          if (order) return order;
          if ((a.standard || includePaid) && a.sortDate !== b.sortDate)
            return (a.sortDate ?? Infinity) - (b.sortDate ?? Infinity);
        }
        if (sort === "banners") {
          const aCount = includePaid ? a.standard + a.paid : a.standard;
          const bCount = includePaid ? b.standard + b.paid : b.standard;
          if (aCount !== bCount) return bCount - aCount;
          const order = rank(a) - rank(b);
          if (order) return order;
          if ((a.standard || includePaid) && a.sortDate !== b.sortDate)
            return (a.sortDate ?? Infinity) - (b.sortDate ?? Infinity);
        }
        if (sort === "rarity") {
          const rarityDiff =
            (b.rarity ?? UNKNOWN_RARITY_RANK) -
            (a.rarity ?? UNKNOWN_RARITY_RANK);
          if (rarityDiff !== 0) return rarityDiff;
        }
        if (sort === "id-desc") {
          return b.id - a.id;
        }
        return a.displayName.localeCompare(b.displayName, "en") || a.id - b.id;
      });

      return {
        matches: filtered,
        hiddenWithPaidCount: paidHidden,
        hiddenWithoutUpcomingCount: nonUpcomingHidden,
      };
    }, [
      catalogue,
      parsedQuery,
      className,
      rarity,
      upcoming,
      includePaid,
      sort,
    ]);

  const hasActiveFilters = Boolean(
    query.trim() || className || rarity || !upcoming || includePaid,
  );

  return (
    <>
      <div className="directory-controls" onChange={() => setLimit(pageSize)}>
        <label className="sheet-field">
          <span className="sheet-field-label">Servant name</span>
          <span className="directory-search-wrap">
            <input
              ref={searchInputRef}
              type="search"
              className="sheet-input"
              placeholder="Search Servant name…"
              maxLength={timelineSearchLimits.maximumQueryCharacters}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) =>
                handleSearchInputEscape(event, query, () => {
                  setQuery("");
                  setLimit(pageSize);
                })
              }
            />
            {query.length > 0 ? (
              <button
                type="button"
                className="directory-search-clear"
                aria-label="Clear search"
                onClick={() => {
                  setQuery("");
                  setLimit(pageSize);
                  searchInputRef.current?.focus();
                }}
              >
                Clear
              </button>
            ) : null}
          </span>
        </label>
        <label className="sheet-field">
          <span className="sheet-field-label">Class</span>
          <select
            className="sheet-select"
            value={className}
            onChange={(event) => setClassName(event.target.value)}
          >
            <option value="">All classes</option>
            <option value="Extra">Extra</option>
            {classes.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
        </label>
        <label className="sheet-field">
          <span className="sheet-field-label">Rarity</span>
          <select
            className="sheet-select"
            value={rarity}
            onChange={(event) => setRarity(event.target.value)}
          >
            <option value="">All rarities</option>
            <option value="5">★5</option>
            <option value="4">★4</option>
            <option value="low">★1-★3</option>
          </select>
        </label>
        <label className="sheet-field">
          <span className="sheet-field-label">Sort by</span>
          <select
            className="sheet-select"
            value={sort}
            onChange={(event) => {
              if (isDirectorySort(event.target.value)) {
                setSort(event.target.value);
              }
            }}
          >
            <option value="date">Next NA banner</option>
            <option value="banners">Most upcoming banners</option>
            <option value="name">Name (A–Z)</option>
            <option value="rarity">Rarity (high to low)</option>
            <option value="id-desc">Newest Servants</option>
          </select>
        </label>
      </div>
      <div className="sheet-section-bar" onChange={() => setLimit(pageSize)}>
        <label className="directory-upcoming">
          <input
            type="checkbox"
            checked={upcoming}
            onChange={(event) => setUpcoming(event.target.checked)}
          />
          Upcoming pickup only
        </label>
        <label className="directory-upcoming">
          <input
            type="checkbox"
            checked={includePaid}
            onChange={(event) => setIncludePaid(event.target.checked)}
          />
          Include Paid SQ
        </label>
        <span className="sheet-section-count" role="status">
          {matches.length} {matches.length === 1 ? "Servant" : "Servants"}
        </span>
      </div>
      <ul className="directory-grid">
        {matches
          .slice(0, limit)
          .map(
            ({
              id,
              name,
              displayName,
              className: role,
              rarity,
              thumbnail,
              date,
              banner,
              standard,
              paid,
              live,
            }) => (
              <li key={id}>
                <Link
                  href={servantPath(id, name)}
                  prefetch={false}
                  title={
                    standard || includePaid
                      ? (bannerNames[banner] ?? undefined)
                      : undefined
                  }
                >
                  <ServantThumbnail
                    name={displayName}
                    url={
                      thumbnail?.startsWith("/")
                        ? thumbnailBase + thumbnail
                        : thumbnail
                    }
                    size={servantThumbnailSizes.row}
                  />
                  <span className="directory-name">
                    <strong>{displayName}</strong>
                    <span className="directory-name-meta">
                      {rarity != null ? (
                        <span
                          className="timeline-rarity-tag"
                          data-rarity={rarity}
                        >
                          ★{rarity}
                        </span>
                      ) : null}
                      <span>{role}</span>
                    </span>
                  </span>
                  <span className="directory-date">
                    {date !== null &&
                      (standard > 0 || includePaid) &&
                      (live ? (
                        <strong className="sheet-pill" data-tone="positive">
                          Live now
                        </strong>
                      ) : (
                        <strong>
                          {typeof date === "string"
                            ? formatMonthYearUtc(date)
                            : month.format(date)}
                        </strong>
                      ))}
                    <span
                      className="sheet-pill"
                      data-tone={
                        !standard && includePaid && paid ? "warning" : undefined
                      }
                    >
                      {includePaid && paid > 0
                        ? `${standard ? standard + " std · " : ""}${paid} paid`
                        : standard
                          ? `${standard} ${standard === 1 ? "banner" : "banners"}`
                          : "No upcoming pickup"}
                    </span>
                  </span>
                </Link>
              </li>
            ),
          )}
      </ul>
      {!matches.length && (
        <div className="sheet-callout directory-empty-callout" role="status">
          <p>
            No Servants match these filters.
            {hiddenWithoutUpcomingCount > 0
              ? ` ${hiddenWithoutUpcomingCount} ${hiddenWithoutUpcomingCount === 1 ? "Servant matches" : "Servants match"} without the upcoming-pickup filter.`
              : ""}
          </p>
          {hiddenWithPaidCount > 0 ||
          hiddenWithoutUpcomingCount > 0 ||
          hasActiveFilters ? (
            <div className="directory-empty-actions">
              {hiddenWithPaidCount > 0 ? (
                <button
                  type="button"
                  className="sheet-btn-primary"
                  onClick={() => {
                    setIncludePaid(true);
                    setLimit(pageSize);
                  }}
                >
                  Include Paid SQ ({hiddenWithPaidCount})
                </button>
              ) : null}
              {hiddenWithoutUpcomingCount > 0 ? (
                <button
                  type="button"
                  className="sheet-btn-secondary"
                  onClick={() => {
                    setUpcoming(false);
                    setLimit(pageSize);
                  }}
                >
                  Show all Servants including no upcoming pickup (
                  {hiddenWithoutUpcomingCount})
                </button>
              ) : null}
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="sheet-btn-secondary"
                  onClick={() => {
                    setQuery("");
                    setClassName("");
                    setRarity("");
                    setUpcoming(true);
                    setIncludePaid(false);
                    setLimit(pageSize);
                  }}
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
      {matches.length > limit && (
        <div className="directory-more">
          <button
            type="button"
            className="sheet-btn-secondary"
            onClick={() => setLimit(matches.length)}
          >
            Show all {matches.length} Servants
          </button>
        </div>
      )}
    </>
  );
}
