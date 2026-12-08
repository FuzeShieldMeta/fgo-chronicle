import { describe, expect, it } from "vitest";
import {
  bannerDatasetSchema,
  bannerPublicationTiming,
} from "~/server/services/banner-dataset";
import { parseEventDataset } from "../../scripts/lib/event-dataset.mjs";
import { dateEvidenceSchema } from "~/server/services/date-confirmation";

const common = {
  name: "Format contract pickup",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: [{ id: 1, name: "QA Rider", class: "Rider", soloRateUp: false }],
};
const exact = {
  ...common,
  sourceKey: "publisher:JP:format-contract",
  sourceUrl: "https://news.fate-go.jp/2025/example_pu/?value=a%2Fb#schedule",
  timePrecision: "EXACT",
  startsAt: "2027-04-02T18:00:00+09:00",
  endsAt: "2027-04-23T12:59:00+09:00",
};
const parseBanner = (value: unknown) =>
  bannerDatasetSchema.parse({ banners: [value] }).banners[0]!;

describe("application date and URL format contracts", () => {
  it("accepts explicit banner offsets and preserves the evidence URL while publishing UTC instants", () => {
    expect(bannerPublicationTiming(parseBanner(exact))).toEqual({
      startsAt: "2027-04-02T09:00:00.000Z",
      endsAt: "2027-04-23T03:59:00.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      sourceUrl: exact.sourceUrl,
    });
  });
  it.each([
    "2027-02-30T09:00:00Z",
    "2027-04-02T18:00:00",
    "2027-04-02T18:00:00+99:99",
  ])(
    "rejects invalid or timezone-free exact banner instants: %s",
    (startsAt) => {
      expect(() => parseBanner({ ...exact, startsAt })).toThrow();
    },
  );
  it.each([
    "ftp://example.test/source",
    "https://user:password@example.test/source",
    "/relative/source",
  ])("retains the exact-banner HTTPS evidence restriction: %s", (sourceUrl) => {
    expect(() => parseBanner({ ...exact, sourceUrl })).toThrow();
  });
  it("keeps leap-day sheet records date-only and rejects impossible calendar dates", () => {
    const banner = parseBanner({
      ...common,
      startDate: "2028-02-29",
      endDate: null,
    });
    expect(bannerPublicationTiming(banner)).toMatchObject({
      startsAt: "2028-02-29T00:00:00Z",
      endsAt: null,
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: null,
    });
    expect(() =>
      parseBanner({ ...common, startDate: "2027-02-29", endDate: null }),
    ).toThrow();
  });
  it("retains UTC-only event timestamps and nullable original boundaries", () => {
    const input = {
      schemaVersion: 1,
      generatedAt: "2026-10-29T00:00:00Z",
      review: {
        status: "NEEDS_REVIEW",
        reviewedAt: null,
        note: "Synthetic validation fixture",
      },
      sources: [
        {
          sourceKey: "qa:source",
          type: "WIKI",
          region: "JP",
          url: "https://example.test/source",
          retrievedAt: "2026-10-29T00:00:00Z",
          contentHash: null,
        },
      ],
      families: [],
      events: [
        {
          sourceKey: "qa:event",
          familySourceKey: null,
          evidenceSourceKey: "qa:source",
          name: "QA event",
          type: "CAMPAIGN",
          startsAt: "2027-01-01T04:00:00Z",
          startsAtPrecision: "EXACT",
          endsAt: null,
          endsAtPrecision: null,
          status: "PROJECTED",
          sourceUrl: "https://example.test/source",
          sourceRegion: "JP",
          sourceStartsAt: null,
          sourceEndsAt: null,
        },
      ],
      rewardSources: [],
      issues: [],
    };
    expect(parseEventDataset(input).events[0]).toMatchObject({
      startsAt: "2027-01-01T04:00:00Z",
      endsAt: null,
      sourceStartsAt: null,
      sourceEndsAt: null,
    });
    expect(() =>
      parseEventDataset({ ...input, generatedAt: "2026-10-29T09:00:00+09:00" }),
    ).toThrow();
  });
  it("keeps Date-object evidence separate from ISO string validation", () => {
    const retrievedAt = new Date("2026-10-29T00:00:00Z");
    const input = {
      sourceKind: "PUBLISHER_ANNOUNCEMENT",
      sourceUrl: "https://webview.fate-go.us/iframe/qa/",
      sourceRecordId: "qa",
      sourceRegion: "NA",
      retrievedAt,
      contentHash: `sha256:${"a".repeat(64)}`,
      confirmedStartsAt: new Date("2026-11-01T04:00:00Z"),
      confirmedStartPrecision: "EXACT",
      confirmedEndsAt: null,
      confirmedEndPrecision: null,
    };
    expect(dateEvidenceSchema.parse(input).retrievedAt).toEqual(retrievedAt);
    expect(() =>
      dateEvidenceSchema.parse({
        ...input,
        retrievedAt: retrievedAt.toISOString(),
      }),
    ).toThrow();
  });
});
