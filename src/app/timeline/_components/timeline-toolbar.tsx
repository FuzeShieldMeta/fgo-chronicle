"use client";

import { useEffect, useMemo, useRef } from "react";

export type TimelineMonthJump = {
  day: string;
  month: string;
  year: string | number;
  startsYear: boolean;
};

export function TimelineToolbar({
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
        <h1 className="timeline-app-title">
          <span className="timeline-brand-full">FGO Chronicle</span>
          <span className="timeline-brand-short" aria-hidden="true">
            FGO
          </span>
        </h1>
      </div>

      <nav
        ref={monthJumpRef}
        className="timeline-month-jump"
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
}
