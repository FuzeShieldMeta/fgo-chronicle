import { describe, expect, it } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  compareJpBannerEvidence,
  JP_BANNER_COMPARISON_LIMITS,
} from "~/server/services/jp-banner-comparison";
import { JP_BANNER_SERVANT_SOURCE } from "~/server/services/jp-banner-servants";

const url = "https://news.fate-go.jp/2025/section_test_pu/";
const rows = [
  {
    collectionNo: 990001,
    name: "刑部姫",
    originalName: "刑部姫",
    rarity: 5,
    className: "assassin",
  },
  {
    collectionNo: 990002,
    name: "アルトリア・ペンドラゴン",
    originalName: "アルトリア・ペンドラゴン",
    rarity: 5,
    className: "saber",
  },
  {
    collectionNo: 990003,
    name: "アルトリア・ペンドラゴン",
    originalName: "アルトリア・ペンドラゴン",
    rarity: 5,
    className: "lancer",
  },
];
const servant = {
  id: 990001,
  name: "Synthetic",
  class: "Assassin",
  soloRateUp: false,
};
const banner = {
  name: "Synthetic baseline",
  startDate: "2027-02-01",
  endDate: "2027-03-10",
  status: "PROJECTED",
  sourceSchedule: "JP",
  servants: [servant],
};
const baseline = { banners: [banner] };
async function report(
  names = ["刑部姫"],
  options: {
    resolve?: boolean;
    date?: string;
    paragraph?: boolean;
    failCatalogue?: boolean;
  } = {},
) {
  return inventoryJpBannerAnnouncements(
    {
      articleUrls: [url],
      resolveServants: options.resolve ?? true,
      projectNa: true,
    },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : input.toString();
        if (address === JP_BANNER_SERVANT_SOURCE) {
          if (options.failCatalogue)
            throw new Error("Offline fixture unavailable");
          return Response.json(rows);
        }
        if (address !== url) throw new Error("Uncached request forbidden");
        return new Response(
          `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2025年2月12日 18:00～3月5日 12:59</p>${options.paragraph ? "<p>期間限定サーヴァント「★5(SSR)刑部姫」をピックアップ！</p>" : ""}<div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">${options.date ?? "2025年2月14日 18:00～3月5日 12:59"}</p><p><span class="tips">恒常サーヴァント</span></p>${names.map((name) => `<div class="heading_ttl"><span class="hd_text">${name}</span></div>`).join("")}<p><span class="tips">期間限定概念礼装</span></p></div></div>`,
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
}
function sectionWindow(result: ReturnType<typeof compareJpBannerEvidence>) {
  return result.windows.find(
    (window) => window.evidenceKind === "HTML_PICKUP_SECTION",
  )!;
}
describe("HTML sections in read-only baseline comparison", () => {
  it("compares unique catalogue names without declaring pickup membership, roster completeness or banner identity", async () => {
    const r = await report();
    const section = r.articles[0]!.inspection!.htmlPickupSections.sections[0]!;
    const compared = compareJpBannerEvidence(r, baseline);
    expect(compared).toMatchObject({
      examinedWindows: 2,
      articlesWithoutPickupEvidence: 0,
      identityConfirmed: false,
      publicationAllowed: false,
    });
    expect(sectionWindow(compared)).toMatchObject({
      status: "POSSIBLE_MATCHES",
      knownServantIds: [990001],
      sectionId: section.sectionId,
      sectionEvidenceHash: section.evidenceHash,
      periodEvidenceHash: section.period!.evidenceHash,
      rosterComplete: false,
      projectedStartsAt: "2027-02-14T04:00:00.000Z",
      projectedEndsAt: "2027-03-05T03:59:00.000Z",
      startBoundary: { kind: "LAUNCH", clockOffsetMs: 0 },
      endBoundary: { kind: "MAINTENANCE", clockOffsetMs: -60_000 },
      matches: [
        {
          basis: "CATALOGUE_NAME_OVERLAP_ONLY",
          identityConfirmed: false,
          sharedServantIds: [990001],
          timingDifference: null,
        },
      ],
    });
    expect(sectionWindow(compared).names[0]).toMatchObject({
      rarity: null,
      className: null,
      catalogueIdentity: {
        pickupMembershipConfirmed: false,
        sourceUrl: JP_BANNER_SERVANT_SOURCE,
      },
    });
    expect(sectionWindow(compared).articleContentHash).toBe(
      r.articles[0]!.inspection!.contentHash,
    );
    expect(sectionWindow(compared).sourcePendingEvidence).toEqual(
      r.articles[0]!.inspection!.schedule.pendingEvidence,
    );
  });
  it.each(["アルトリア・ペンドラゴン", "不明な名前"])(
    "holds partially unresolved sections (%s), without suggesting a match from the known subset",
    async (name) => {
      const result = sectionWindow(
        compareJpBannerEvidence(await report(["刑部姫", name]), baseline),
      );
      expect(result).toMatchObject({
        status: "HELD",
        knownServantIds: [990001],
        matches: [],
      });
      expect(result.issues).toContain("SECTION_NAME_IDENTITIES_UNRESOLVED");
      expect(result.names[1]!.catalogueIdentity!.servantId).toBeNull();
    },
  );
  it.each([{ resolve: false }, { failCatalogue: true }])(
    "holds unavailable catalogue resolution (%j)",
    async (options) => {
      const compared = compareJpBannerEvidence(
        await report(undefined, options),
        baseline,
      );
      expect(sectionWindow(compared)).toMatchObject({
        status: "HELD",
        matches: [],
        knownServantIds: [],
      });
      expect(sectionWindow(compared).issues).toContain(
        "NO_RESOLVED_SECTION_NAMES",
      );
    },
  );
  it("does not match by section name, date or a candidate from an ambiguous catalogue entry", async () => {
    const compared = compareJpBannerEvidence(
      await report(["アルトリア・ペンドラゴン"]),
      {
        banners: [
          {
            ...banner,
            name: "アルトリア・ペンドラゴン",
            servants: [{ ...servant, id: 990002 }],
          },
        ],
      },
    );
    expect(sectionWindow(compared)).toMatchObject({
      status: "HELD",
      knownServantIds: [],
      matches: [],
    });
  });
  it("keeps a fully resolved nonoverlapping section visible", async () => {
    expect(
      sectionWindow(
        compareJpBannerEvidence(await report(), {
          banners: [{ ...banner, servants: [{ ...servant, id: 990004 }] }],
        }),
      ),
    ).toMatchObject({
      status: "NO_OVERLAP_IN_BASELINE",
      matchingPairs: 0,
      matches: [],
    });
  });
  it("computes exact baseline differences while leaving date-only baselines without clocks", async () => {
    const exact = {
      name: banner.name,
      status: banner.status,
      sourceSchedule: banner.sourceSchedule,
      servants: banner.servants,
      sourceKey: "publisher:JP:pickup:test",
      sourceUrl: url,
      timePrecision: "EXACT",
      startsAt: "2027-02-14T21:00:00.000Z",
      endsAt: "2027-03-05T17:00:00.000Z",
    };
    expect(
      sectionWindow(
        compareJpBannerEvidence(await report(), { banners: [exact] }),
      ).matches[0]!.timingDifference,
    ).toEqual({
      projectedMinusBaselineStartMs: -61200000,
      projectedMinusBaselineEndMs: -46860000,
    });
  });
  it("exposes the reason for a held unusual clock instead of returning a possible timing match", async () => {
    const compared = compareJpBannerEvidence(
      await report(undefined, { date: "2025年2月14日 09:00～3月5日 12:59" }),
      baseline,
    );
    const window = sectionWindow(compared);
    expect(window).toMatchObject({
      status: "HELD",
      projectedStartsAt: null,
      matches: [],
      matchingPairs: 0,
    });
    expect(window.issues).toContain("NONSTANDARD_JP_START_REQUIRES_REVIEW");
  });
  it("retains missing and invalid source timing as held sections", async () => {
    for (const date of ["", "2025年2月30日 18:00～3月5日 12:59"]) {
      const compared = compareJpBannerEvidence(
        await report(undefined, { date }),
        baseline,
      );
      expect(sectionWindow(compared)).toMatchObject({
        status: "HELD",
        matches: [],
        projectedStartsAt: null,
      });
      expect(sectionWindow(compared).issues).toContain(
        "PROJECTED_TIME_UNAVAILABLE",
      );
    }
  });
  it("holds incomplete catalogue metadata even when another name has a resolved ID", async () => {
    const r = await report(["刑部姫", "刑部姫"]);
    const section = r.articles[0]!.inspection!.htmlPickupSections.sections[0]!;
    delete section.names[1]!.catalogueIdentity;
    expect(sectionWindow(compareJpBannerEvidence(r, baseline))).toMatchObject({
      status: "HELD",
      matches: [],
    });
  });
  it("does not borrow a different section's projection", async () => {
    const r = await report();
    r.articles[0]!.inspection!.naProjection!.htmlSectionWindows[0]!.sectionEvidenceHash =
      "changed";
    expect(
      sectionWindow(compareJpBannerEvidence(r, baseline)).issues,
    ).toContain("PROJECTED_TIME_UNAVAILABLE");
  });
  it("keeps restriction and missing projection holds", async () => {
    const r = await report();
    r.articles[0]!.inspection!.kind = "RESTRICTED_SUMMON_CONTENT";
    expect(sectionWindow(compareJpBannerEvidence(r, baseline))).toMatchObject({
      status: "HELD",
      matches: [],
    });
    r.articles[0]!.inspection!.kind = "SUMMON_CONTENT";
    r.articles[0]!.inspection!.naProjection = null;
    expect(
      sectionWindow(compareJpBannerEvidence(r, baseline)).issues,
    ).toContain("PROJECTED_TIME_UNAVAILABLE");
  });
  it("uses shared global limits across paragraph and HTML inputs", async () => {
    const r = await report(undefined, { paragraph: true });
    const inspection = r.articles[0]!.inspection!;
    const first = inspection.htmlPickupSections.sections[0]!;
    inspection.htmlPickupSections.sections = Array.from(
      { length: JP_BANNER_COMPARISON_LIMITS.maxWindows },
      () => ({ ...first }),
    );
    const result = compareJpBannerEvidence(r, baseline);
    expect(result).toMatchObject({
      examinedWindows: 400,
      unexaminedWindows: 1,
      comparisonLimited: true,
      retainedMatches: 200,
    });
  });
  it("keeps evidence formats separate and does not mutate inspection or baseline", async () => {
    const r = await report(undefined, { paragraph: true });
    const before = JSON.stringify(r),
      baseBefore = JSON.stringify(baseline);
    const result = compareJpBannerEvidence(r, baseline);
    expect(new Set(result.windows.map((w) => w.evidenceKind))).toEqual(
      new Set(["HTML_PICKUP_SECTION", "PARAGRAPH_PICKUP"]),
    );
    expect(
      result.windows.find((w) => w.evidenceKind === "PARAGRAPH_PICKUP"),
    ).toMatchObject({ status: "HELD", matches: [] });
    expect(JSON.stringify(r)).toBe(before);
    expect(JSON.stringify(baseline)).toBe(baseBefore);
  });
  it("reports all overlapping banners as unconfirmed and retains per-window truncation", async () => {
    const result = sectionWindow(
      compareJpBannerEvidence(await report(), {
        banners: Array.from({ length: 11 }, (_, i) => ({
          ...banner,
          name: `Possible ${i}`,
        })),
      }),
    );
    expect(result).toMatchObject({ matchingPairs: 11, matchesLimited: true });
    expect(result.matches).toHaveLength(10);
    expect(result.matches.every((m) => !m.identityConfirmed)).toBe(true);
  });
});
