import { describe, it, expect } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  compareJpBannerEvidence,
  JP_BANNER_COMPARISON_LIMITS,
} from "~/server/services/jp-banner-comparison";
const url = "https://news.fate-go.jp/2025/example_pu/";
const servant = { id: 1, name: "架空", class: "Rider", soloRateUp: false };
const legacy = {
  name: "Legacy QA",
  startDate: "2027-01-01",
  endDate: "2027-01-15",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: [servant, { ...servant, id: 2, name: "Other" }],
};
const baseline = { banners: [legacy] };
async function report() {
  return inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const source = input instanceof Request ? input.url : input.toString();
        if (source.includes("api.atlasacademy.io"))
          return Response.json([
            {
              collectionNo: 1,
              name: "架空",
              originalName: "架空",
              rarity: 5,
              className: "rider",
            },
          ]);
        return new Response(
          '<div class="article"><h2 class="title">架空ピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年1月1日 18:00～1月15日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>',
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
}
describe("read-only partial banner comparison", () => {
  it("reports possible overlaps without confirming identity or removing unsupported baseline members", async () => {
    const compared = compareJpBannerEvidence(await report(), baseline);
    expect(compared).toMatchObject({
      identityConfirmed: false,
      publicationAllowed: false,
      examinedWindows: 1,
      retainedMatches: 1,
    });
    expect(compared.windows[0]).toMatchObject({
      status: "POSSIBLE_MATCHES",
      rosterComplete: false,
      matches: [
        {
          identityConfirmed: false,
          basis: "KNOWN_SERVANT_OVERLAP_ONLY",
          sharedServantIds: [1],
          baselineServantIdsWithoutSourceEvidence: [2],
          timingDifference: null,
        },
      ],
    });
    expect(compared.windows[0]!.matches[0]!.baselineTiming).toEqual({
      startDate: legacy.startDate,
      endDate: legacy.endDate,
      timePrecision: "DATE_ONLY",
    });
    expect(compared.windows[0]!.matches[0]!.baselineContentHash).toMatch(
      /^[a-f0-9]{64}$/,
    );
  });
  it("compares exact instants without treating date-only clocks as midnight", async () => {
    const r = await report();
    const startsAt =
      r.articles[0]!.inspection!.naProjection!.windows[0]!.projectedStartsAt!;
    const endsAt =
      r.articles[0]!.inspection!.naProjection!.windows[0]!.projectedEndsAt!;
    const exact = {
      name: legacy.name,
      status: legacy.status,
      sourceSchedule: legacy.sourceSchedule,
      servants: legacy.servants,
      timePrecision: "EXACT",
      sourceKey: "publisher:JP:qa:1",
      sourceUrl: url,
      startsAt,
      endsAt,
    };
    expect(
      compareJpBannerEvidence(r, { banners: [exact] }).windows[0]!.matches[0]!
        .timingDifference,
    ).toEqual({
      projectedMinusBaselineStartMs: 0,
      projectedMinusBaselineEndMs: 0,
    });
  });
  it("does not use names or dates as evidence of a match", async () => {
    const r = await report();
    expect(
      compareJpBannerEvidence(r, {
        banners: [
          {
            ...legacy,
            name: "架空ピックアップ召喚",
            servants: [{ ...servant, id: 3 }],
          },
        ],
      }).windows[0],
    ).toMatchObject({ status: "NO_OVERLAP_IN_BASELINE", matches: [] });
  });
  it("keeps ambiguous overlaps as separate unconfirmed possibilities", async () => {
    const compared = compareJpBannerEvidence(await report(), {
      banners: [legacy, { ...legacy, name: "Another QA" }],
    });
    expect(compared.windows[0]!.matches).toHaveLength(2);
    expect(
      compared.windows[0]!.matches.every((match) => !match.identityConfirmed),
    ).toBe(true);
  });
  it("orders equally overlapping possibilities by fewer unsupported roster members, not a guessed identity", async () => {
    const compared = compareJpBannerEvidence(await report(), {
      banners: [legacy, { ...legacy, name: "Focused QA", servants: [servant] }],
    });
    expect(compared.windows[0]!.matches[0]).toMatchObject({
      baselineName: "Focused QA",
      baselineStatus: "PROJECTED",
      baselineSourceSchedule: "JP",
      identityConfirmed: false,
    });
  });
  it("holds restricted, incomplete and unprojected evidence", async () => {
    for (const kind of ["RESTRICTED_SUMMON_CONTENT", "UNRESOLVED"] as const) {
      const r = await report();
      r.articles[0]!.inspection!.kind = kind;
      expect(compareJpBannerEvidence(r, baseline).windows[0]).toMatchObject({
        status: "HELD",
        matches: [],
      });
    }
    const r = await report();
    r.articles[0]!.inspection!.naProjection = null;
    expect(compareJpBannerEvidence(r, baseline).windows[0]!.issues).toContain(
      "PROJECTED_TIME_UNAVAILABLE",
    );
  });
  it("requires actual pickup membership and keeps a partial source's remaining gaps", async () => {
    const r = await report();
    const inspection = r.articles[0]!.inspection!;
    expect(
      compareJpBannerEvidence(r, baseline).windows[0]!.sourcePendingEvidence,
    ).toEqual(inspection.schedule.pendingEvidence);
    inspection.pickupEvidence!.windows[0]!.associations = [];
    expect(compareJpBannerEvidence(r, baseline).windows[0]!.issues).toContain(
      "NO_VERIFIED_PICKUP_MEMBERSHIP",
    );
  });
  it("bounds output globally and per window without hiding truncation", async () => {
    const r = await report();
    const window = r.articles[0]!.inspection!.pickupEvidence!.windows[0]!;
    r.articles[0]!.inspection!.pickupEvidence!.windows = Array.from(
      { length: JP_BANNER_COMPARISON_LIMITS.maxWindows + 1 },
      () => ({ ...window }),
    );
    const many = {
      banners: Array.from({ length: 11 }, (_, i) => ({
        ...legacy,
        name: `QA ${i}`,
      })),
    };
    const compared = compareJpBannerEvidence(r, many);
    expect(compared).toMatchObject({
      comparisonLimited: true,
      unexaminedWindows: 1,
      retainedMatches: JP_BANNER_COMPARISON_LIMITS.maxMatches,
    });
    expect(compared.windows[0]!.matches).toHaveLength(
      JP_BANNER_COMPARISON_LIMITS.maxMatchesPerWindow,
    );
    expect(compared.windows[0]!.matchesLimited).toBe(true);
  });
  it("validates baseline datasets and does not mutate either input", async () => {
    const r = await report();
    const before = JSON.stringify(r);
    const original = JSON.stringify(baseline);
    expect(() => compareJpBannerEvidence(r, { banners: [] })).toThrow();
    compareJpBannerEvidence(r, baseline);
    expect(JSON.stringify(r)).toBe(before);
    expect(JSON.stringify(baseline)).toBe(original);
  });
});
