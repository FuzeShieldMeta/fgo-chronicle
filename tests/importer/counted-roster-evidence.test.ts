import { createHash } from "node:crypto";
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

const url = "https://news.fate-go.jp/2024/intermission21_pu2/";
const catalogueUrl = "https://api.atlasacademy.io/export/JP/basic_servant.json";
const title = "幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚";
// Reduced official excerpts checked on 29 October. Failure edits below are synthetic.
const period = `<p>「${title}」期間 2024年11月30日 18:00～12月7日 12:59</p>`;
const list =
  "【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)ドゥルガー ▼恒常サーヴァント ・★4(SR)ゼノビア ・★3(R)杉谷善住坊";
const statement =
  "「幕間の物語キャンペーン 第21弾」の開催を記念して、「★5(SSR)ドゥルガー」「★4(SR)ゼノビア」「★3(R)杉谷善住坊」の3騎をピックアップ！";
const catalogue = [
  { collectionNo: 383, name: "ドゥルガー", rarity: 5, className: "archer" },
  { collectionNo: 325, name: "ゼノビア", rarity: 4, className: "archer" },
  { collectionNo: 395, name: "杉谷善住坊", rarity: 3, className: "archer" },
  { collectionNo: 303, name: "平景清", rarity: 5, className: "avenger" },
];
const catalogueBody = JSON.stringify(
  catalogue.map((member) => ({ ...member, originalName: member.name })),
);
async function inspect(
  options: {
    list?: string;
    statement?: string;
    extra?: string;
    title?: string;
  } = {},
) {
  const body = `<div class="article"><h2 class="title">${options.title ?? title}</h2>${period}<p>${options.list ?? list}</p><p>${options.statement ?? statement}</p>${options.extra ?? ""}</div>`;
  const fetchFn = vi.fn<typeof fetch>(async (input) => {
    const address = input instanceof Request ? input.url : String(input);
    if (address === catalogueUrl)
      return new Response(catalogueBody, {
        headers: { "content-type": "application/json" },
      });
    if (address !== url) throw new Error("Unexpected source request");
    return new Response(body, { headers: { "content-type": "text/html" } });
  });
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    { fetchFn },
  );
  const article = report.articles[0]!.inspection!;
  return {
    report,
    article,
    body,
    review: article.pickupEvidence?.windows[0]?.countedRosterReview,
  };
}
describe("counted roster evidence through the source pipeline", () => {
  it("cross-checks the explicit Durga total, list and catalogue IDs while preserving review holds", async () => {
    const { review, article } = await inspect();
    expect(review).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      declaredServantCount: 3,
      declaredServantIds: [325, 383, 395],
      listedServantIds: [325, 383, 395],
      members: [
        { servantId: 325, rarity: 4 },
        { servantId: 383, rarity: 5 },
        { servantId: 395, rarity: 3 },
      ],
      issues: [],
      rosterComplete: false,
      publicationAllowed: false,
    });
    expect(review!.declarationEvidenceHashes).toEqual([
      article.schedule.pickupRosterDeclarations[0]!.evidenceHash,
    ]);
    expect(review!.listEvidenceHashes).toEqual([
      article.schedule.pickupRosterLists[0]!.evidenceHash,
    ]);
    expect(article.schedule.pickupRosterDeclarations[0]!.context).toBe(
      statement,
    );
    expect(article.pickupEvidence!.windows[0]!.rosterComplete).toBe(false);
    expect(article.publicationAllowed).toBe(false);
    expect(review!.members).toEqual([
      { servantId: 325, rarity: 4 },
      { servantId: 383, rarity: 5 },
      { servantId: 395, rarity: 3 },
    ]);
  });
  it("carries the proof and catalogue revision into identity comparison without approval", async () => {
    const { report, article, body } = await inspect();
    const baseline = bannerDatasetSchema.parse({
      banners: [
        {
          name: "Durga target",
          startDate: "2026-11-30",
          endDate: "2026-12-07",
          sourceSchedule: "JP",
          status: "PROJECTED",
          servants: catalogue.slice(0, 3).map((member) => ({
            id: member.collectionNo,
            name: member.name,
            class: "Archer",
            rarity: member.rarity,
            soloRateUp: true,
          })),
        },
      ],
    });
    const mapped = previewJpBannerIdentityMap(report, baseline, {
      version: 1,
      mappings: [
        {
          sourceKey: "publisher:JP:pickup:counted-roster-test",
          sourceUrl: url,
          articleContentHash: createHash("sha256").update(body).digest("hex"),
          periodEvidenceHash:
            article.pickupEvidence!.windows[0]!.periodEvidenceHash,
          targetSourceKey: bannerSourceKey(baseline.banners[0]!),
          targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
        },
      ],
    }).mappings[0]!;
    expect(mapped.countedRosterReview).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      declaredServantIds: [325, 383, 395],
      catalogueContentHash: createHash("sha256")
        .update(catalogueBody)
        .digest("hex"),
      publicationAllowed: false,
    });
    expect(mapped.unresolvedEvidence).toContain(
      "ROSTER_COMPLETENESS_UNVERIFIED",
    );
    expect(mapped.publicationAllowed).toBe(false);
  });
  it("leaves an otherwise linked list without an explicit total unverified", async () => {
    const { review, article } = await inspect({ statement: "" });
    expect(review?.status).toBe("UNAVAILABLE");
    expect(review?.issues).toContain("COUNTED_ROSTER_DECLARATION_UNAVAILABLE");
    expect(
      article.pickupEvidence!.windows[0]!.associations.map(
        (member) => member.servantId,
      ),
    ).toEqual([383, 325, 395]);
  });
  it.each([
    [statement.replace("の3騎", "の2騎"), "DECLARED_ROSTER_COUNT_MISMATCH"],
    [
      statement.replace("★4(SR)ゼノビア", "★4(SSR)ゼノビア"),
      "COUNTED_ROSTER_RARITY_MISMATCH",
    ],
    [
      statement.replace("★3(R)杉谷善住坊", "★4(SR)ゼノビア"),
      "DUPLICATE_COUNTED_ROSTER_MEMBER",
    ],
    [
      statement.replace("★3(R)杉谷善住坊", "★3(R)未確認"),
      "COUNTED_ROSTER_IDENTITIES_UNRESOLVED",
    ],
    [
      statement.replace("★3(R)杉谷善住坊", "★4(SR)杉谷善住坊"),
      "COUNTED_ROSTER_IDENTITIES_UNRESOLVED",
    ],
    [
      statement.replace("★3(R)杉谷善住坊", "杉谷善住坊"),
      "UNSUPPORTED_COUNTED_ROSTER_MEMBER",
    ],
    [statement.replace("の3騎", "の0騎"), "INVALID_DECLARED_SERVANT_COUNT"],
  ])(
    "holds malformed or unresolvable declarations: %s",
    async (declaration, issue) => {
      const { review } = await inspect({ statement: declaration });
      expect(review?.status).toBe("HELD");
      expect(review?.issues).toContain(issue);
      expect(review?.publicationAllowed).toBe(false);
    },
  );
  it("rejects equal counts with different listed identities", async () => {
    const { review } = await inspect({
      list: list.replace("★4(SR)ゼノビア", "★5(SSR)平景清"),
    });
    expect(review?.status).toBe("HELD");
    expect(review?.issues).toContain("COUNTED_ROSTER_LIST_MISMATCH");
    expect(review?.declaredServantIds).toEqual([325, 383, 395]);
    expect(review?.listedServantIds).toEqual([303, 383, 395]);
  });
  it.each([
    "例えば、",
    "一例として、",
    "期間限定概念礼装",
    "イベントボーナス対象は、",
    "一部を含む、",
    "対象の一部として、",
  ])("does not use non-exhaustive or unrelated wording: %s", async (prefix) => {
    const { article, review } = await inspect({
      statement: prefix + statement,
    });
    expect(article.schedule.pickupRosterDeclarations).toEqual([]);
    expect(review?.status).toBe("UNAVAILABLE");
  });
  it.each([
    ["<p>3種類の召喚を開催します！</p>", "SINGLE_PICKUP_WINDOW_REQUIRED"],
    [
      '<p><img src="/wp-content/uploads/schedule.png" alt="召喚スケジュール"></p>',
      "SINGLE_PICKUP_WINDOW_REQUIRED",
    ],
    [
      `<p>「別のピックアップ召喚」期間 2024年12月1日 18:00～12月7日 12:59</p>`,
      "SINGLE_PICKUP_WINDOW_REQUIRED",
    ],
    [
      `<p>「不明ピックアップ召喚」期間 2024/12/1 18:00～2024/12/7 12:59</p>`,
      "UNPARSED_PERIOD_EVIDENCE",
    ],
    ["<p>無関係の説明</p>".repeat(1025), "INCOMPLETE_ARTICLE_EVIDENCE"],
  ])(
    "keeps unsupported window/body assignments held (case %#)",
    async (extra, issue) => {
      const { review } = await inspect({ extra });
      expect(review?.status).toBe("HELD");
      expect(review?.issues).toContain(issue);
    },
  );
  it("holds restricted summons even when count and identities agree", async () => {
    const { review } = await inspect({
      title: "福袋 ドゥルガーピックアップ召喚",
    });
    expect(review?.status).toBe("HELD");
    expect(review?.issues).toContain("RESTRICTED_SUMMON_NOTICE");
  });
  it("holds competing declarations rather than selecting a convenient matching total", async () => {
    const { review } = await inspect({
      extra: `<p>${statement.replace("の3騎", "の2騎")}</p>`,
    });
    expect(review?.status).toBe("HELD");
    expect(review?.issues).toContain("MULTIPLE_COUNTED_ROSTER_DECLARATIONS");
    expect(review?.declarationEvidenceHashes).toHaveLength(2);
  });
  it("requires a matching list as independent evidence, not a declaration alone", async () => {
    const { review } = await inspect({ list: "" });
    expect(review?.status).toBe("HELD");
    expect(review?.issues).toContain("PICKUP_ROSTER_LIST_NOT_UNIQUE");
    expect(review?.listedServantIds).toEqual([]);
  });
  it("does not choose between competing list sections", async () => {
    const { review } = await inspect({
      extra: `<p>${list.replace("恒常", "ストーリー召喚")}</p>`,
    });
    expect(review?.status).toBe("HELD");
    expect(review?.issues).toContain("PICKUP_ROSTER_LIST_NOT_UNIQUE");
    expect(review?.listEvidenceHashes).toHaveLength(2);
  });
  it("changes proof provenance and holds review when the declaration changes", async () => {
    const before = await inspect();
    const after = await inspect({
      statement: statement.replace("★3(R)杉谷善住坊", "★5(SSR)平景清"),
    });
    expect(after.review?.status).toBe("HELD");
    expect(after.review?.declarationEvidenceHashes).not.toEqual(
      before.review?.declarationEvidenceHashes,
    );
    expect(after.article.contentHash).not.toBe(before.article.contentHash);
  });
});
