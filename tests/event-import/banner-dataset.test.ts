import { describe, expect, it } from "vitest";
import {
  bannerDatasetSchema,
  bannerSourceKey,
  bannerPublicationTiming,
} from "~/server/services/banner-dataset";
const common = {
  name: "QA Pickup",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: [{ id: 1, name: "QA Rider", class: "Rider", soloRateUp: false }],
};
const exact = {
  ...common,
  sourceKey: "publisher:JP:qa:pickup:1",
  sourceUrl: "https://news.fate-go.jp/2025/example_pu/",
  timePrecision: "EXACT",
  startsAt: "2027-04-02T18:00:00+09:00",
  endsAt: "2027-04-23T12:59:00+09:00",
};
const legacy = { ...common, startDate: "2027-04-02", endDate: "2027-04-23" };
const parse = (value: unknown) =>
  bannerDatasetSchema.parse({ banners: [value] }).banners[0]!;
describe("source-neutral banner dataset", () => {
  it("retains legacy sheet identities and date-only precision", () => {
    const banner = parse(legacy);
    expect(bannerSourceKey(banner)).toBe("qa pickup:2027-04-02:2027-04-23");
    expect(bannerPublicationTiming(banner)).toEqual({
      startsAt: "2027-04-02T00:00:00Z",
      endsAt: "2027-04-23T00:00:00Z",
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      sourceUrl: null,
    });
  });
  it("canonicalizes exact offsets without changing instants or minute endpoints", () => {
    const banner = parse(exact);
    expect(bannerPublicationTiming(banner)).toEqual({
      startsAt: "2027-04-02T09:00:00.000Z",
      endsAt: "2027-04-23T03:59:00.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      sourceUrl: exact.sourceUrl,
    });
  });
  it("preserves explicit identity when source names and times are corrected", () => {
    expect(
      bannerSourceKey(
        parse({
          ...exact,
          name: "Corrected",
          startsAt: "2027-04-03T09:00:00Z",
        }),
      ),
    ).toBe(bannerSourceKey(parse(exact)));
  });
  it.each([
    { ...exact, startsAt: "2027-02-30T09:00:00Z" },
    { ...exact, endsAt: "2027-04-02T18:59:00+14:00" },
    { ...exact, startsAt: "2027-04-02T18:00:00" },
    { ...exact, startsAt: "2027-04-02T18:00:00+99:99" },
    { ...exact, sourceKey: "publisher:JP:" },
    { ...exact, sourceUrl: "ftp://example.test/notice" },
    { ...exact, sourceUrl: "https://user:password@example.test/notice" },
    { ...exact, sourceKey: "name:2027-04-02:2027-04-23" },
    { ...exact, sourceKey: "publisher:NA:qa:pickup:1" },
    { ...exact, sourceUrl: undefined },
    { ...exact, status: "OFFICIAL" },
    { ...exact, startDate: legacy.startDate, endDate: legacy.endDate },
    { ...legacy, startsAt: exact.startsAt },
  ])("rejects invalid or mixed contracts before publication %#", (value) =>
    expect(() => parse(value)).toThrow(),
  );
  it("compares offsets as instants rather than lexical timestamps", () => {
    expect(() =>
      parse({
        ...exact,
        startsAt: "2027-04-02T18:00:00+09:00",
        endsAt: "2027-04-02T12:00:00Z",
      }),
    ).not.toThrow();
  });
  it.each([exact, legacy])(
    "retains null end precision for an open interval %#",
    (value) => {
      const open =
        "startsAt" in value
          ? { ...value, endsAt: null }
          : { ...value, endDate: null };
      expect(bannerPublicationTiming(parse(open))).toMatchObject({
        endsAt: null,
        endsAtPrecision: null,
      });
    },
  );
  it("rejects duplicate explicit identities despite different names or dates", () => {
    expect(() =>
      bannerDatasetSchema.parse({
        banners: [
          exact,
          {
            ...exact,
            name: "Different",
            startsAt: "2027-04-03T18:00:00+09:00",
          },
        ],
      }),
    ).toThrow();
  });
  it("allows legacy and exact records together while preserving their identities", () => {
    const parsed = bannerDatasetSchema.parse({ banners: [exact, legacy] });
    expect(parsed.banners.map(bannerSourceKey)).toEqual([
      exact.sourceKey,
      "qa pickup:2027-04-02:2027-04-23",
    ]);
  });
});
