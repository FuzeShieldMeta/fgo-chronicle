"use client";

import Image from "next/image";
import Link from "next/link";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useCommunitySpellings } from "~/app/_components/community-spellings-provider";
import { SpineDotRail } from "~/app/_components/spine";
import {
  handleSearchInputEscape,
  useSearchShortcut,
} from "~/app/_lib/use-search-shortcut";
import { useBrowserTimeZone } from "~/app/servants/[slug]/_components/local-banner-date";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import { servantThumbnailSizes } from "~/app/timeline/_lib/timeline-layout-config";
import {
  formatCalendarDurationLabel,
  formatShortCalendarDay,
  scheduleRangeOverlapsYear,
  shortTimeZoneLabel,
  type SerialisedScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import {
  calendarDayDistance,
  calendarDayKey,
} from "~/app/timeline/_lib/schedule-layout";
import { buildFocusHref } from "~/app/timeline/_lib/focus-link";
import {
  formatPaidBannerBadge,
  type BannerFormat,
} from "~/shared/banner-format";
import { normaliseServantClassName } from "~/shared/featured-servants";
import { servantPath } from "~/shared/servant-slug";
import {
  indexSearchText,
  matchServantSearch,
  matchTextSearch,
  parseSearchQuery,
  searchMatchTier,
  timelineSearchLimits,
  type ParsedSearchQuery,
} from "~/shared/timeline-search";

export type ScheduleRow = {
  key: string;
  name: string;
  start: SerialisedScheduleTime;
  end: SerialisedScheduleTime | null;
  kind: "Event" | "Banner" | "Paid";
  format?: BannerFormat;
  official: boolean;
  status?: "OFFICIAL" | "CURATED" | "PROJECTED";
  hasLottery?: boolean;
  artwork?: string;
  wikiUrl?: string;
  ids: number[];
  fiveStarCount?: number;
};

export type SchedulePortraits = Record<
  number,
  [
    name: string,
    url: string | null,
    className?: string | null,
    rarity?: number | null,
  ]
>;

type FilterOption = "All" | "Banners" | "Events" | "Paid SQ";
type RarityFilter = "5" | "4+" | "all";

const filterOptions: readonly FilterOption[] = [
  "All",
  "Banners",
  "Events",
  "Paid SQ",
];

const rarityFilterOptions: readonly { value: RarityFilter; label: string }[] = [
  { value: "5", label: "★5 only" },
  { value: "4+", label: "★5 & ★4" },
  { value: "all", label: "All (★1–★5)" },
];

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const lottoTitlePattern = /\b(lotto|lottery|box\s*event)\b/i;
const newYearTitlePattern = /new\s*year/i;

function matchesRarityFilter(
  rarity: number | null | undefined,
  rarityFilter: RarityFilter,
) {
  const effectiveRarity = rarity ?? 5;
  if (rarityFilter === "5") return effectiveRarity === 5;
  if (rarityFilter === "4+") return effectiveRarity >= 4;
  return true;
}

function parseFilterParam(raw: string | null): FilterOption | null {
  if (raw === "Events" || raw === "Banners" || raw === "Paid SQ") return raw;
  if (raw === "Paid") return "Paid SQ";
  return null;
}

function filterToQueryParam(filter: FilterOption): string | null {
  if (filter === "All") return null;
  if (filter === "Paid SQ") return "Paid";
  return filter;
}

type LocalScheduleEntry = {
  row: ScheduleRow;
  index: number;
  month: string;
  start: string;
  end: string | null;
};

function localSchedule(
  rows: ScheduleRow[],
  year: number,
  timeZone: string,
): LocalScheduleEntry[] {
  return rows
    .flatMap((row, index) => {
      const range = scheduleRangeOverlapsYear(
        row.start,
        row.end,
        year,
        timeZone,
      );
      if (!range) return [];
      const month = range.start.slice(0, 7);
      const key = month < `${year}-01` ? "continuing" : month;
      return [
        {
          row,
          index,
          month: key,
          start: range.start,
          end: range.end,
        },
      ];
    })
    .sort((a, b) => a.start.localeCompare(b.start) || a.index - b.index);
}

function formatUniqueShortMonths(entries: LocalScheduleEntry[]) {
  const seen: string[] = [];
  for (const entry of entries) {
    const label = formatShortCalendarDay(entry.start).split(" ")[0] ?? "";
    if (label && !seen.includes(label)) seen.push(label);
  }
  return seen.join(", ");
}

function rowActionCopy(kind: ScheduleRow["kind"], name: string) {
  if (kind === "Paid") {
    return { label: "View pool", ariaLabel: `View pool for ${name}` };
  }
  if (kind === "Banner") {
    return { label: "Plan", ariaLabel: `Plan ${name}` };
  }
  return { label: "Rewards", ariaLabel: `View ${name} rewards in planner` };
}

function ScheduleEventBanner({
  artwork,
  artworkBase,
}: {
  artwork: string;
  artworkBase: string;
}) {
  const src = artwork.startsWith("https://")
    ? artwork
    : artworkBase && artwork.startsWith("/")
      ? `${artworkBase}${artwork}`
      : "";
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return null;
  return (
    <div className="schedule-event-artwork" aria-hidden="true">
      <Image
        className="schedule-event-artwork-img"
        src={src}
        alt=""
        width={456}
        height={134}
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(src)}
      />
    </div>
  );
}

function matchScheduleServantTier(
  id: number,
  portrait: SchedulePortraits[number] | undefined,
  parsedQuery: ParsedSearchQuery | null,
) {
  if (!portrait || !parsedQuery) return searchMatchTier.none;
  return matchServantSearch(
    {
      id,
      name: portrait[0],
      className: portrait[2] ?? "",
      rarity: portrait[3] ?? null,
    },
    parsedQuery,
  );
}

type KeyDateItem = {
  id: string;
  prefix: string;
  value: string;
  onActivate: () => void;
};

type VisibleScheduleEntry = {
  entry: LocalScheduleEntry;
  matchedTiers: Map<number, number> | null;
};

export function ScheduleLedgerClient({
  year,
  years,
  rows,
  portraits,
  artworkBase = "",
  initialTodayUtc,
}: {
  year: number;
  years: number[];
  rows: ScheduleRow[];
  portraits: SchedulePortraits;
  artworkBase?: string;
  initialTodayUtc: string;
}) {
  const [filter, setFilter] = useState<FilterOption>("All");
  const [rarityFilter, setRarityFilter] = useState<RarityFilter>("4+");
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [hydratedFromUrl, setHydratedFromUrl] = useState(false);
  const [activeMonth, setActiveMonth] = useState<string | null>(null);
  const [hasMounted, setHasMounted] = useState(false);
  const { formatServantName } = useCommunitySpellings();
  const timeZone = useBrowserTimeZone();
  const [today, setToday] = useState(initialTodayUtc);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const monthNavRef = useRef<HTMLElement | null>(null);
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map());

  useSearchShortcut(searchInputRef);

  useEffect(() => {
    setHasMounted(true);
    setToday(calendarDayKey(new Date(), "EXACT", timeZone));
  }, [timeZone]);

  const timeZoneLabel = useMemo(
    () =>
      timeZone === "UTC" ? "UTC" : shortTimeZoneLabel(timeZone, new Date()),
    [timeZone],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const parsed = parseFilterParam(params.get("filter"));
    if (parsed) {
      setFilter(parsed);
    }
    const q = params.get("q");
    if (q) {
      setQuery(q);
    }
    setHydratedFromUrl(true);
  }, []);

  useEffect(() => {
    if (!hydratedFromUrl) return;
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href);
      const trimmed = query.trim();
      if (trimmed) {
        url.searchParams.set("q", trimmed);
      } else {
        url.searchParams.delete("q");
      }
      window.history.replaceState(null, "", url.toString());
    }, timelineSearchLimits.debounceMs);
    return () => window.clearTimeout(timer);
  }, [hydratedFromUrl, query]);

  const updateFilter = useCallback((next: FilterOption) => {
    setFilter(next);
    const url = new URL(window.location.href);
    const param = filterToQueryParam(next);
    if (!param) {
      url.searchParams.delete("filter");
    } else {
      url.searchParams.set("filter", param);
    }
    window.history.replaceState(null, "", url.toString());
  }, []);

  const entries = useMemo(
    () => localSchedule(rows, year, timeZone),
    [rows, year, timeZone],
  );

  const counts = useMemo(() => {
    let events = 0;
    let paid = 0;
    for (const { row } of entries) {
      if (row.kind === "Event") events += 1;
      else if (row.kind === "Paid") paid += 1;
    }
    return {
      All: entries.length,
      Banners: entries.length - events,
      Events: events,
      "Paid SQ": paid,
    };
  }, [entries]);

  const searchableEntries = useMemo(
    () =>
      entries.map((entry) => ({
        entry,
        titleIndex: indexSearchText(entry.row.name),
      })),
    [entries],
  );

  const trimmedQuery = deferredQuery.trim();
  const parsedQuery = useMemo(
    () =>
      parseSearchQuery(trimmedQuery, {
        minLength: timelineSearchLimits.inPageMinimumQueryCharacters,
      }),
    [trimmedQuery],
  );

  const { visible, allTabMatchCount } = useMemo(() => {
    const matches: VisibleScheduleEntry[] = [];
    let allMatches = 0;

    for (const { entry, titleIndex } of searchableEntries) {
      let matchedTiers: Map<number, number> | null = null;
      let queryMatched = true;
      if (parsedQuery) {
        const titleMatched =
          matchTextSearch(titleIndex, parsedQuery) !== searchMatchTier.none;
        const tiers = new Map<number, number>();
        for (const id of entry.row.ids) {
          const tier = matchScheduleServantTier(id, portraits[id], parsedQuery);
          if (tier !== searchMatchTier.none) {
            tiers.set(id, tier);
          }
        }
        matchedTiers = tiers;
        queryMatched = titleMatched || tiers.size > 0;
      }

      if (!queryMatched) continue;

      if (
        !parsedQuery &&
        rarityFilter === "5" &&
        entry.row.kind === "Banner" &&
        entry.row.ids.length > 0 &&
        (entry.row.fiveStarCount ?? 0) === 0
      ) {
        const hasFiveStar = entry.row.ids.some(
          (id) => (portraits[id]?.[3] ?? 5) === 5,
        );
        if (!hasFiveStar) continue;
      }

      allMatches += 1;

      if (filter === "Events" && entry.row.kind !== "Event") continue;
      if (filter === "Banners" && entry.row.kind === "Event") continue;
      if (filter === "Paid SQ" && entry.row.kind !== "Paid") continue;

      matches.push({ entry, matchedTiers });
    }

    return { visible: matches, allTabMatchCount: allMatches };
  }, [searchableEntries, filter, parsedQuery, rarityFilter, portraits]);

  const groups = useMemo(() => {
    const map = new Map<string, VisibleScheduleEntry[]>();
    for (const item of visible) {
      const group = map.get(item.entry.month) ?? [];
      group.push(item);
      map.set(item.entry.month, group);
    }
    return map;
  }, [visible]);

  const visibleMonthKeys = useMemo(
    () => Array.from(groups.keys()).filter((key) => key !== "continuing"),
    [groups],
  );

  const jumpToMonth = useCallback((monthKey: string) => {
    requestAnimationFrame(() => {
      const target = document.getElementById(`month-${monthKey}`);
      if (!target) return;
      const prefersReduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      target.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "start",
      });
    });
  }, []);

  const keyDates = useMemo<KeyDateItem[]>(() => {
    const items: KeyDateItem[] = [];
    const janKey = `${year}-01`;
    const newYearEntry = entries.find(
      (entry) =>
        entry.month === janKey && newYearTitlePattern.test(entry.row.name),
    );
    if (newYearEntry) {
      const jan1BannerWithServant =
        entries.find(
          (entry) =>
            entry.month === janKey &&
            entry.row.kind === "Banner" &&
            entry.row.ids.length > 0 &&
            (newYearTitlePattern.test(entry.row.name) ||
              entry.start === `${year}-01-01`),
        ) ?? null;
      const featuredId = jan1BannerWithServant?.row.ids.find(
        (id) => (portraits[id]?.[3] ?? 5) === 5,
      );
      const featuredName =
        featuredId !== undefined ? portraits[featuredId]?.[0] : undefined;
      const featuredDisplayName = featuredName
        ? formatServantName(featuredName)
        : undefined;
      const startLabel = formatShortCalendarDay(newYearEntry.start);
      items.push({
        id: "new-year",
        prefix: "New Year",
        value: featuredDisplayName
          ? `${startLabel} (${featuredDisplayName})`
          : startLabel,
        onActivate: () => {
          if (query) setQuery("");
          if (
            filter !== "All" &&
            ((filter === "Events") !== (newYearEntry.row.kind === "Event") ||
              (filter === "Paid SQ" && newYearEntry.row.kind !== "Paid"))
          ) {
            updateFilter("All");
          }
          jumpToMonth(janKey);
        },
      });
    }

    const paidEntries = entries.filter((entry) => entry.row.kind === "Paid");
    if (paidEntries.length > 0) {
      const monthList = formatUniqueShortMonths(paidEntries);
      items.push({
        id: "paid-sq",
        prefix: "Paid SQ",
        value:
          monthList ||
          `${paidEntries.length} ${paidEntries.length === 1 ? "campaign" : "campaigns"}`,
        onActivate: () => {
          if (query) setQuery("");
          updateFilter("Paid SQ");
          const firstPaid = paidEntries[0];
          if (firstPaid && firstPaid.month !== "continuing") {
            setActiveMonth(firstPaid.month);
          }
        },
      });
    }

    const lottoEntries = entries.filter(
      (entry) =>
        entry.row.kind === "Event" &&
        ((entry.row.hasLottery ?? false) ||
          lottoTitlePattern.test(entry.row.name)),
    );
    if (lottoEntries.length > 0) {
      const firstLotto = lottoEntries[0]!;
      const monthList = formatUniqueShortMonths(lottoEntries);
      items.push({
        id: "lotto",
        prefix: "Lotto",
        value: monthList || formatShortCalendarDay(firstLotto.start),
        onActivate: () => {
          if (query) setQuery("");
          if (filter === "Banners" || filter === "Paid SQ") {
            updateFilter("Events");
          }
          jumpToMonth(firstLotto.month);
        },
      });
    }

    const currentMonthKey = today.slice(0, 7);
    if (today.startsWith(`${year}-`)) {
      const currentMonthEntries = entries.filter(
        (entry) => entry.month === currentMonthKey,
      );
      if (currentMonthEntries.length > 0) {
        const monthIndex = Number(currentMonthKey.slice(5)) - 1;
        const shortMonth = months[monthIndex]?.slice(0, 3) ?? currentMonthKey;
        items.push({
          id: "current-month",
          prefix: "Current",
          value: shortMonth,
          onActivate: () => {
            if (query) setQuery("");
            if (!groups.has(currentMonthKey)) {
              updateFilter("All");
            }
            jumpToMonth(currentMonthKey);
          },
        });
      }
    }

    return items;
  }, [
    entries,
    filter,
    formatServantName,
    groups,
    jumpToMonth,
    portraits,
    query,
    today,
    updateFilter,
    year,
  ]);

  useEffect(() => {
    setActiveMonth((previous) => {
      if (previous && visibleMonthKeys.includes(previous)) return previous;
      return visibleMonthKeys[0] ?? null;
    });
  }, [visibleMonthKeys]);

  useEffect(() => {
    if (
      typeof IntersectionObserver === "undefined" ||
      visibleMonthKeys.length === 0
    ) {
      return;
    }
    const visibleSet = new Set<string>();
    const observer = new IntersectionObserver(
      (observerEntries) => {
        for (const item of observerEntries) {
          const monthKey = item.target.getAttribute("data-schedule-month");
          if (!monthKey || monthKey === "continuing") continue;
          if (item.isIntersecting) {
            visibleSet.add(monthKey);
          } else {
            visibleSet.delete(monthKey);
          }
        }
        if (visibleSet.size > 0) {
          const firstVisible = visibleMonthKeys.find((key) =>
            visibleSet.has(key),
          );
          if (firstVisible) {
            setActiveMonth(firstVisible);
          }
        }
      },
      { rootMargin: "-52px 0px -65% 0px", threshold: 0 },
    );

    for (const key of visibleMonthKeys) {
      const element = sectionRefs.current.get(key);
      if (element) observer.observe(element);
    }

    return () => observer.disconnect();
  }, [visibleMonthKeys]);

  useEffect(() => {
    if (!activeMonth) return;
    const nav = monthNavRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth + 1) return;

    const timer = window.setTimeout(() => {
      const pill = nav.querySelector<HTMLElement>(
        `[data-month-link="${activeMonth}"]`,
      );
      if (!pill) return;
      const pillLeft = pill.offsetLeft;
      const pillRight = pillLeft + pill.offsetWidth;
      const viewLeft = nav.scrollLeft;
      const viewRight = viewLeft + nav.clientWidth;
      if (pillLeft >= viewLeft + 8 && pillRight <= viewRight - 8) {
        return;
      }
      const targetLeft = Math.max(
        0,
        pillLeft - (nav.clientWidth - pill.offsetWidth) / 2,
      );
      const prefersReduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      nav.scrollTo({
        left: targetLeft,
        behavior: prefersReduced ? "auto" : "smooth",
      });
    }, 140);

    return () => window.clearTimeout(timer);
  }, [activeMonth]);

  const filterParam = filterToQueryParam(filter);
  const yearFilterQuery = (() => {
    const params = new URLSearchParams();
    if (filterParam) params.set("filter", filterParam);
    const trimmedQuery = query.trim();
    if (trimmedQuery) params.set("q", trimmedQuery);
    const serialised = params.toString();
    return serialised ? `?${serialised}` : "";
  })();

  const currentYearIndex = years.indexOf(year);
  const prevYear = currentYearIndex > 0 ? years[currentYearIndex - 1] : null;
  const nextYear =
    currentYearIndex >= 0 && currentYearIndex < years.length - 1
      ? years[currentYearIndex + 1]
      : null;

  const isCurrentOrPastYear = today.slice(0, 4) >= String(year);

  const searchHandoffTarget = useMemo(() => {
    if (!parsedQuery || visible.length === 0) return null;
    const firstBanner = visible.find((item) => item.entry.row.kind !== "Event");
    if (firstBanner) {
      return {
        key: firstBanner.entry.row.key,
        copy: "Track matching banners and calculate your Saint Quartz in the planner.",
      };
    }
    const firstEvent = visible[0]!;
    return {
      key: firstEvent.entry.row.key,
      copy: "Track matching events and calculate your Saint Quartz in the planner.",
    };
  }, [parsedQuery, visible]);

  const groupEntries = useMemo(() => Array.from(groups), [groups]);

  return (
    <div className="schedule-page">
      <div className="schedule-top-band">
        <header className="schedule-editorial-header">
          <div className="schedule-header-titles">
            <h1>FGO NA {year} Banner Schedule &amp; Events</h1>
            <p className="schedule-header-subtitle">
              {counts.All > 0 ? (
                <>
                  {counts.Events} {counts.Events === 1 ? "event" : "events"} ·{" "}
                  {counts.Banners} summoning{" "}
                  {counts.Banners === 1 ? "banner" : "banners"}
                  {counts["Paid SQ"] > 0
                    ? ` · ${counts["Paid SQ"]} Paid SQ`
                    : ""}{" "}
                  · Official &amp; projected dates
                </>
              ) : (
                <>Official and projected FGO Global dates for {year}</>
              )}
            </p>
            <p className="schedule-planner-nudge">
              Want to see these on a visual timeline and track your Saint
              Quartz?{" "}
              <Link className="schedule-planner-nudge-link" href="/">
                Try the interactive planner
              </Link>
              .
            </p>
          </div>
          <div className="schedule-header-actions">
            <Link className="sheet-btn-secondary" href="/pity-calculator">
              Pity calculator
            </Link>
            <Link className="sheet-btn-primary" href="/">
              Open planner
            </Link>
          </div>
        </header>

        {keyDates.length > 0 && (
          <section
            className="schedule-key-dates"
            aria-label={`${year} key dates`}
          >
            <span className="schedule-key-dates-label">Key dates</span>
            <div className="schedule-key-dates-list">
              {keyDates.map((item, idx) => (
                <span key={item.id} className="schedule-key-dates-item">
                  {idx > 0 ? (
                    <span className="schedule-key-dates-sep" aria-hidden="true">
                      ·
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="schedule-key-date-link"
                    onClick={item.onActivate}
                  >
                    <span className="schedule-key-date-prefix">
                      {item.prefix}:
                    </span>{" "}
                    <span>{item.value}</span>
                  </button>
                </span>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="schedule-controls">
        <nav aria-label="Forecast years" className="schedule-year-nav">
          <ul className="schedule-year-tabs">
            {years.map((y) => (
              <li key={y}>
                <Link
                  className="schedule-year-tab"
                  href={`/schedule/${y}${yearFilterQuery}`}
                  aria-current={y === year ? "page" : undefined}
                >
                  {y}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="schedule-filter-bar">
          <div className="schedule-filter-controls">
            <div
              className="schedule-filter-chips"
              role="group"
              aria-label="Schedule type"
            >
              {filterOptions
                .filter(
                  (option) =>
                    option !== "Paid SQ" ||
                    counts["Paid SQ"] > 0 ||
                    filter === "Paid SQ",
                )
                .map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="schedule-chip-btn"
                    aria-pressed={filter === option}
                    onClick={() => updateFilter(option)}
                  >
                    {option} ({counts[option]})
                  </button>
                ))}
            </div>

            {filter !== "Events" && filter !== "Paid SQ" && (
              <div
                className="schedule-rarity-group"
                role="group"
                aria-label="Featured servant rarity"
              >
                {rarityFilterOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className="schedule-rarity-btn"
                    aria-pressed={rarityFilter === option.value}
                    onClick={() => setRarityFilter(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="schedule-search-wrap">
            <input
              ref={searchInputRef}
              type="search"
              className="schedule-search-input"
              aria-label="Filter by servant, event, or banner"
              placeholder="Filter by servant, event, or banner…"
              maxLength={timelineSearchLimits.maximumQueryCharacters}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) =>
                handleSearchInputEscape(event, query, () => setQuery(""))
              }
            />
            {query.length > 0 && (
              <button
                type="button"
                className="schedule-search-clear"
                aria-label="Clear filter"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="schedule-body-grid">
        <nav
          ref={monthNavRef}
          aria-label="Jump to month"
          className="schedule-month-nav"
        >
          {months.map((name, i) => {
            const month = `${year}-${String(i + 1).padStart(2, "0")}`;
            const monthEntries = groups.get(month);
            const hasEntries = Boolean(monthEntries && monthEntries.length > 0);
            const isActive = activeMonth === month;
            return hasEntries ? (
              <a
                key={month}
                href={`#month-${month}`}
                title={name}
                data-month-link={month}
                data-active={isActive ? "true" : undefined}
                aria-current={isActive ? "location" : undefined}
                className="schedule-month-item"
                onClick={() => setActiveMonth(month)}
              >
                <span>{name.slice(0, 3)}</span>
                <span className="schedule-month-count" aria-hidden="true">
                  {monthEntries!.length}
                </span>
              </a>
            ) : (
              <span
                key={month}
                aria-disabled="true"
                className="schedule-month-item"
              >
                <span>{name.slice(0, 3)}</span>
                <span className="schedule-month-count" aria-hidden="true">
                  0
                </span>
              </span>
            );
          })}
        </nav>

        <div className="schedule-spine-main">
          {searchHandoffTarget ? (
            <div
              className="schedule-search-handoff"
              role="region"
              aria-label="Open search results in planner"
            >
              <p>{searchHandoffTarget.copy}</p>
              <Link
                prefetch={false}
                className="schedule-handoff-link"
                href={buildFocusHref(searchHandoffTarget.key)}
              >
                Open in planner
              </Link>
            </div>
          ) : null}

          {groupEntries.length === 0 ? (
            <div className="schedule-empty-state" role="status">
              <p>
                {parsedQuery
                  ? `No ${filter === "All" ? "events or banners" : filter.toLowerCase()} match “${query.trim()}” in ${year}.`
                  : `No ${filter === "All" ? "events or banners" : filter.toLowerCase()} scheduled for ${year}.`}
              </p>
              {(filter !== "All" ||
                query.length > 0 ||
                rarityFilter !== "4+") && (
                <div className="schedule-empty-actions">
                  {filter !== "All" && parsedQuery && allTabMatchCount > 0 ? (
                    <button
                      type="button"
                      className="sheet-btn-primary"
                      onClick={() => updateFilter("All")}
                    >
                      Show {allTabMatchCount}{" "}
                      {allTabMatchCount === 1 ? "match" : "matches"} in All
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="sheet-btn-secondary"
                    onClick={() => {
                      setQuery("");
                      setRarityFilter("4+");
                      updateFilter("All");
                    }}
                  >
                    Reset filters
                  </button>
                </div>
              )}
            </div>
          ) : (
            groupEntries.map(([month, monthEntries], groupIdx) => (
              <section
                className="schedule-month-section"
                key={month}
                data-schedule-month={month}
                ref={(el) => {
                  if (el) {
                    sectionRefs.current.set(month, el);
                  } else {
                    sectionRefs.current.delete(month);
                  }
                }}
              >
                <div className="schedule-month-divider">
                  <h2 id={`month-${month}`}>
                    {month === "continuing"
                      ? `Continuing from ${year - 1}`
                      : `${months[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`}
                  </h2>
                  <span className="schedule-month-divider-meta">
                    <span>
                      {monthEntries.length}{" "}
                      {monthEntries.length === 1 ? "item" : "items"}
                    </span>
                    {groupIdx === 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="schedule-month-tz">
                          {timeZoneLabel}
                        </span>
                      </>
                    ) : null}
                  </span>
                </div>

                <ul className="schedule-spine-list">
                  {monthEntries.map(({ entry, matchedTiers }) => {
                    const { row, index, start, end } = entry;
                    const {
                      name,
                      kind,
                      format,
                      official: isOfficial,
                      ids,
                      fiveStarCount,
                    } = row;
                    const effectiveEnd = end ?? start;
                    const isEnded =
                      isCurrentOrPastYear &&
                      end !== null &&
                      effectiveEnd < today;
                    const isLive =
                      isCurrentOrPastYear &&
                      start <= today &&
                      (end === null ? start === today : end >= today);
                    const daysUntil =
                      hasMounted && !isEnded && !isLive && start > today
                        ? calendarDayDistance(today, start)
                        : null;
                    const spineTone = isEnded
                      ? "ended"
                      : kind === "Paid"
                        ? "paid"
                        : kind === "Event"
                          ? "event"
                          : "banner";
                    const startShort = formatShortCalendarDay(start);
                    const action = rowActionCopy(kind, name);
                    const showOfficial =
                      isOfficial || row.status === "OFFICIAL";
                    const showProjected =
                      !showOfficial && row.status !== "CURATED";
                    const durationMeta = formatCalendarDurationLabel(
                      start,
                      end,
                    );

                    const visibleIds = ids.filter((id) => {
                      const portrait = portraits[id];
                      if (!portrait) return false;
                      if (matchesRarityFilter(portrait[3], rarityFilter)) {
                        return true;
                      }
                      if (matchedTiers?.has(id)) {
                        return true;
                      }
                      return false;
                    });
                    if (matchedTiers && matchedTiers.size > 0) {
                      visibleIds.sort(
                        (a, b) =>
                          (matchedTiers.get(a) ?? searchMatchTier.unranked) -
                          (matchedTiers.get(b) ?? searchMatchTier.unranked),
                      );
                    }
                    const visibleFiveStarCount = visibleIds.filter(
                      (id) => (portraits[id]?.[3] ?? 5) === 5,
                    ).length;
                    const overflowCount =
                      fiveStarCount !== undefined && visibleIds.length > 0
                        ? Math.max(0, fiveStarCount - visibleFiveStarCount)
                        : 0;
                    const servantDensity =
                      visibleIds.length === 1
                        ? "single"
                        : visibleIds.length <= 3
                          ? "multi"
                          : "grid";
                    const thumbnailSize =
                      servantDensity === "single"
                        ? servantThumbnailSizes.feature
                        : servantDensity === "multi"
                          ? servantThumbnailSizes.tile
                          : servantThumbnailSizes.row;

                    return (
                      <li
                        className="schedule-spine-row"
                        key={`${row.key}-${index}`}
                        data-spine={spineTone}
                        data-ended={isEnded ? "true" : undefined}
                        data-kind={kind.toLowerCase()}
                      >
                        <div className="schedule-date-rail">
                          <span className="schedule-rail-start">
                            {startShort}
                          </span>
                          {isLive ? (
                            <span className="schedule-badge" data-tone="live">
                              Live
                            </span>
                          ) : daysUntil !== null && daysUntil > 0 ? (
                            <span className="schedule-rail-countdown">
                              In {daysUntil}d
                            </span>
                          ) : null}
                        </div>

                        <SpineDotRail
                          tone={spineTone}
                          colClassName="schedule-spine-col"
                          dotClassName="schedule-spine-dot"
                        />

                        <div className="schedule-content-col">
                          <div className="schedule-row-head">
                            <div className="schedule-row-title-group">
                              <span className="schedule-row-title">{name}</span>
                              {(kind === "Paid" ||
                                showOfficial ||
                                showProjected) && (
                                <div className="schedule-row-badges">
                                  {kind === "Paid" ? (
                                    <span
                                      className="schedule-badge"
                                      data-tone="paid"
                                    >
                                      {formatPaidBannerBadge(format)}
                                    </span>
                                  ) : null}
                                  {showOfficial ? (
                                    <span
                                      className="schedule-badge"
                                      data-tone="positive"
                                    >
                                      Official
                                    </span>
                                  ) : showProjected ? (
                                    <span
                                      className="schedule-badge"
                                      data-tone="projected"
                                    >
                                      Projected
                                    </span>
                                  ) : null}
                                </div>
                              )}
                            </div>
                            <div className="schedule-row-actions">
                              {kind === "Event" && row.wikiUrl ? (
                                <a
                                  className="schedule-wiki-btn"
                                  href={row.wikiUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`${name} - FGO Fandom Wiki (opens in a new tab)`}
                                >
                                  Fandom Wiki <span aria-hidden="true">↗</span>
                                </a>
                              ) : null}
                              <Link
                                prefetch={false}
                                className="schedule-row-link"
                                data-action={kind.toLowerCase()}
                                href={buildFocusHref(row.key)}
                                aria-label={action.ariaLabel}
                              >
                                {action.label}
                              </Link>
                            </div>
                          </div>

                          <p className="schedule-row-submeta">{durationMeta}</p>

                          {kind === "Event" && row.artwork ? (
                            <ScheduleEventBanner
                              artwork={row.artwork}
                              artworkBase={artworkBase}
                            />
                          ) : null}

                          {visibleIds.length > 0 ? (
                            <div
                              className="schedule-servant-tiles"
                              data-density={servantDensity}
                            >
                              {visibleIds.map((id) => {
                                const [label, url, rawClass, rawRarity] =
                                  portraits[id]!;
                                const displayLabel = formatServantName(label);
                                const classLabel =
                                  normaliseServantClassName(rawClass);
                                const rarity = rawRarity ?? 5;
                                const isMatched =
                                  matchedTiers?.has(id) ?? false;
                                return (
                                  <Link
                                    key={id}
                                    prefetch={false}
                                    className="schedule-servant-tile"
                                    data-matched={
                                      isMatched ? "true" : undefined
                                    }
                                    href={servantPath(id, label)}
                                  >
                                    <ServantThumbnail
                                      url={url}
                                      name={displayLabel}
                                      size={thumbnailSize}
                                      responsive
                                    />
                                    <span className="schedule-servant-info">
                                      <span className="schedule-servant-name">
                                        {displayLabel}
                                      </span>
                                      <span className="schedule-servant-meta">
                                        <span
                                          className="timeline-rarity-tag"
                                          data-rarity={rarity}
                                        >
                                          ★{rarity}
                                        </span>
                                        {classLabel ? (
                                          <span>{classLabel}</span>
                                        ) : null}
                                      </span>
                                    </span>
                                  </Link>
                                );
                              })}
                              {overflowCount > 0 ? (
                                <span className="schedule-overflow-chip">
                                  +{overflowCount} more
                                </span>
                              ) : null}
                            </div>
                          ) : fiveStarCount !== undefined &&
                            fiveStarCount > 0 ? (
                            <p className="schedule-pool-meta">
                              {fiveStarCount} featured ★5
                            </p>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>

      <footer className="schedule-footer">
        {(prevYear !== null || nextYear !== null) && (
          <nav
            aria-label="Adjacent schedule years"
            className="schedule-year-pagination"
          >
            {prevYear !== null ? (
              <Link
                className="sheet-btn-secondary"
                href={`/schedule/${prevYear}${yearFilterQuery}`}
              >
                {prevYear} Schedule
              </Link>
            ) : (
              <span />
            )}
            {nextYear !== null ? (
              <Link
                className="sheet-btn-secondary"
                href={`/schedule/${nextYear}${yearFilterQuery}`}
              >
                {nextYear} Schedule
              </Link>
            ) : null}
          </nav>
        )}

        <div className="schedule-footer-callout">
          <div className="schedule-footer-callout-copy">
            <strong>Plan your {year} summons</strong>
            <p>
              Forecast your Saint Quartz, fragments, and tickets across upcoming
              banners, browse the Servant directory, or calculate pulls to pity.
            </p>
          </div>
          <div className="schedule-footer-callout-actions">
            <Link className="sheet-btn-primary" href="/">
              Open planner
            </Link>
            <Link className="sheet-btn-secondary" href="/servants">
              Servant directory
            </Link>
            <Link className="sheet-btn-secondary" href="/pity-calculator">
              Pity calculator
            </Link>
          </div>
        </div>

        <nav aria-label="Site links" className="schedule-site-footer">
          <Link href="/">Planner</Link>
          <span aria-hidden="true">·</span>
          <Link href="/servants">Servants</Link>
          <span aria-hidden="true">·</span>
          <Link href="/pity-calculator">Pity calculator</Link>
          <span aria-hidden="true">·</span>
          <Link href="/methodology">Methodology</Link>
          <span aria-hidden="true">·</span>
          <Link href="/privacy">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}
