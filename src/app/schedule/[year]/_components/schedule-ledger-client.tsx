"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useBrowserTimeZone } from "~/app/servants/[slug]/_components/local-banner-date";
import {
  formatCalendarRange,
  shortTimeZoneLabel,
  type SerialisedScheduleTime,
} from "~/app/timeline/_lib/schedule-date";
import { calendarDayKey } from "~/app/timeline/_lib/schedule-layout";
import { ServantThumbnail } from "~/app/timeline/_components/servant-thumbnail";
import { servantPath } from "~/shared/servant-slug";

export type ScheduleRow = {
  name: string;
  start: SerialisedScheduleTime;
  end: SerialisedScheduleTime | null;
  kind: "Event" | "Banner" | "Paid";
  official: boolean;
  status?: "OFFICIAL" | "CURATED" | "PROJECTED";
  ids: number[];
  pool?: { key: string; count: number };
};
export type SchedulePortraits = Record<
  number,
  [name: string, url: string | null]
>;
const filters = ["All", "Events", "Banners"] as const;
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
];

function localSchedule(rows: ScheduleRow[], year: number, timeZone: string) {
  const dayKey = (value: SerialisedScheduleTime) =>
    typeof value === "number"
      ? calendarDayKey(new Date(value), "EXACT", timeZone)
      : value;
  return rows
    .flatMap((row, index) => {
      const start = dayKey(row.start);
      const end = row.end === null ? null : dayKey(row.end);
      if (start > `${year}-12-31` || (end ?? start) < `${year}-01-01`)
        return [];
      const month = start.slice(0, 7);
      const key = month < `${year}-01` ? "continuing" : month;
      return [
        {
          row,
          date: formatCalendarRange(start, end),
          index,
          month: key,
          start,
        },
      ];
    })
    .sort((a, b) => a.start.localeCompare(b.start));
}

export function ScheduleLedgerClient({
  year,
  years,
  rows,
  portraits,
}: {
  year: number;
  years: number[];
  rows: ScheduleRow[];
  portraits: SchedulePortraits;
}) {
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const [showPortraits, setShowPortraits] = useState(false);
  const timeZone = useBrowserTimeZone();
  const timeZoneLabel = useMemo(
    () =>
      timeZone === "UTC"
        ? "Dates in UTC"
        : `Local dates · ${shortTimeZoneLabel(timeZone, new Date())}`,
    [timeZone],
  );
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("filter");
    if (param === "Events" || param === "Banners") {
      setFilter(param);
    }
  }, []);
  function updateFilter(next: (typeof filters)[number]) {
    setFilter(next);
    const url = new URL(window.location.href);
    if (next === "All") {
      url.searchParams.delete("filter");
    } else {
      url.searchParams.set("filter", next);
    }
    window.history.replaceState(null, "", url.toString());
  }
  const entries = useMemo(
    () => localSchedule(rows, year, timeZone),
    [rows, year, timeZone],
  );
  const events = entries.filter(({ row }) => row.kind === "Event").length;
  const counts = {
    All: entries.length,
    Events: events,
    Banners: entries.length - events,
  };
  const visible = entries.filter(
    ({ row }) =>
      filter === "All" || (row.kind === "Event") === (filter === "Events"),
  );
  const groups = new Map<string, typeof entries>();
  for (const entry of visible) {
    const group = groups.get(entry.month) ?? [];
    group.push(entry);
    groups.set(entry.month, group);
  }
  const official = visible.filter(
    ({ row }) => row.status === "OFFICIAL" || row.official,
  ).length;
  const curated = visible.filter(({ row }) => row.status === "CURATED").length;
  const projected = visible.length - official - curated;
  useEffect(() => {
    setShowPortraits(true);
  }, []);
  const yearFilterQuery = filter === "All" ? "" : `?filter=${filter}`;
  return (
    <>
      <div className="sheet-tabs-bar">
        <nav aria-label="Forecast years">
          <ul className="sheet-tabs">
            {years.map((y) => (
              <li key={y}>
                <Link
                  className="sheet-tab-link"
                  href={`/schedule/${y}${yearFilterQuery}`}
                  aria-current={y === year ? "page" : undefined}
                >
                  {y}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div
          className="sheet-filter-tabs"
          role="group"
          aria-label="Schedule type"
        >
          {filters.map((value) => (
            <button
              key={value}
              type="button"
              className="sheet-filter-tab"
              aria-pressed={filter === value}
              onClick={() => updateFilter(value)}
            >
              {value} ({counts[value]})
            </button>
          ))}
        </div>
      </div>
      <div className="schedule-summary sheet-section-count">
        <span role="status">
          Official: {official}
          {curated > 0 ? ` · Curated: ${curated}` : ""} · Projected: {projected}
        </span>
        <span>{timeZoneLabel}</span>
      </div>
      <nav aria-label="Jump to month" className="schedule-months">
        {months.map((name, i) => {
          const month = `${year}-${String(i + 1).padStart(2, "0")}`;
          return groups.has(month) ? (
            <a key={month} href={`#month-${month}`} title={name}>
              {name.slice(0, 3)}
            </a>
          ) : (
            <span key={month} aria-disabled="true">
              {name.slice(0, 3)}
            </span>
          );
        })}
      </nav>
      {!visible.length && (
        <div className="sheet-callout">
          <p>
            No {filter === "All" ? "events or banners" : filter.toLowerCase()}{" "}
            scheduled for {year}.
          </p>
        </div>
      )}
      {Array.from(groups, ([month, entries]) => (
        <section className="sheet-section" key={month}>
          <div className="sheet-section-bar">
            <h2 id={`month-${month}`}>
              {month === "continuing"
                ? `Continuing from ${year - 1}`
                : `${months[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`}
            </h2>
          </div>
          <ul className="sheet-rows">
            {entries.map(({ row, date, index }) => {
              const { name, kind, official, ids, pool } = row;
              return (
                <li className="sheet-row" key={index}>
                  <div className="sheet-row-date">{date}</div>
                  <div className="sheet-row-body">
                    <span className="sheet-row-title">{name}</span>
                    {(ids.length > 0 || pool) && (
                      <div className="sheet-servant-chips">
                        {ids.map((id) => {
                          const [label, url] = portraits[id]!;
                          return (
                            <Link
                              key={id}
                              prefetch={false}
                              className="sheet-servant-chip"
                              href={servantPath(id, label)}
                            >
                              {showPortraits && (
                                <ServantThumbnail
                                  url={url}
                                  name={label}
                                  size={24}
                                />
                              )}
                              {label}
                            </Link>
                          );
                        })}
                        {pool && (
                          <Link
                            prefetch={false}
                            className="sheet-servant-chip schedule-pool"
                            href={`/?focus=${encodeURIComponent(pool.key)}`}
                          >
                            {ids.length ? (
                              `+${pool.count - ids.length} more`
                            ) : (
                              <>
                                {pool.count > 0 &&
                                  `${pool.count} featured ★5 · `}
                                View pool in planner →
                              </>
                            )}
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="sheet-row-meta">
                    <span
                      className="sheet-pill"
                      data-tone={
                        kind === "Event"
                          ? "event"
                          : kind === "Paid"
                            ? "paid"
                            : "banner"
                      }
                    >
                      {kind === "Paid" ? "Paid SQ" : kind}
                    </span>
                    {official || row.status === "OFFICIAL" ? (
                      <span className="sheet-pill" data-tone="positive">
                        Official
                      </span>
                    ) : row.status === "CURATED" ? (
                      <span className="sheet-pill">Curated</span>
                    ) : (
                      <span className="sheet-pill" data-tone="projected">
                        Projected
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
