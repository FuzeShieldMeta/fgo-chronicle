import { expect, it } from "vitest";
import { effectiveBanner } from "~/server/services/effective-schedule";
it("changes displayed region only with an accepted official Global boundary and leaves source data intact", () => {
  const source = {
    startsAt: new Date("2027-01-01"),
    endsAt: new Date("2027-01-10"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "OFFICIAL",
    updatedAt: new Date(),
    sourceRegion: "JP",
  } as const;
  expect(effectiveBanner(source).sourceRegion).toBe("JP");
  const overlay = {
    ...source,
    startStatus: "OFFICIAL",
    endStatus: "OFFICIAL",
    sourceUrl: "https://webview.fate-go.us/2026/test/",
    retrievedAt: new Date(),
  } as const;
  expect(
    effectiveBanner({ ...source, dateOverlay: overlay }).sourceRegion,
  ).toBe("NA");
  expect(
    effectiveBanner({
      ...source,
      dateOverlay: { ...overlay, startStatus: "CURATED", endStatus: "CURATED" },
    }).sourceRegion,
  ).toBe("JP");
  expect(source.sourceRegion).toBe("JP");
});
