import { describe, expect, it } from "vitest";

import {
  calendarDayKey,
  calendarDays,
  laneSharePercent,
  layoutSchedule,
  visibleDayIndex,
  type ScheduleInterval,
} from "~/app/timeline/_lib/schedule-layout";

function interval(
  key: string,
  start: string,
  end: string | null,
  category: ScheduleInterval["category"] = "EVENT",
): ScheduleInterval {
  return {
    key,
    category,
    startsAt: new Date(start),
    startsAtPrecision: "EXACT",
    endsAt: end ? new Date(end) : null,
    endsAtPrecision: end ? "EXACT" : null,
  };
}

describe("calendarDayKey", () => {
  it("converts exact timestamps into the display time zone", () => {
    expect(
      calendarDayKey(
        new Date("2026-09-01T23:30:00.000Z"),
        "EXACT",
        "Pacific/Auckland",
      ),
    ).toBe("2026-09-02");
  });

  it("does not shift a date-only source value across UTC+13 and UTC-8 timezones", () => {
    expect(
      calendarDayKey(
        new Date("2026-09-01T00:00:00.000Z"),
        "DATE_ONLY",
        "Pacific/Auckland",
      ),
    ).toBe("2026-09-01");
    expect(
      calendarDayKey(
        new Date("2026-09-01T00:00:00.000Z"),
        "DATE_ONLY",
        "America/Los_Angeles",
      ),
    ).toBe("2026-09-01");
    expect(
      calendarDayKey(
        new Date("2026-09-01T03:00:00.000Z"),
        "EXACT",
        "America/Los_Angeles",
      ),
    ).toBe("2026-08-31");
  });
});

describe("calendarDays", () => {
  it("includes both ends of the range across a leap day", () => {
    expect(calendarDays("2028-02-28", "2028-03-01")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
  });
});

describe("visibleDayIndex", () => {
  it("selects the day nearest the horizontal viewport centre", () => {
    expect(
      visibleDayIndex({
        scrollLeft: 520,
        viewportWidth: 520,
        dayWidth: 52,
        dayCount: 100,
      }),
    ).toBe(15);
  });

  it("clamps the selected day to the schedule", () => {
    expect(
      visibleDayIndex({
        scrollLeft: 5_000,
        viewportWidth: 520,
        dayWidth: 52,
        dayCount: 12,
      }),
    ).toBe(11);
  });
});

describe("laneSharePercent", () => {
  it("compresses every lane in a dense overlap group", () => {
    expect(laneSharePercent(50)).toBe(2);
  });

  it("reserves three lane shares for sparse categories", () => {
    expect(laneSharePercent(0)).toBeCloseTo(100 / 3);
    expect(laneSharePercent(1)).toBeCloseTo(100 / 3);
    expect(laneSharePercent(3)).toBeCloseTo(100 / 3);
    expect(laneSharePercent(4)).toBe(25);
  });

  it("rejects invalid lane counts", () => {
    expect(() => laneSharePercent(-1)).toThrow(
      "lane count must be a non-negative integer",
    );
  });
});

describe("layoutSchedule", () => {
  const options = {
    startDay: "2026-09-01",
    endDay: "2026-09-30",
    timeZone: "UTC",
  };

  it("keeps more than ten overlapping rails visible", () => {
    const result = layoutSchedule(
      Array.from({ length: 12 }, (_, index) =>
        interval(
          `event-${index}`,
          "2026-09-03T00:00:00.000Z",
          "2026-09-12T23:59:59.000Z",
        ),
      ),
      options,
    );

    expect(result[0]?.laneCount).toBe(12);
    expect(result[0]?.items.map(({ lane }) => lane)).toEqual(
      Array.from({ length: 12 }, (_, index) => index),
    );
    expect(
      result[0]?.items.every(({ groupLaneCount }) => groupLaneCount === 12),
    ).toBe(true);
  });

  it("keeps each affected rail narrow for its complete duration", () => {
    const result = layoutSchedule(
      [
        interval(
          "long",
          "2026-09-02T00:00:00.000Z",
          "2026-09-15T23:59:59.000Z",
        ),
        interval(
          "overlap-a",
          "2026-09-04T00:00:00.000Z",
          "2026-09-08T23:59:59.000Z",
        ),
        interval(
          "overlap-b",
          "2026-09-05T00:00:00.000Z",
          "2026-09-09T23:59:59.000Z",
        ),
        interval(
          "overlap-c",
          "2026-09-06T00:00:00.000Z",
          "2026-09-10T23:59:59.000Z",
        ),
        interval(
          "separate",
          "2026-09-20T00:00:00.000Z",
          "2026-09-22T23:59:59.000Z",
        ),
      ],
      options,
    );

    expect(
      result[0]?.items.map(({ key, groupLaneCount }) => ({
        key,
        groupLaneCount,
      })),
    ).toEqual([
      { key: "long", groupLaneCount: 4 },
      { key: "overlap-a", groupLaneCount: 4 },
      { key: "overlap-b", groupLaneCount: 4 },
      { key: "overlap-c", groupLaneCount: 4 },
      { key: "separate", groupLaneCount: 3 },
    ]);
  });

  it("reuses a lane only after the earlier interval's final day", () => {
    const result = layoutSchedule(
      [
        interval(
          "first",
          "2026-09-03T00:00:00.000Z",
          "2026-09-05T23:59:59.000Z",
        ),
        interval(
          "same-day",
          "2026-09-05T12:00:00.000Z",
          "2026-09-06T23:59:59.000Z",
        ),
        interval(
          "later",
          "2026-09-07T00:00:00.000Z",
          "2026-09-08T23:59:59.000Z",
        ),
      ],
      options,
    );

    expect(result[0]?.items.map(({ key, lane }) => ({ key, lane }))).toEqual([
      { key: "first", lane: 0 },
      { key: "same-day", lane: 1 },
      { key: "later", lane: 0 },
    ]);
  });

  it("clips rails to the range and preserves endpoint information", () => {
    const result = layoutSchedule(
      [
        interval(
          "clipped",
          "2026-08-20T00:00:00.000Z",
          "2026-10-10T00:00:00.000Z",
          "INCOME_SOURCE",
        ),
      ],
      options,
    );
    const item = result[2]?.items[0];

    expect(item).toMatchObject({
      startRow: 0,
      endRow: 29,
      startsBeforeRange: true,
      endsAfterRange: true,
    });
  });

  it("allocates lanes independently for each category", () => {
    const result = layoutSchedule(
      [
        interval("event", "2026-09-03T00:00:00.000Z", null, "EVENT"),
        interval(
          "banner",
          "2026-09-03T00:00:00.000Z",
          null,
          "SUMMONING_CAMPAIGN",
        ),
      ],
      options,
    );

    expect(result[0]?.laneCount).toBe(1);
    expect(result[1]?.laneCount).toBe(1);
    expect(result[2]?.laneCount).toBe(0);
  });

  it("preserves exact handover chains when a longer banner starts later in the same window", () => {
    const result = layoutSchedule(
      [
        interval(
          "caster2",
          "2027-03-31T04:00:00.000Z",
          "2027-04-07T03:59:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        interval(
          "evoc11",
          "2027-04-04T04:00:00.000Z",
          "2027-04-13T03:59:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        interval(
          "foreigner",
          "2027-04-07T04:00:00.000Z",
          "2027-04-14T03:59:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        interval(
          "31m-dl",
          "2027-04-09T04:00:00.000Z",
          "2027-04-23T03:59:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        interval(
          "berserker1",
          "2027-04-14T04:00:00.000Z",
          "2027-04-21T03:59:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
      ],
      {
        startDay: "2027-03-25",
        endDay: "2027-04-30",
        timeZone: "Pacific/Auckland",
        getPriority: () => 1,
        allowSameDayHandover: true,
      },
    );

    const summon = result.find(
      ({ category }) => category === "SUMMONING_CAMPAIGN",
    )!;
    const laneOf = (key: string) =>
      summon.items.find((item) => item.key === key)?.lane;

    expect(laneOf("foreigner")).toBe(laneOf("caster2"));
    expect(laneOf("berserker1")).toBe(laneOf("foreigner"));
    expect(laneOf("31m-dl")).not.toBe(laneOf("caster2"));
  });

  it("computes fractional day positions for exact timestamps and full-day bounds for date-only entries", () => {
    const result = layoutSchedule(
      [
        interval(
          "exact",
          "2026-09-03T06:00:00.000Z",
          "2026-09-05T18:00:00.000Z",
        ),
        {
          key: "date-only",
          category: "EVENT",
          startsAt: new Date("2026-09-03T00:00:00.000Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAt: new Date("2026-09-05T00:00:00.000Z"),
          endsAtPrecision: "DATE_ONLY",
        },
      ],
      options,
    );

    const exact = result[0]!.items.find((item) => item.key === "exact")!;
    const dateOnly = result[0]!.items.find((item) => item.key === "date-only")!;

    expect(exact.startDayFraction).toBeCloseTo(0.25, 3);
    expect(exact.endDayFraction).toBeCloseTo(0.75, 3);
    expect(dateOnly.startDayFraction).toBe(0);
    expect(dateOnly.endDayFraction).toBe(1);
  });

  it("toggles same-day handover lane reuse via allowSameDayHandover", () => {
    const items = [
      interval("first", "2026-09-01T04:00:00.000Z", "2026-09-05T03:59:00.000Z"),
      interval(
        "second",
        "2026-09-05T04:00:00.000Z",
        "2026-09-10T03:59:00.000Z",
      ),
    ];
    const withHandover = layoutSchedule(items, {
      ...options,
      allowSameDayHandover: true,
    })[0]!;
    const withoutHandover = layoutSchedule(items, {
      ...options,
      allowSameDayHandover: false,
    })[0]!;

    expect(withHandover.laneCount).toBe(1);
    expect(withHandover.items.map(({ lane }) => lane)).toEqual([0, 0]);
    expect(withoutHandover.laneCount).toBe(2);
    expect(withoutHandover.items.map(({ lane }) => lane)).toEqual([0, 1]);
  });

  it("packs higher-priority Paid, Wishlisted, Planned, Lotto, Story, and Raid items into top lanes stably", () => {
    type PriorityItem = ScheduleInterval & { priority: number };
    const entries: PriorityItem[] = [
      {
        ...interval(
          "regular-event",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "EVENT",
        ),
        priority: 2,
      },
      {
        ...interval(
          "lotto-event",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "EVENT",
        ),
        priority: 0,
      },
      {
        ...interval(
          "story-event",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "EVENT",
        ),
        priority: 0,
      },
      {
        ...interval(
          "raid-event",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "EVENT",
        ),
        priority: 0,
      },
      {
        ...interval(
          "standard-banner",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        priority: 1,
      },
      {
        ...interval(
          "paid-banner",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        priority: 0,
      },
      {
        ...interval(
          "wishlisted-banner",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        priority: 0,
      },
      {
        ...interval(
          "planned-banner",
          "2026-09-02T00:00:00.000Z",
          "2026-09-10T00:00:00.000Z",
          "SUMMONING_CAMPAIGN",
        ),
        priority: 0,
      },
    ];
    const result = layoutSchedule(entries, {
      ...options,
      getPriority: (item) => item.priority,
    });
    const events = result.find(({ category }) => category === "EVENT")!;
    const banners = result.find(
      ({ category }) => category === "SUMMONING_CAMPAIGN",
    )!;

    const eventLane = (key: string) =>
      events.items.find((i) => i.key === key)!.lane;
    const bannerLane = (key: string) =>
      banners.items.find((i) => i.key === key)!.lane;

    expect(eventLane("lotto-event")).toBeLessThan(eventLane("regular-event"));
    expect(eventLane("story-event")).toBeLessThan(eventLane("regular-event"));
    expect(eventLane("raid-event")).toBeLessThan(eventLane("regular-event"));
    expect(bannerLane("paid-banner")).toBeLessThan(
      bannerLane("standard-banner"),
    );
    expect(bannerLane("wishlisted-banner")).toBeLessThan(
      bannerLane("standard-banner"),
    );
    expect(bannerLane("planned-banner")).toBeLessThan(
      bannerLane("standard-banner"),
    );
  });
});

describe("schedule-layout boundary and error guards", () => {
  it("validates laneSharePercent, calendarDays, visibleDayIndex, and layoutSchedule options", () => {
    expect(() => laneSharePercent(-1)).toThrow();
    expect(() => laneSharePercent(1.5)).toThrow();
    expect(laneSharePercent(0)).toBeCloseTo(100 / 3, 5);
    expect(laneSharePercent(5)).toBe(20);

    expect(() => calendarDays("2027-05-10", "2027-05-01")).toThrow();
    expect(() => calendarDays("invalid", "2027-05-01")).toThrow();
    expect(() => calendarDays("2027-99-99", "2027-05-01")).toThrow();

    expect(() =>
      visibleDayIndex({
        scrollLeft: 0,
        viewportWidth: 500,
        dayWidth: 0,
        dayCount: 10,
      }),
    ).toThrow(RangeError);
    expect(() =>
      visibleDayIndex({
        scrollLeft: 0,
        viewportWidth: 500,
        dayWidth: 40,
        dayCount: -1,
      }),
    ).toThrow(RangeError);
    expect(
      visibleDayIndex({
        scrollLeft: 0,
        viewportWidth: 500,
        dayWidth: 40,
        dayCount: 0,
      }),
    ).toBe(-1);

    expect(() =>
      layoutSchedule([], {
        startDay: "2027-05-10",
        endDay: "2027-05-01",
        timeZone: "UTC",
      }),
    ).toThrow();
  });

  it("handles preserveChronologicalOrder and DATE_ONLY boundaries", () => {
    const result = layoutSchedule(
      [
        {
          key: "b",
          category: "EVENT",
          startsAt: new Date("2027-05-01T00:00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAt: new Date("2027-05-03T00:00:00Z"),
          endsAtPrecision: "DATE_ONLY",
        },
        {
          key: "a",
          category: "EVENT",
          startsAt: new Date("2027-05-01T00:00:00Z"),
          startsAtPrecision: "DATE_ONLY",
          endsAt: null,
          endsAtPrecision: null,
        },
      ],
      {
        startDay: "2027-05-01",
        endDay: "2027-05-05",
        timeZone: "UTC",
        preserveChronologicalOrder: true,
      },
    );
    const eventItems = result.find((c) => c.category === "EVENT")?.items ?? [];
    expect(eventItems).toHaveLength(2);
    expect(
      calendarDayKey(
        new Date("2027-05-01T23:00:00Z"),
        "DATE_ONLY",
        "Pacific/Auckland",
      ),
    ).toBe("2027-05-01");
  });
});

describe("schedule-layout priority ordering and handover reservation branches", () => {
  it("orders by priority with preserveChronologicalOrder and 5-day/10-day priority windows", () => {
    const items = [
      interval("short-low", "2027-05-01T00:00:00Z", "2027-05-04T00:00:00Z"),
      interval("long-high", "2027-05-02T00:00:00Z", "2027-05-20T00:00:00Z"),
      interval("long-low", "2027-05-02T00:00:00Z", "2027-05-15T00:00:00Z"),
      interval("later-window", "2027-05-10T00:00:00Z", "2027-05-12T00:00:00Z"),
    ];
    const priority = (i: ScheduleInterval) => (i.key.includes("high") ? 0 : 1);

    const chrono = layoutSchedule(items, {
      startDay: "2027-05-01",
      endDay: "2027-05-25",
      timeZone: "UTC",
      preserveChronologicalOrder: true,
      getPriority: priority,
    });
    expect(chrono[0]!.items.map((i) => i.key)[0]).toBe("long-high");

    const windowed = layoutSchedule(items, {
      startDay: "2027-05-01",
      endDay: "2027-05-25",
      timeZone: "UTC",
      preserveChronologicalOrder: false,
      getPriority: priority,
      allowSameDayHandover: true,
    });
    expect(windowed[0]!.items).toHaveLength(4);
  });

  it("reserves a lane for a pending exact handover and allows reverse same-day handover", () => {
    const items = [
      interval("first", "2027-05-01T00:00:00Z", "2027-05-05T04:00:00Z"),
      // High priority interval starting later on May 6, sorted before pending-handover
      interval("high-late", "2027-05-06T12:00:00Z", "2027-05-18T00:00:00Z"),
      // Pending exact handover 1h after "first" ends on May 5
      interval(
        "pending-handover",
        "2027-05-05T05:00:00Z",
        "2027-05-08T00:00:00Z",
      ),
      // Earlier interval placed after a later-starting same-day interval via priority
      interval(
        "reverse-before",
        "2027-05-01T00:00:00Z",
        "2027-05-06T10:00:00Z",
      ),
    ];
    const result = layoutSchedule(items, {
      startDay: "2027-05-01",
      endDay: "2027-05-20",
      timeZone: "UTC",
      allowSameDayHandover: true,
      getPriority: (i) => (i.key === "first" || i.key === "high-late" ? 0 : 1),
    });
    const byKey = new Map(result[0]!.items.map((i) => [i.key, i]));
    expect(byKey.get("first")!.lane).toBe(byKey.get("pending-handover")!.lane);
  });
});
