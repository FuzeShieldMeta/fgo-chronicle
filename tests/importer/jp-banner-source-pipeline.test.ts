import { describe, expect, it, vi } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import {
  jpBannerIdentityTargetHash,
  previewJpBannerIdentityMap,
} from "~/server/services/jp-banner-identity";

// Reduced official-source excerpts, rechecked by the read-only inventory on
// 28 October 2026. HTML wrappers and failure variants are synthetic. These do
// not reproduce complete pages, image schedules or a two-year source corpus.
const sources = {
  id: {
    url: "https://news.fate-go.jp/2024/new_chapter_id_pu3/",
    title: "イド 平景清ピックアップ召喚",
    blocks: [
      "◆「イド 平景清ピックアップ召喚」期間◆ 期間:2024年3月25日(月) 18:00～4月3日(水) 17:59まで",
      "「奏章Ⅱ 不可逆廃棄孔 イド」の開幕を記念して、期間限定サーヴァント「★5(SSR)平景清」と、恒常サーヴァント「★4(SR)マリー･アントワネット(ライダー)」をピックアップ！",
    ],
    ids: [303, 29],
    start: "2024-03-25T09:00:00.000Z",
    end: "2024-04-03T08:59:00.000Z",
    projectedStart: "2026-03-25T04:00:00.000Z",
    projectedEnd: "2026-04-03T03:59:00.000Z",
  },
  durga: {
    url: "https://news.fate-go.jp/2024/intermission21_pu2/",
    title: "幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚",
    blocks: [
      "◆「幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚」期間◆ 期間:2024年11月30日(土) 18:00～12月7日(土) 12:59まで",
      "【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)ドゥルガー ▼恒常サーヴァント ・★4(SR)ゼノビア ・★3(R)杉谷善住坊",
    ],
    ids: [383, 325, 395],
    start: "2024-11-30T09:00:00.000Z",
    end: "2024-12-07T03:59:00.000Z",
    projectedStart: "2026-11-30T04:00:00.000Z",
    projectedEnd: "2026-12-07T03:59:00.000Z",
  },
  gudaguda: {
    url: "https://news.fate-go.jp/2025/re_kikiippatsu_pu/",
    title: "復刻 ぐだぐだ龍馬危機一髪！ピックアップ召喚",
    blocks: [
      "◆「復刻 ぐだぐだ龍馬危機一髪！ピックアップ召喚」期間◆ 2025年4月2日(水) 18:00～4月23日(水) 12:59まで",
      "期間限定イベント「復刻:昭和キ神計画 ぐだぐだ龍馬危機一髪！ 消えたノッブヘッドの謎 ライト版」の開幕を記念して、期間限定サーヴァント「★5(SSR)出雲阿国」を含む3騎と期間限定概念礼装3種をピックアップする3種類の召喚を開催！",
      "※それぞれのピックアップ召喚は、開催期間が異なりますのでご注意ください。",
    ],
  },
  luckybag: {
    url: "https://news.fate-go.jp/2025/luckybag2025/",
    title: "2025年お正月福袋召喚",
    blocks: [
      "◆「2025年お正月福袋召喚(男女別×三騎士･四騎士･EXTRA別×宝具タイプ･効果別)」期間◆ 期間:2025年1月1日(水) 0:00～1月15日(水) 12:59まで",
    ],
  },
};
const catalogue = [
  { collectionNo: 303, name: "平景清", rarity: 5, className: "avenger" },
  {
    collectionNo: 29,
    name: "マリー・アントワネット",
    rarity: 4,
    className: "rider",
  },
  { collectionNo: 383, name: "ドゥルガー", rarity: 5, className: "archer" },
  { collectionNo: 325, name: "ゼノビア", rarity: 4, className: "archer" },
  { collectionNo: 395, name: "杉谷善住坊", rarity: 3, className: "archer" },
  { collectionNo: 327, name: "出雲阿国", rarity: 5, className: "caster" },
];
type Fixture = { url: string; title: string; blocks: string[] };
async function inspect(fixture: Fixture) {
  const fetchFn = vi.fn<typeof fetch>(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    if (new URL(address).hostname === "api.atlasacademy.io")
      return Response.json(
        catalogue.map((servant) => ({
          ...servant,
          originalName: servant.name,
        })),
      );
    if (address !== fixture.url) throw new Error("Unexpected source request.");
    return new Response(
      `<div class="article"><h2 class="title">${fixture.title}</h2>${fixture.blocks.map((block) => `<p>${block}</p>`).join("")}</div>`,
      { headers: { "content-type": "text/html" } },
    );
  });
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [fixture.url], resolveServants: true, projectNa: true },
    { fetchFn },
  );
  return { report, inspection: report.articles[0]!.inspection!, fetchFn };
}
function mapping(
  report: Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>,
  ids: number[],
) {
  const inspection = report.articles[0]!.inspection!;
  // A proposed local target, not source evidence or a claim about solo/shared odds.
  const baseline = bannerDatasetSchema.parse({
    banners: [
      {
        name: "Reviewed test target",
        startDate: "2027-04-02",
        endDate: "2027-04-23",
        sourceSchedule: "JP",
        status: "PROJECTED",
        servants: ids.map((id) => {
          const servant = catalogue.find((row) => row.collectionNo === id)!;
          return {
            id,
            name: servant.name,
            class: servant.className,
            rarity: servant.rarity,
            soloRateUp: false,
          };
        }),
      },
    ],
  });
  return {
    baseline,
    proposal: {
      version: 1,
      mappings: [
        {
          sourceKey: "publisher:JP:pickup:source-pipeline-qa",
          sourceUrl: report.articles[0]!.url,
          articleContentHash: inspection.contentHash,
          periodEvidenceHash: inspection.schedule.periods[0]!.evidenceHash,
          targetSourceKey: bannerSourceKey(baseline.banners[0]!),
          targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
        },
      ],
    },
  };
}

describe("official-excerpt source pipeline", () => {
  it.each([sources.id, sources.durga])(
    "carries exact clocks and catalogue membership into review without granting completeness: $url",
    async (fixture) => {
      const { report, inspection, fetchFn } = await inspect(fixture);
      expect(fetchFn).toHaveBeenCalledTimes(2);
      expect(report.servantCatalogue.status).toBe("SUCCEEDED");
      expect(inspection.schedule.periods).toHaveLength(1);
      expect(inspection.schedule.periods[0]).toMatchObject({
        startsAt: fixture.start,
        endsAt: fixture.end,
        issues: [],
      });
      expect(inspection.pickupEvidence!.windows).toHaveLength(1);
      expect(
        inspection.pickupEvidence!.windows[0]!.associations.map(
          (member) => member.servantId,
        ),
      ).toEqual(fixture.ids);
      expect(inspection.naProjection!.windows[0]).toMatchObject({
        projectedStartsAt: fixture.projectedStart,
        projectedEndsAt: fixture.projectedEnd,
      });
      const { baseline, proposal } = mapping(report, fixture.ids);
      const review = previewJpBannerIdentityMap(report, baseline, proposal);
      expect(review.mappings[0]).toMatchObject({
        status: "CONSISTENT_REVIEW_REQUIRED",
        knownServantIds: [...fixture.ids].sort((a, b) => a - b),
        identityConfirmed: false,
        publicationAllowed: false,
      });
      expect(review.mappings[0]!.unresolvedEvidence).toContain(
        "ROSTER_COMPLETENESS_UNVERIFIED",
      );
      expect(report.counts.publishedBanners).toBe(0);
    },
  );
  it("does not turn the GUDAGUDA campaign envelope into an individual pickup even when its named servant matches", async () => {
    const { report, inspection } = await inspect(sources.gudaguda);
    expect(
      inspection.servantIdentities!.some(
        (member) => member.servantId === 327 && member.status === "MATCHED",
      ),
    ).toBe(true);
    expect(inspection.schedule.pendingEvidence).toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
    expect(inspection.pickupEvidence!.windows[0]!.associations).toEqual([]);
    const { baseline, proposal } = mapping(report, [327]);
    const review = previewJpBannerIdentityMap(report, baseline, proposal);
    expect(review.mappings[0]!.status).toBe("HELD");
    expect(review.mappings[0]!.issues).toContain(
      "INDIVIDUAL_PICKUP_NOT_ESTABLISHED",
    );
    expect(review.databaseWrites).toBe(0);
    expect(review.publicationAllowed).toBe(false);
  });
  it.each([false, true])(
    "keeps restricted summons blocked when source extraction is incomplete: %s",
    async (incomplete) => {
      const fixture = {
        ...sources.luckybag,
        blocks: [
          ...sources.luckybag.blocks,
          ...(incomplete ? Array<string>(1025).fill("追加の対象一覧") : []),
        ],
      };
      const { report, inspection } = await inspect(fixture);
      expect(inspection.restrictionEvidence).toMatchObject({ terms: ["福袋"] });
      expect(inspection.schedule.periods[0]).toMatchObject({
        startsAt: "2024-12-31T15:00:00.000Z",
        endsAt: "2025-01-15T03:59:00.000Z",
      });
      expect(inspection.naProjection).toMatchObject({
        status: "HELD",
        windows: [],
        publicationAllowed: false,
      });
      if (incomplete)
        expect(inspection.schedule.pendingEvidence).toContain(
          "INCOMPLETE_ARTICLE_EVIDENCE",
        );
      const { baseline, proposal } = mapping(report, [303]);
      expect(
        previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
          .issues,
      ).toContain("SOURCE_NOT_ELIGIBLE");
    },
  );
  it("holds an old review when source content changes instead of inheriting its previous eligibility", async () => {
    const original = await inspect(sources.id);
    const { baseline, proposal } = mapping(original.report, sources.id.ids);
    const revised = await inspect({
      ...sources.id,
      blocks: [...sources.id.blocks, "開催内容を変更しました。"],
    });
    const review = previewJpBannerIdentityMap(
      revised.report,
      baseline,
      proposal,
    );
    expect(review.mappings[0]!.issues).toContain("ARTICLE_CONTENT_CHANGED");
    expect(review.mappings[0]!.status).toBe("HELD");
    expect(review.publicationAllowed).toBe(false);
  });
});
