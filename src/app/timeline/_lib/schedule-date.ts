import type { ScheduleTimePrecision } from "~/app/timeline/_lib/schedule-layout";
import { calendarDayKey, calendarDayDistance } from "./schedule-layout";
import type { TimelineSearchEntry } from "~/shared/timeline-search";

export const scheduleStatusNames = {
  OFFICIAL: "Official",
  CURATED: "Curated",
  PROJECTED: "Projected",
} as const;

const dateOnlyFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
} as const;
const calendarDayFormat = new Intl.DateTimeFormat("en", dateOnlyFormatOptions);

/** Date-only values stay on their calendar day (YYYY-MM-DD); exact times use Unix ms. */
export type SerialisedScheduleTime = string | number;

export function serialiseScheduleTime(
  date: Date,
  precision: ScheduleTimePrecision | null,
): SerialisedScheduleTime {
  return precision === "DATE_ONLY"
    ? date.toISOString().slice(0, 10)
    : date.getTime();
}

export function createMonthYearFormatter(timeZone = "UTC", locale = "en-NZ") {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone,
  });
}

const monthYearUtcFormat = createMonthYearFormatter("UTC", "en-NZ");

export function formatMonthYearUtc(date: Date | number | string) {
  return monthYearUtcFormat.format(
    date instanceof Date ? date : new Date(date),
  );
}

export function formatCalendarDay(day: string, locale = "en") {
  if (locale === "en") {
    return calendarDayFormat.format(new Date(`${day}T00:00:00Z`));
  }
  return formatScheduleDate(
    new Date(`${day}T00:00:00Z`),
    "DATE_ONLY",
    "UTC",
    undefined,
    locale,
  );
}

export function formatScheduleDayRange(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision"
  >,
  timeZone: string,
  locale = "en",
) {
  const start = calendarDayKey(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  const end = entry.endsAt
    ? calendarDayKey(entry.endsAt, entry.endsAtPrecision ?? "EXACT", timeZone)
    : null;
  return formatCalendarRange(start, end, locale);
}

export function formatCalendarRange(
  start: string,
  end: string | null,
  locale = "en",
) {
  if (!end) return `${formatCalendarDay(start, locale)} – End date unknown`;
  if (end < start)
    return `${formatCalendarDay(start, locale)} – ${formatCalendarDay(end, locale)}`;
  const formatter = new Intl.DateTimeFormat(locale, dateOnlyFormatOptions);
  // ICU versions use different widths of space around the range separator.
  return formatter
    .formatRange(new Date(start), new Date(end))
    .replace(/\s+/gu, " ");
}

export type ScheduleAvailabilityState = "upcoming" | "active" | "ended";

export function formatSearchAvailabilityInfo(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision" | "status"
  >,
  now: Date,
  timeZone: string,
): { label: string; state: ScheduleAvailabilityState } {
  const today = calendarDayKey(now, "EXACT", timeZone);
  const startDay = calendarDayKey(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  const projected = entry.status === "PROJECTED";
  if (entry.endsAt) {
    const ended =
      entry.endsAtPrecision === "DATE_ONLY"
        ? calendarDayKey(entry.endsAt, "DATE_ONLY", timeZone) < today
        : entry.endsAt.getTime() <= now.getTime();
    if (ended) {
      return {
        label: projected ? "Projected period ended" : "Ended",
        state: "ended",
      };
    }
  }
  const upcoming =
    entry.startsAtPrecision === "DATE_ONLY"
      ? startDay > today
      : entry.startsAt.getTime() > now.getTime();
  if (upcoming) {
    const days = calendarDayDistance(today, startDay);
    if (days === 0) {
      return {
        label: projected ? "Expected today" : "Starts today",
        state: "upcoming",
      };
    }
    if (days === 1) {
      return {
        label: projected ? "Expected tomorrow" : "Starts tomorrow",
        state: "upcoming",
      };
    }
    return {
      label: `${projected ? "Expected" : "Starts"} in ${days.toLocaleString("en-NZ")} days`,
      state: "upcoming",
    };
  }
  // A missing end date cannot establish that a past campaign is still active.
  if (!entry.endsAt) {
    return {
      label: projected
        ? "Projected start passed · end unknown"
        : "Started · end unknown",
      state: "active",
    };
  }
  return {
    label: projected ? "Expected to be active" : "Active now",
    state: "active",
  };
}

export function formatSearchAvailability(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision" | "status"
  >,
  now: Date,
  timeZone: string,
) {
  return formatSearchAvailabilityInfo(entry, now, timeZone).label;
}

export function formatScheduleDayAvailability(
  entry: Pick<
    TimelineSearchEntry,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision" | "status"
  >,
  today: string,
  timeZone: string,
): { label: string; state: ScheduleAvailabilityState } {
  const startDay = calendarDayKey(
    entry.startsAt,
    entry.startsAtPrecision,
    timeZone,
  );
  const projected = entry.status === "PROJECTED";
  if (entry.endsAt) {
    const endDay = calendarDayKey(
      entry.endsAt,
      entry.endsAtPrecision ?? "EXACT",
      timeZone,
    );
    if (endDay < today) {
      return {
        label: projected ? "Projected period ended" : "Ended",
        state: "ended",
      };
    }
  }
  if (startDay > today) {
    const days = calendarDayDistance(today, startDay);
    if (days === 1) {
      return {
        label: projected ? "Expected tomorrow" : "Starts tomorrow",
        state: "upcoming",
      };
    }
    return {
      label: `${projected ? "Expected" : "Starts"} in ${days.toLocaleString("en-NZ")} days`,
      state: "upcoming",
    };
  }
  if (startDay === today) {
    return {
      label: projected ? "Expected today" : "Starts today",
      state: "upcoming",
    };
  }
  if (!entry.endsAt) {
    return {
      label: projected
        ? "Projected start passed · end unknown"
        : "Started · end unknown",
      state: "active",
    };
  }
  return {
    label: projected ? "Expected to be active" : "Active now",
    state: "active",
  };
}

export function formatPlannerDayCountdown(
  day: string,
  today: string,
  projected = false,
): { label: string; state: ScheduleAvailabilityState } {
  const days = calendarDayDistance(today, day);
  if (days === 0) return { label: "Today", state: "active" };
  if (days === 1) {
    return {
      label: projected ? "Expected tomorrow" : "Tomorrow",
      state: "upcoming",
    };
  }
  if (days > 1) {
    return {
      label: `${projected ? "Expected in" : "In"} ${days.toLocaleString("en-NZ")} days`,
      state: "upcoming",
    };
  }
  if (days === -1) return { label: "Yesterday", state: "ended" };
  return {
    label: `${Math.abs(days).toLocaleString("en-NZ")} days ago`,
    state: "ended",
  };
}

export function formatScheduleDate(
  value: Date | null,
  precision: ScheduleTimePrecision | null,
  timeZone: string,
  missingLabel = "End date unknown",
  locale?: string,
) {
  if (!value) return missingLabel;

  if (precision === "DATE_ONLY") {
    return new Intl.DateTimeFormat(locale, dateOnlyFormatOptions).format(value);
  }

  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
    timeZoneName: "short",
  }).format(value);
}
