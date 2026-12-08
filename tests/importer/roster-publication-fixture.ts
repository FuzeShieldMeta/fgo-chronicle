import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import { previewJpBannerRoster } from "~/server/services/jp-banner-roster";
import { jpBannerIdentityTargetHash } from "~/server/services/jp-banner-identity";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";

export const rosterUrl = "https://news.fate-go.jp/2026/roster_qa_pu/";
export const rosterCatalogue = [
  {
    collectionNo: 462,
    name: "花咲翁",
    originalName: "花咲翁",
    className: "caster",
    rarity: 5,
  },
  {
    collectionNo: 463,
    name: "蛇女房",
    originalName: "蛇女房",
    className: "assassin",
    rarity: 4,
  },
  {
    collectionNo: 348,
    name: "張角",
    originalName: "張角",
    className: "caster",
    rarity: 3,
  },
  {
    collectionNo: 38,
    name: "クー・フーリン",
    originalName: "クー・フーリン",
    className: "caster",
    rarity: 3,
  },
  {
    collectionNo: 17,
    name: "クー・フーリン",
    originalName: "クー・フーリン",
    className: "lancer",
    rarity: 3,
  },
];
export const rosterBody = `<h2 class="title">花咲翁ピックアップ召喚</h2>
<p>◆「花咲翁ピックアップ召喚」期間◆ 2026年1月23日 18:00～2月13日 12:59</p>
<p>【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)花咲翁</p>
<p>▼恒常サーヴァント ・★4(SR)蛇女房 ・★3(R)張角</p>
<p>▼期間限定概念礼装 ・★5(SSR)庭師</p>`;
export async function rosterReport(
  body = rosterBody,
  catalogue = rosterCatalogue,
) {
  return inventoryJpBannerAnnouncements(
    { articleUrls: [rosterUrl], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url === rosterUrl)
          return new Response(`<div class="article">${body}</div>`, {
            headers: { "content-type": "text/html" },
          });
        if (url === "https://api.atlasacademy.io/export/JP/basic_servant.json")
          return Response.json(catalogue);
        throw new Error(`Unexpected request: ${url}`);
      },
    },
  );
}
export const rosterBaseline = bannerDatasetSchema.parse({
  banners: [
    {
      name: "Roster QA",
      startDate: "2028-01-23",
      endDate: "2028-02-13",
      status: "PROJECTED",
      sourceSchedule: "JP",
      servants: [
        {
          id: 462,
          name: "花咲翁",
          class: "Caster",
          rarity: 5,
          soloRateUp: true,
        },
        {
          id: 463,
          name: "蛇女房",
          class: "Assassin",
          rarity: 4,
          soloRateUp: true,
        },
      ],
    },
  ],
});
export function rosterMap(
  report: Awaited<ReturnType<typeof rosterReport>>,
  baseline = rosterBaseline,
  reviewed = true,
) {
  const inspection = report.articles[0]!.inspection!;
  const periodEvidenceHash =
    inspection.pickupEvidence!.windows[0]!.periodEvidenceHash;
  const proposal = previewJpBannerRoster(
    report,
    inspection,
    periodEvidenceHash,
  );
  return {
    version: 1,
    mappings: [
      {
        sourceKey: "publisher:JP:pickup:roster-qa",
        sourceUrl: rosterUrl,
        articleContentHash: inspection.contentHash,
        periodEvidenceHash,
        targetSourceKey: bannerSourceKey(baseline.banners[0]!),
        targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
        ...(reviewed
          ? {
              rosterReview: {
                evidenceHash: proposal.evidenceHash,
                confirmCompleteRoster: true as const,
                rateRule: "STANDARD_RATE_UP" as const,
                acknowledgeRemovedTargets: false,
              },
            }
          : {}),
      },
    ],
  };
}
