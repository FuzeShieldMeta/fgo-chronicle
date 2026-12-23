"use client";

import { useEffect, useState } from "react";

import {
  formatScheduleDayRange,
  shortTimeZoneLabel,
} from "~/app/timeline/_lib/schedule-date";
import {
  calendarDayDistance,
  calendarDayKey,
  type ScheduleTimePrecision,
} from "~/app/timeline/_lib/schedule-layout";

export function formatTimeZoneShortLabel(
  timeZone: string,
  referenceDate = new Date(),
): string {
  return shortTimeZoneLabel(timeZone, referenceDate);
}

export function useBrowserTimeZone(): string {
  const [timeZone, setTimeZone] = useState<string>("UTC");

  useEffect(() => {
    try {
      const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (resolved) setTimeZone(resolved);
    } catch {
      // Keep UTC fallback when Intl timezone resolution is unavailable.
    }
  }, []);

  return timeZone;
}

export function LocalTimezoneLabel() {
  const timeZone = useBrowserTimeZone();
  return <>{formatTimeZoneShortLabel(timeZone)}</>;
}

export function LocalBannerDateRange({
  startsAtIso,
  endsAtIso,
  startsAtPrecision,
  endsAtPrecision,
}: {
  startsAtIso: string;
  endsAtIso: string | null;
  startsAtPrecision: ScheduleTimePrecision;
  endsAtPrecision: ScheduleTimePrecision | null;
}) {
  const timeZone = useBrowserTimeZone();
  const label = formatScheduleDayRange(
    {
      startsAt: new Date(startsAtIso),
      endsAt: endsAtIso ? new Date(endsAtIso) : null,
      startsAtPrecision,
      endsAtPrecision,
    },
    timeZone,
  );
  return <>{label}</>;
}

export function LocalBannerCountdown({
  startsAtIso,
  startsAtPrecision,
  asOfIso,
  liveOnly = false,
  compact = false,
}: {
  startsAtIso: string;
  startsAtPrecision: ScheduleTimePrecision;
  asOfIso: string;
  liveOnly?: boolean;
  compact?: boolean;
}) {
  const timeZone = useBrowserTimeZone();
  if (liveOnly) return <>Live now</>;
  const today = calendarDayKey(new Date(asOfIso), "EXACT", timeZone);
  const startDay = calendarDayKey(
    new Date(startsAtIso),
    startsAtPrecision,
    timeZone,
  );
  const days = calendarDayDistance(today, startDay);
  if (days <= 0) return <>Starts today</>;
  if (compact) return <>In {days.toLocaleString("en-NZ")}d</>;
  return (
    <>
      In {days.toLocaleString("en-NZ")} {days === 1 ? "day" : "days"}
    </>
  );
}
