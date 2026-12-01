"use client";

import { useEffect, useRef } from "react";

export type TimelineMonthJump = {
  day: string;
  month: string;
  year: string | number;
  startsYear: boolean;
};

export function TimelineToolbar({
  statusLegend,
  monthJumps,
  visibleMonth,
  onToday,
  onJumpToMonth,
}: {
  statusLegend: readonly (readonly [string, string])[];
  monthJumps: readonly TimelineMonthJump[];
  visibleMonth: string;
  onToday: () => void;
  onJumpToMonth: (day: string) => void;
}) {
  const monthJumpRef = useRef<HTMLElement | null>(null);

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
    <div className="timeline-toolbar">
      <div className="timeline-legend" aria-label="Schedule status legend">
        {statusLegend.map(([status, name]) => (
          <span key={status} data-status={status}>
            <i aria-hidden="true" />
            {name}
          </span>
        ))}
      </div>

      <div className="timeline-month-nav">
        <button
          type="button"
          className="timeline-tonal-button timeline-today-button"
          aria-label="Jump to today"
          onClick={onToday}
        >
          Today
        </button>

        <nav
          ref={monthJumpRef}
          className="timeline-month-jump"
          aria-label="Jump to month"
        >
          {monthJumps.map(({ day, month, year, startsYear }) => (
            <span className="timeline-month-jump-item" key={day}>
              {startsYear ? (
                <span className="timeline-month-year" aria-hidden="true">
                  {year}
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`${month} ${year}`}
                aria-current={day.startsWith(visibleMonth) ? "date" : undefined}
                onClick={() => onJumpToMonth(day)}
              >
                {month}
              </button>
            </span>
          ))}
        </nav>
      </div>
    </div>
  );
}
