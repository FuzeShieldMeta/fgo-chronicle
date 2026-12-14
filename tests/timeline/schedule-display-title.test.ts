import { describe, expect, it } from "vitest";
import {
  cleanBannerTitle,
  composeBannerTitle,
  projectedScheduleTitle,
} from "~/shared/schedule-display-title";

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

describe("cleanBannerTitle and composeBannerTitle", () => {
  it("deduplicates overlapping campaign prefixes and removes trailing colons", () => {
    expect(
      cleanBannerTitle(
        "Spring 2027 New Master Support Summoning Campaign: Spring 2027 New Master Support: Morgan / Nitocris",
      ),
    ).toBe(
      "Spring 2027 New Master Support Summoning Campaign: Morgan / Nitocris",
    );

    expect(
      cleanBannerTitle(
        "Spring 2027 New Master Support Summoning Campaign: Spring 2027 New Master Support:",
      ),
    ).toBe("Spring 2027 New Master Support Summoning Campaign");
  });

  it("strips orphaned trailing punctuation without altering clean titles", () => {
    expect(cleanBannerTitle("White Day Spectacles —")).toBe(
      "White Day Spectacles",
    );
    expect(cleanBannerTitle("Avalon le Fae Pickup 2: Morgan")).toBe(
      "Avalon le Fae Pickup 2: Morgan",
    );
  });

  it("avoids double-prefixing campaignName when name overlaps", () => {
    expect(
      composeBannerTitle({
        name: "Spring 2027 New Master Support",
        campaignName: "Spring 2027 New Master Support Summoning Campaign",
      }),
    ).toBe("Spring 2027 New Master Support");

    expect(
      composeBannerTitle({
        name: "Pickup 2",
        campaignName: "Spring 2027 New Master Support Summoning Campaign",
      }),
    ).toBe("Spring 2027 New Master Support Summoning Campaign: Pickup 2");
  });
});
