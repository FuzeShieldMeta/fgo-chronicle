"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import {
  createMonthYearFormatter,
  formatMonthYearUtc,
  type SerialisedScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { servantPath } from "~/shared/servant-slug";
import {
  matchServantSearch,
  parseSearchQuery,
  searchMatchTier,
  timelineSearchLimits,
} from "~/shared/timeline-search";
import { servantMatchesRosterFilters } from "~/shared/featured-servants";
import {
  isStandardServantClass,
  servantClassLabels,
} from "~/shared/servant-class.mjs";
import { useBrowserTimeZone } from "../[slug]/_components/local-banner-date";

const pageSize = 24;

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
  const [className, setClassName] = useState("");
  const [rarity, setRarity] = useState("");
  const [upcoming, setUpcoming] = useState(true);
  const [includePaid, setIncludePaid] = useState(false);
  const [sort, setSort] = useState("date");
  const [limit, setLimit] = useState(pageSize);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);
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
    if (srt === "rarity" || srt === "name") setSort(srt);
    setHydratedFromUrl(true);
  }, []);
  useEffect(() => {
    if (!hydratedFromUrl) return;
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
      parseSearchQuery(query, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [query],
  );
  const matches = useMemo(() => {
    const filters = {
      query: "",
      className: className === "Extra" ? "" : className,
      rarity: rarity === "low" ? "" : rarity,
    };
    const rank = (s: (typeof catalogue)[number]) =>
      s.standard ? 0 : includePaid && s.paid ? 1 : 2;
    const tierById = parsedQuery ? new Map<number, number>() : null;
    const filtered = catalogue.filter((servant) => {
      if (
        (upcoming &&
          servant.standard <= 0 &&
          (!includePaid || servant.paid <= 0)) ||
        (className === "Extra" &&
          (servant.className === "Other" ||
            isStandardServantClass(servant.className))) ||
        (rarity === "low" &&
          (servant.rarity === null ||
            servant.rarity < 1 ||
            servant.rarity > 3)) ||
        !servantMatchesRosterFilters(servant, filters, null)
      ) {
        return false;
      }
      if (!parsedQuery) return true;
      const tier = matchServantSearch(servant, parsedQuery);
      if (tier === searchMatchTier.none) return false;
      tierById?.set(servant.id, tier);
      return true;
    });
    return filtered.sort((a, b) => {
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
      if (sort === "rarity" && a.rarity !== b.rarity)
        return (b.rarity ?? 0) - (a.rarity ?? 0);
      return a.displayName.localeCompare(b.displayName, "en") || a.id - b.id;
    });
  }, [catalogue, parsedQuery, className, rarity, upcoming, includePaid, sort]);

  return (
    <>
      <div className="directory-controls" onChange={() => setLimit(pageSize)}>
        <label className="sheet-field">
          <span className="sheet-field-label">Servant name</span>
          <input
            type="search"
            className="sheet-input"
            placeholder="Search Servant name…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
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
            <option value="5">5★</option>
            <option value="4">4★</option>
            <option value="low">1–3★</option>
          </select>
        </label>
        <label className="sheet-field">
          <span className="sheet-field-label">Sort by</span>
          <select
            className="sheet-select"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="date">Next NA banner</option>
            <option value="name">Name (A–Z)</option>
            <option value="rarity">Rarity (high to low)</option>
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
                    size={40}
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
        <div className="sheet-callout">
          <p>No Servants match these filters.</p>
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
