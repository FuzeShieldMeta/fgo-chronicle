import type { ScheduleTimePrecision } from "~/app/timeline/_lib/schedule-layout";
import { calendarDayKey, calendarDayDistance } from "./schedule-layout";
import type { TimelineSearchEntry } from "~/shared/timeline-search";

export const scheduleStatusNames = {
  OFFICIAL: "Official",
  CURATED: "Curated",
  PROJECTED: "Projected",
} as const;

export const scheduleConfidenceItems = [
  {
    status: "OFFICIAL",
    label: "Official",
    description: "Confirmed by FGO NA announcements.",
  },
  {
    status: "CURATED",
    label: "Curated",
    description:
      "Adjusted by maintainers to match NA pacing (not officially confirmed).",
  },
  {
    status: "JP_PROJECTED",
    label: "Projected",
    description: "Estimated from the Japanese schedule (+2 years).",
  },
] as const;

const defaultDateLocale = "en-US";
const dateOnlyFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
} as const;
const calendarDayFormat = new Intl.DateTimeFormat(
  defaultDateLocale,
  dateOnlyFormatOptions,
);
const calendarDayLabelCache = new Map<string, string>();
const shortMonthDayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const nzIntFormat = new Intl.NumberFormat("en-NZ");
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();

function getCachedDateTimeFormat(
  key: string,
  create: () => Intl.DateTimeFormat,
) {
  let formatter = dateTimeFormatCache.get(key);
  if (!formatter) {
    formatter = create();
    if (dateTimeFormatCache.size < 200) {
      dateTimeFormatCache.set(key, formatter);
    }
  }
  return formatter;
}

export function formatInt(value: number) {
  return nzIntFormat.format(value);
}

export function formatSignedDelta(value: number, compact = false) {
  const normalised = Object.is(value, -0) ? 0 : value;
  const formatted = compact
    ? String(Math.abs(normalised))
    : formatInt(Math.abs(normalised));
  if (normalised > 0) return `+${formatted}`;
  if (normalised < 0) return `−${formatted}`;
  return "0";
}

export function activeScheduleYears(now = new Date()): number[] {
  const currentYear = now.getUTCFullYear();
  return [currentYear, currentYear + 1, currentYear + 2];
}

export function shortTimeZoneLabel(timeZone: string, reference: Date): string {
  if (timeZone === "UTC" || timeZone === "Etc/UTC") return "UTC";
  try {
    const formatter = getCachedDateTimeFormat(
      `tz:en-US:${timeZone}`,
      () =>
        new Intl.DateTimeFormat("en-US", {
          timeZone,
          timeZoneName: "short",
        }),
    );
    const parts = formatter.formatToParts(reference);
    return (
      parts.find((part) => part.type === "timeZoneName")?.value ?? timeZone
    );
  } catch {
    return timeZone;
  }
}

export function formatShortCalendarDay(day: string, referenceDay?: string) {
  if (referenceDay && day.slice(0, 4) !== referenceDay.slice(0, 4)) {
    return formatCalendarDay(day);
  }
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return day;
  return shortMonthDayFormat.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatCalendarDurationLabel(
  start: string,
  end: string | null,
): string {
  if (!end) return "End date unknown";
  if (end <= start) return "Runs 1 day";
  const days = Math.max(1, calendarDayDistance(start, end));
  return `Runs ${days} ${days === 1 ? "day" : "days"} · Ends ${formatShortCalendarDay(end)}`;
}

export function formatSummonResourceAmounts({
  quartz = 0,
  tickets = 0,
  fragments = 0,
  alwaysIncludeSqAndTickets = false,
}: {
  quartz?: number;
  tickets?: number;
  fragments?: number;
  alwaysIncludeSqAndTickets?: boolean;
}) {
  const parts: string[] = [];
  if (alwaysIncludeSqAndTickets || quartz > 0) {
    parts.push(`${formatInt(quartz)} SQ`);
  }
  if (alwaysIncludeSqAndTickets || tickets > 0) {
    parts.push(`${formatInt(tickets)} ${tickets === 1 ? "ticket" : "tickets"}`);
  }
  if (fragments > 0) {
    parts.push(
      `${formatInt(fragments)} ${fragments === 1 ? "fragment" : "fragments"}`,
    );
  }
  return parts.join(" · ");
}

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

export function serialisedScheduleDayKey(
  value: SerialisedScheduleTime,
  timeZone: string,
): string {
  return typeof value === "number"
    ? calendarDayKey(new Date(value), "EXACT", timeZone)
    : value;
}

export function scheduleRangeOverlapsYear(
  start: SerialisedScheduleTime,
  end: SerialisedScheduleTime | null,
  year: number,
  timeZone: string,
): { start: string; end: string | null } | null {
  const startDay = serialisedScheduleDayKey(start, timeZone);
  const endDay = end === null ? null : serialisedScheduleDayKey(end, timeZone);
  if (startDay > `${year}-12-31` || (endDay ?? startDay) < `${year}-01-01`) {
    return null;
  }
  return { start: startDay, end: endDay };
}

export function createMonthYearFormatter(
  timeZone = "UTC",
  locale = defaultDateLocale,
) {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    year: "numeric",
    timeZone,
  });
}

const monthYearUtcFormat = createMonthYearFormatter("UTC", defaultDateLocale);

export function formatMonthYearUtc(date: Date | number | string) {
  return monthYearUtcFormat.format(
    date instanceof Date ? date : new Date(date),
  );
}

export function formatCalendarDay(day: string, locale = defaultDateLocale) {
  if (locale === defaultDateLocale) {
    const cached = calendarDayLabelCache.get(day);
    if (cached !== undefined) return cached;
    const formatted = calendarDayFormat.format(new Date(`${day}T00:00:00Z`));
    if (calendarDayLabelCache.size < 2_000) {
      calendarDayLabelCache.set(day, formatted);
    }
    return formatted;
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
  locale = defaultDateLocale,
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
  locale = defaultDateLocale,
) {
  if (!end) return `${formatCalendarDay(start, locale)} – End date unknown`;
  if (end < start)
    return `${formatCalendarDay(start, locale)} – ${formatCalendarDay(end, locale)}`;
  const formatter = getCachedDateTimeFormat(
    `dateOnly:${locale}`,
    () => new Intl.DateTimeFormat(locale, dateOnlyFormatOptions),
  );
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
  locale = defaultDateLocale,
) {
  if (!value) return missingLabel;

  if (precision === "DATE_ONLY") {
    const formatter = getCachedDateTimeFormat(
      `dateOnly:${locale}`,
      () => new Intl.DateTimeFormat(locale, dateOnlyFormatOptions),
    );
    return formatter.format(value);
  }

  const formatter = getCachedDateTimeFormat(
    `exact:${locale}:${timeZone}`,
    () =>
      new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone,
        timeZoneName: "short",
      }),
  );
  return formatter.format(value);
}
