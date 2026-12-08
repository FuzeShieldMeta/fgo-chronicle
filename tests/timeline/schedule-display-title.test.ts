import { describe, expect, it } from "vitest";
import { projectedScheduleTitle } from "~/shared/schedule-display-title";

describe("projectedScheduleTitle", () => {
  it("shifts explicit JP campaign years by +2 for projected JP -> Global events", () => {
    expect(
      projectedScheduleTitle("New Year Campaign 2025", {
        status: "PROJECTED",
        sourceRegion: "JP",
        startsAt: new Date("2027-01-01T08:00:00.000Z"),
        sourceStartsAt: new Date("2024-12-31T15:00:00.000Z"),
      }),
    ).toBe("New Year Campaign 2027");

    expect(
      projectedScheduleTitle("January 2025 Event Pre-Release Campaign", {
        status: "PROJECTED",
        sourceRegion: "JP",
        startsAt: new Date("2027-01-10T08:00:00.000Z"),
        sourceStartsAt: new Date("2025-01-10T09:00:00.000Z"),
      }),
    ).toBe("January 2027 Event Pre-Release Campaign");

    expect(
      projectedScheduleTitle("New Year Countdown 2025", {
        status: "PROJECTED",
        sourceRegion: "JP",
        startsAt: new Date("2026-12-26T08:00:00.000Z"),
        sourceStartsAt: new Date("2024-12-26T09:00:00.000Z"),
      }),
    ).toBe("New Year Countdown 2027");
  });

  it("preserves anniversary numbering, year ranges, and curated/official NA titles", () => {
    expect(
      projectedScheduleTitle("Fate/Grand Order 10th Anniversary", {
        status: "PROJECTED",
        sourceRegion: "JP",
        startsAt: new Date("2027-07-04T08:00:00.000Z"),
        sourceStartsAt: new Date("2025-07-30T09:00:00.000Z"),
      }),
    ).toBe("Fate/Grand Order 10th Anniversary");

    expect(
      projectedScheduleTitle("2024-2025 Retrospective Campaign", {
        status: "PROJECTED",
        sourceRegion: "JP",
        startsAt: new Date("2027-01-05T08:00:00.000Z"),
        sourceStartsAt: new Date("2025-01-05T09:00:00.000Z"),
      }),
    ).toBe("2024-2025 Retrospective Campaign");

    expect(
      projectedScheduleTitle("New Year Campaign 2025", {
        status: "OFFICIAL",
        sourceRegion: "NA",
        startsAt: new Date("2025-01-01T08:00:00.000Z"),
      }),
    ).toBe("New Year Campaign 2025");

    expect(
      projectedScheduleTitle("New Year Campaign 2025", {
        status: "CURATED",
        sourceRegion: "JP",
        startsAt: new Date("2027-01-01T08:00:00.000Z"),
        sourceStartsAt: new Date("2025-01-01T00:00:00.000Z"),
      }),
    ).toBe("New Year Campaign 2025");
  });
});
