import { describe, expect, it } from "vitest";

import {
  formatCalendarDay,
  formatPlannerDayCountdown,
  formatScheduleDate,
  formatScheduleDayAvailability,
  formatScheduleDayRange,
  formatSearchAvailability,
} from "~/app/timeline/_lib/schedule-date";
import type { TimelineSearchEntry } from "~/shared/timeline-search";

describe("search availability", () => {
  const now = new Date("2026-10-16T04:00:00Z");
  const entry = {
    startsAt: new Date("2026-11-09T00:00:00Z"),
    endsAt: new Date("2026-11-20T00:00:00Z"),
    startsAtPrecision: "DATE_ONLY",
    endsAtPrecision: "DATE_ONLY",
    status: "OFFICIAL",
  } satisfies Pick<
    TimelineSearchEntry,
    "startsAt" | "endsAt" | "startsAtPrecision" | "endsAtPrecision" | "status"
  >;
  it("counts calendar days and distinguishes projected dates", () => {
    expect(formatSearchAvailability(entry, now, "Pacific/Auckland")).toBe(
      "Starts in 24 days",
    );
    expect(
      formatSearchAvailability(
        { ...entry, status: "PROJECTED" },
        now,
        "Pacific/Auckland",
      ),
    ).toBe("Expected in 24 days");
  });
  it("does not declare a later exact start today active", () => {
    expect(
      formatSearchAvailability(
        {
          ...entry,
          startsAt: new Date("2026-10-16T05:00:00Z"),
          startsAtPrecision: "EXACT",
        },
        now,
        "Pacific/Auckland",
      ),
    ).toBe("Starts today");
  });
  it("keeps date-only end days inclusive and exact ends exclusive", () => {
    const active = {
      ...entry,
      startsAt: new Date("2026-10-01T00:00:00Z"),
      endsAt: new Date("2026-10-16T00:00:00Z"),
    };
    expect(formatSearchAvailability(active, now, "Pacific/Auckland")).toBe(
      "Active now",
    );
    expect(
      formatSearchAvailability(
        { ...active, status: "PROJECTED" },
        now,
        "Pacific/Auckland",
      ),
    ).toBe("Expected to be active");
    expect(
      formatSearchAvailability(
        { ...active, endsAt: now, endsAtPrecision: "EXACT" },
        now,
        "Pacific/Auckland",
      ),
    ).toBe("Ended");
    expect(
      formatSearchAvailability(
        {
          ...active,
          endsAt: now,
          endsAtPrecision: "EXACT",
          status: "PROJECTED",
        },
        now,
        "Pacific/Auckland",
      ),
    ).toBe("Projected period ended");
  });
  it("does not infer an active campaign without an end date", () => {
    expect(
      formatSearchAvailability(
        { ...entry, startsAt: now, startsAtPrecision: "EXACT", endsAt: null },
        now,
        "UTC",
      ),
    ).toBe("Started · end unknown");
  });
  it("uses local calendar days across DST, not rounded elapsed hours", () => {
    expect(
      formatSearchAvailability(
        { ...entry, startsAt: new Date("2026-09-28T00:00:00Z") },
        new Date("2026-09-27T00:30:00Z"),
        "Pacific/Auckland",
      ),
    ).toBe("Starts tomorrow");
  });
});

describe("formatScheduleDate", () => {
  const instant = new Date("2026-06-12T04:00:00.000Z");

  it("keeps a date-only value on its stored calendar day", () => {
    expect(
      formatScheduleDate(
        instant,
        "DATE_ONLY",
        "Pacific/Honolulu",
        undefined,
        "en-NZ",
      ),
    ).toBe("12 Jun 2026");
  });

  it("converts an exact instant into the selected time zone", () => {
    expect(
      formatScheduleDate(
        instant,
        "EXACT",
        "Pacific/Auckland",
        undefined,
        "en-NZ",
      ),
    ).toMatch(/12 Jun 2026.*4:00 pm.*(?:NZST|GMT\+12)/i);
  });

  it("uses the supplied missing-value label", () => {
    expect(
      formatScheduleDate(null, null, "Pacific/Auckland", "Date unavailable"),
    ).toBe("Date unavailable");
  });
});

describe("compact pickup date ranges", () => {
  const entry = {
    startsAt: new Date("2026-09-26T12:00Z"),
    endsAt: new Date("2026-09-28T03:59Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
  } as const;
  it("uses each local day across daylight saving", () => {
    expect(formatScheduleDayRange(entry, "Pacific/Auckland", "en-NZ")).toBe(
      "27–28 Sept 2026",
    );
  });
  it("keeps date-only calendar labels independent of the player timezone", () => {
    const e = {
      ...entry,
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
    } as const;
    expect(formatScheduleDayRange(e, "Pacific/Honolulu")).toBe(
      formatScheduleDayRange(e, "Pacific/Auckland"),
    );
  });
  it("shows unknown ends and handles reversed mixed-precision calendar labels", () => {
    expect(formatScheduleDayRange({ ...entry, endsAt: null }, "UTC")).toContain(
      "End date unknown",
    );
    expect(() =>
      formatScheduleDayRange(
        {
          ...entry,
          startsAt: new Date("2026-09-28T00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAt: new Date("2026-09-28T01:00Z"),
        },
        "Pacific/Honolulu",
      ),
    ).not.toThrow();
  });
});

describe("schedule-date calendar, day availability, and countdowns", () => {
  it("formats calendar days in default and custom locales and handles reversed/open ranges", () => {
    expect(formatCalendarDay("2027-02-28")).toContain("2027");
    expect(formatCalendarDay("2028-02-29", "en-NZ")).toContain("2028");
    expect(
      formatScheduleDayRange(
        {
          startsAt: new Date("2027-05-10T00:00:00Z"),
          endsAt: null,
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: null,
        },
        "UTC",
      ),
    ).toContain("End date unknown");
    expect(
      formatScheduleDayRange(
        {
          startsAt: new Date("2027-05-10T00:00:00Z"),
          endsAt: new Date("2027-05-05T00:00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: "DATE_ONLY",
        },
        "UTC",
      ),
    ).toContain("–");
  });

  it("formats search availability for tomorrow, projected today, and missing end dates", () => {
    const now = new Date("2027-05-01T00:00:00Z");
    expect(
      formatSearchAvailability(
        {
          startsAt: new Date("2027-05-01T04:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
          startsAtPrecision: "EXACT",
          endsAtPrecision: "EXACT",
          status: "PROJECTED",
        },
        now,
        "UTC",
      ),
    ).toBe("Expected today");
    expect(
      formatSearchAvailability(
        {
          startsAt: new Date("2027-05-02T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: "DATE_ONLY",
          status: "OFFICIAL",
        },
        now,
        "UTC",
      ),
    ).toBe("Starts tomorrow");
    expect(
      formatSearchAvailability(
        {
          startsAt: new Date("2027-05-02T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: "DATE_ONLY",
          status: "PROJECTED",
        },
        now,
        "UTC",
      ),
    ).toBe("Expected tomorrow");
    expect(
      formatSearchAvailability(
        {
          startsAt: new Date("2027-04-30T00:00:00Z"),
          endsAt: null,
          startsAtPrecision: "DATE_ONLY",
          endsAtPrecision: null,
          status: "PROJECTED",
        },
        now,
        "UTC",
      ),
    ).toBe("Projected start passed · end unknown");
  });

  it("evaluates formatScheduleDayAvailability across ended, upcoming, today, open-ended, and active states", () => {
    const base = {
      startsAtPrecision: "DATE_ONLY" as const,
      endsAtPrecision: "DATE_ONLY" as const,
      status: "OFFICIAL" as const,
    };
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          startsAt: new Date("2027-04-01T00:00:00Z"),
          endsAt: new Date("2027-04-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Ended", state: "ended" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          status: "PROJECTED",
          startsAt: new Date("2027-04-01T00:00:00Z"),
          endsAt: new Date("2027-04-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Projected period ended", state: "ended" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          startsAt: new Date("2027-05-02T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Starts tomorrow", state: "upcoming" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          status: "PROJECTED",
          startsAt: new Date("2027-05-02T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Expected tomorrow", state: "upcoming" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          startsAt: new Date("2027-05-05T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Starts in 4 days", state: "upcoming" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          status: "PROJECTED",
          startsAt: new Date("2027-05-01T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Expected today", state: "upcoming" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          startsAt: new Date("2027-04-20T00:00:00Z"),
          endsAt: null,
          endsAtPrecision: null,
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Started · end unknown", state: "active" });
    expect(
      formatScheduleDayAvailability(
        {
          ...base,
          status: "PROJECTED",
          startsAt: new Date("2027-04-20T00:00:00Z"),
          endsAt: new Date("2027-05-10T00:00:00Z"),
        },
        "2027-05-01",
        "UTC",
      ),
    ).toEqual({ label: "Expected to be active", state: "active" });
  });

  it("formats planner day countdowns across past, today, and future horizons", () => {
    expect(formatPlannerDayCountdown("2027-05-01", "2027-05-01")).toEqual({
      label: "Today",
      state: "active",
    });
    expect(
      formatPlannerDayCountdown("2027-05-02", "2027-05-01", false),
    ).toEqual({
      label: "Tomorrow",
      state: "upcoming",
    });
    expect(formatPlannerDayCountdown("2027-05-02", "2027-05-01", true)).toEqual(
      {
        label: "Expected tomorrow",
        state: "upcoming",
      },
    );
    expect(
      formatPlannerDayCountdown("2027-05-10", "2027-05-01", false),
    ).toEqual({
      label: "In 9 days",
      state: "upcoming",
    });
    expect(formatPlannerDayCountdown("2027-05-10", "2027-05-01", true)).toEqual(
      {
        label: "Expected in 9 days",
        state: "upcoming",
      },
    );
    expect(formatPlannerDayCountdown("2027-04-30", "2027-05-01")).toEqual({
      label: "Yesterday",
      state: "ended",
    });
    expect(formatPlannerDayCountdown("2027-04-25", "2027-05-01")).toEqual({
      label: "6 days ago",
      state: "ended",
    });
    expect(formatScheduleDate(null, null, "UTC")).toBe("End date unknown");
  });
});
