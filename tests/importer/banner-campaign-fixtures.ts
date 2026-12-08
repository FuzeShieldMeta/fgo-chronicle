import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import { JP_BANNER_SERVANT_SOURCE } from "~/server/services/jp-banner-servants";
import type { JpBannerCampaignReview } from "~/server/services/jp-banner-roster";
export const jpSourceUrl = "https://news.fate-go.jp/2026/engine_qa/";
export const jpServants = [
  {
    collectionNo: 997801,
    name: "対象キャスター",
    originalName: "対象キャスター",
    rarity: 5,
    className: "caster",
  },
  {
    collectionNo: 997802,
    name: "対象アーチャー",
    originalName: "対象アーチャー",
    rarity: 5,
    className: "archer",
  },
];
const section = (id: string, name: string, day: number) =>
  `<div class="heading_ttl" id="${id}"></div><div class="pu_day"><p class="pu_day_tx">2026年1月${day}日 18:00～2月13日 12:59</p></div><p><span class="tips">期間限定サーヴァント</span></p><div class="heading_ttl"><span class="hd_text">${name}</span></div><p><span class="tips">期間限定概念礼装</span></p>`;
export const jpCampaignHtml = `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2026年1月23日 18:00～2月13日 12:59</p>${section("ttl1", jpServants[0]!.name, 23)}${section("ttl2", jpServants[1]!.name, 25)}</div></div>`;
export async function jpCampaignFixture(
  html = jpCampaignHtml,
  catalogue = jpServants,
) {
  const requests: string[] = [];
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [jpSourceUrl], resolveServants: true },
    {
      fetchFn: async (target) => {
        const url = target instanceof Request ? target.url : target.toString();
        requests.push(url);
        if (url === JP_BANNER_SERVANT_SOURCE) return Response.json(catalogue);
        if (url === jpSourceUrl)
          return new Response(html, {
            headers: { "content-type": "text/html" },
          });
        throw Error("Unexpected external request");
      },
    },
  );
  const article = report.articles[0]!.inspection!;
  const review: JpBannerCampaignReview = {
    sourceKey: "publisher:JP:campaign:engine-qa",
    name: "Campaign",
    familyId: "qa-engine-family",
    pickups: article.htmlPickupSections.sections.map((section, index) => ({
      sourceKey: `publisher:JP:pickup:engine-qa-${index}`,
      sourceUrl: jpSourceUrl,
      articleContentHash: article.contentHash,
      periodEvidenceHash: section.evidenceHash,
      sectionId: section.sectionId,
      completeRoster: true,
      standardRates: true,
    })),
  };
  return { report, review, requests };
}
