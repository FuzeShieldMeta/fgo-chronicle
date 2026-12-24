"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

export type TimelineMonthJump = {
  day: string;
  month: string;
  year: string | number;
  startsYear: boolean;
};

export const TimelineToolbar = memo(function TimelineToolbar({
  monthJumps,
  visibleMonth,
  onToday,
  onJumpToMonth,
}: {
  monthJumps: readonly TimelineMonthJump[];
  visibleMonth: string;
  onToday: () => void;
  onJumpToMonth: (day: string) => void;
}) {
  const monthJumpRef = useRef<HTMLElement | null>(null);
  const [fadeLeft, setFadeLeft] = useState(false);
  const [fadeRight, setFadeRight] = useState(false);

  const yearGroups = useMemo(() => {
    const groups: { year: string; items: TimelineMonthJump[] }[] = [];
    for (const item of monthJumps) {
      const year = String(item.year);
      const current = groups.at(-1);
      if (current?.year === year) {
        current.items.push(item);
      } else {
        groups.push({ year, items: [item] });
      }
    }
    return groups;
  }, [monthJumps]);

  const updateFade = useCallback(() => {
    const nav = monthJumpRef.current;
    if (!nav) return;
    const hasOverflowLeft = nav.scrollLeft > 2;
    const hasOverflowRight =
      nav.scrollWidth > nav.clientWidth + 2 &&
      nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2;
    setFadeLeft((current) =>
      current === hasOverflowLeft ? current : hasOverflowLeft,
    );
    setFadeRight((current) =>
      current === hasOverflowRight ? current : hasOverflowRight,
    );
  }, []);

  useEffect(() => {
    const nav = monthJumpRef.current;
    if (!nav) return;
    updateFade();
    const onWheel = (event: WheelEvent) => {
      if (nav.scrollWidth <= nav.clientWidth) return;
      if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault();
        nav.scrollLeft += event.deltaY;
      }
    };
    nav.addEventListener("scroll", updateFade, { passive: true });
    nav.addEventListener("wheel", onWheel, { passive: false });
    const observer = new ResizeObserver(updateFade);
    observer.observe(nav);
    return () => {
      nav.removeEventListener("scroll", updateFade);
      nav.removeEventListener("wheel", onWheel);
      observer.disconnect();
    };
  }, [updateFade, monthJumps.length]);

  useEffect(() => {
    const active = monthJumpRef.current?.querySelector<HTMLButtonElement>(
      'button[aria-current="date"]',
    );
    active?.scrollIntoView({
      behavior: "smooth",
      inline: "nearest",
      block: "nearest",
    });
  }, [visibleMonth]);

  return (
    <header className="timeline-app-bar timeline-header-merged">
      <div className="timeline-header-brand">
        <span className="timeline-brand-mark" aria-hidden="true" />
        <h1 className="timeline-app-title">FGO Chronicle</h1>
      </div>

      <nav
        ref={monthJumpRef}
        className="timeline-month-jump"
        data-fade-left={fadeLeft ? "true" : "false"}
        data-fade-right={fadeRight ? "true" : "false"}
        aria-label="Jump to month"
      >
        {yearGroups.map((group, groupIndex) => (
          <div
            key={group.year}
            className="timeline-year-group"
            data-year-parity={groupIndex % 2 === 0 ? "even" : "odd"}
          >
            <span className="timeline-month-year" aria-hidden="true">
              {group.year}
            </span>
            {group.items.map(({ day, month, year }) => (
              <button
                key={day}
                type="button"
                aria-label={`${month} ${year}`}
                aria-current={day.startsWith(visibleMonth) ? "date" : undefined}
                onClick={() => onJumpToMonth(day)}
              >
                {month}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="timeline-header-actions">
        {monthJumps.length > 0 ? (
          <label className="timeline-mobile-month-picker">
            <span className="sr-only">Jump to month</span>
            <select
              className="timeline-mobile-month-select"
              aria-label="Jump to month"
              value={
                monthJumps.find(({ day }) => day.startsWith(visibleMonth))
                  ?.day ??
                monthJumps[0]?.day ??
                ""
              }
              onChange={(event) => {
                if (event.target.value) onJumpToMonth(event.target.value);
              }}
            >
              {monthJumps.map(({ day, month, year }) => (
                <option key={day} value={day}>
                  {month} {year}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className="timeline-header-today-button"
          aria-label="Jump to today"
          onClick={onToday}
        >
          Today
        </button>
      </div>
    </header>
  );
});
