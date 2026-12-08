import { describe, expect, it } from "vitest";

import {
  mergeContiguousTimelineWindows,
  prioritiseTimelineWindowIndexes,
  timelineWindowAt,
  timelineWindows,
} from "~/app/timeline/_lib/progressive-timeline";

describe("timelineWindows", () => {
  it("uses one month first and three months afterwards", () => {
    expect(timelineWindows("2026-09-14")).toEqual([
      { index: 0, fromDay: "2026-09-14", throughDay: "2026-10-13" },
      { index: 1, fromDay: "2026-10-14", throughDay: "2027-01-13" },
      { index: 2, fromDay: "2027-01-14", throughDay: "2027-04-13" },
      { index: 3, fromDay: "2027-04-14", throughDay: "2027-07-13" },
      { index: 4, fromDay: "2027-07-14", throughDay: "2027-10-13" },
      { index: 5, fromDay: "2027-10-14", throughDay: "2028-01-13" },
      { index: 6, fromDay: "2028-01-14", throughDay: "2028-04-13" },
      { index: 7, fromDay: "2028-04-14", throughDay: "2028-07-13" },
      { index: 8, fromDay: "2028-07-14", throughDay: "2028-09-14" },
    ]);
  });

  it("clamps month-end boundaries without drifting", () => {
    const windows = timelineWindows("2027-01-31");

    expect(windows[0]).toEqual({
      index: 0,
      fromDay: "2027-01-31",
      throughDay: "2027-02-27",
    });
    expect(windows[1]).toEqual({
      index: 1,
      fromDay: "2027-02-28",
      throughDay: "2027-05-30",
    });
    expect(windows[2]?.fromDay).toBe("2027-05-31");
    expect(windows.at(-1)?.throughDay).toBe("2029-01-31");
  });

  it("handles a leap-day schedule start", () => {
    const windows = timelineWindows("2028-02-29");

    expect(windows[0]?.throughDay).toBe("2028-03-28");
    expect(windows.at(-1)?.throughDay).toBe("2030-02-28");
  });

  it("rejects invalid days and unavailable indexes", () => {
    expect(() => timelineWindows("2026-02-30")).toThrow("Invalid calendar day");
    expect(() => timelineWindowAt("2026-09-14", 9)).toThrow(
      "Timeline window 9 is outside the schedule",
    );
  });
});

describe("prioritiseTimelineWindowIndexes", () => {
  it("loads saved-session windows first, then the remaining windows in order", () => {
    expect(
      prioritiseTimelineWindowIndexes({
        scheduleStartDay: "2026-09-14",
        loadedIndexes: new Set([0, 3]),
        sessionDays: ["2028-08-01", "2027-03-02", "2030-01-01"],
      }),
    ).toEqual([2, 8, 1, 4, 5, 6, 7]);
  });
});

describe("mergeContiguousTimelineWindows", () => {
  const first = {
    index: 0,
    fromDay: "2026-09-14",
    throughDay: "2026-10-13",
    entries: [{ key: "event:a", value: 1 }],
    incomeContributions: [{ id: "reward:a", value: 1 }],
  };

  it("does not expose a future window across a gap", () => {
    const merged = mergeContiguousTimelineWindows(
      new Map([
        [0, first],
        [
          2,
          {
            index: 2,
            fromDay: "2027-01-14",
            throughDay: "2027-04-13",
            entries: [{ key: "event:c", value: 3 }],
            incomeContributions: [{ id: "reward:c", value: 3 }],
          },
        ],
      ]),
    );

    expect(merged.throughDay).toBe("2026-10-13");
    expect(merged.entries.map((entry) => entry.key)).toEqual(["event:a"]);
  });

  it("merges a complete prefix and removes overlap duplicates", () => {
    const merged = mergeContiguousTimelineWindows(
      new Map([
        [0, first],
        [
          1,
          {
            index: 1,
            fromDay: "2026-10-14",
            throughDay: "2027-01-13",
            entries: [
              { key: "event:a", value: 1 },
              { key: "event:b", value: 2 },
            ],
            incomeContributions: [
              { id: "reward:a", value: 1 },
              { id: "reward:b", value: 2 },
            ],
          },
        ],
      ]),
    );

    expect(merged.throughDay).toBe("2027-01-13");
    expect(merged.entries.map((entry) => entry.key)).toEqual([
      "event:a",
      "event:b",
    ]);
    expect(merged.incomeContributions.map((reward) => reward.id)).toEqual([
      "reward:a",
      "reward:b",
    ]);
  });
});
