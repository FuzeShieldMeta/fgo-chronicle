import { describe, it, expect } from "vitest";
import {
  pickupIntroducesPublisherEvent,
  pickupMatchesPublisherCampaign,
  publisherCampaignTitleMatchesPickup,
} from "~/server/services/banner-campaign";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import { prepareJpBannerCampaign } from "~/server/services/jp-banner-roster";
import {
  completeJpHtmlPickupWindows,
  completeJpHtmlPickupSections,
} from "~/server/services/jp-banner-roster";
import {
  planBannerCampaignImport,
  bannerImportFields,
} from "~/server/services/banner-import-engine";
import {
  jpCampaignFixture,
  jpCampaignHtml,
  jpServants,
} from "./banner-campaign-fixtures";
const anchor = {
  revision: 1,
  jpResetDay: new Date("2026-01-23"),
  naResetDay: new Date("2028-01-23"),
  referenceStartsAt: new Date("2028-01-23T04:00Z"),
  sourceStartsAt: new Date("2026-01-23T09:00Z"),
  effectiveStartsAt: new Date("2028-01-23T04:00Z"),
};
const policy = {
  operations: ["CREATE", "ADOPT", "UPDATE"],
  fields: bannerImportFields,
} as const;

it("distinguishes an explicitly named pickup parent from related campaign notices", () => {
  const pickup = "【期間限定】『「巡霊の祝祭 第9弾」ピックアップ召喚』！";
  expect(
    publisherCampaignTitleMatchesPickup(
      "【追記・更新】『「巡霊の祝祭 第９弾」』開催！",
      pickup,
    ),
  ).toBe(true);
  expect(
    publisherCampaignTitleMatchesPickup(
      "「巡霊の祝祭 新春キャンペーン」開催！",
      pickup,
    ),
  ).toBe(false);
  expect(
    publisherCampaignTitleMatchesPickup("「巡霊の祝祭 第8弾」開催！", pickup),
  ).toBe(false);
  expect(
    publisherCampaignTitleMatchesPickup(
      "キャンペーン開催！",
      "ピックアップ召喚！",
    ),
  ).toBe(false);
});

it("recognizes an exact publisher event introduction without accepting a mention of a sibling event", () => {
  const title =
    "【追記・更新】【期間限定】「失われた創世(ヴァニッシュド･ビギニング) 未来からの方舟」開幕！";
  const claim =
    "期間限定イベント「失われた創世（ヴァニッシュド・ビギニング）未来からの方舟」の開幕を記念して、限定サーヴァントをピックアップ！";
  expect(pickupIntroducesPublisherEvent(title, [claim])).toBe(true);
  expect(
    pickupIntroducesPublisherEvent(title, [
      claim.replace("未来からの方舟", "別の方舟"),
    ]),
  ).toBe(false);
  expect(
    pickupIntroducesPublisherEvent(title, [
      claim.replace("期間限定イベント", "※別の期間限定イベント"),
    ]),
  ).toBe(false);
});
describe("JP HTML campaign adapter through the common engine", () => {
  it("keeps timing completeness separate from a complete resolved roster", async () => {
    const html = jpCampaignHtml.replace(
      "</h2>",
      "</h2><p>2騎のサーヴァントをピックアップする2種類の召喚を開催！</p>",
    );
    const { report, review } = await jpCampaignFixture(html, [jpServants[0]!]);
    const inspection = report.articles[0]!.inspection!;
    expect(completeJpHtmlPickupWindows(inspection)).toHaveLength(2);
    expect(completeJpHtmlPickupSections(inspection)).toBeNull();
    const campaign = prepareJpBannerCampaign(report, review, anchor);
    expect(planBannerCampaignImport(campaign, [], policy).rows[1]!.status).toBe(
      "HELD",
    );
  });
  it("carries source rarity through mocked HTTP, catalogue resolution and common creation planning", async () => {
    const duplicate = {
      ...jpServants[0]!,
      collectionNo: 997803,
      rarity: 4,
      className: "archer",
    };
    const html = jpCampaignHtml.replace(
      "</h2>",
      "</h2><p>期間限定サーヴァント「★5(SSR)対象キャスター」をピックアップ！</p>",
    );
    const { report, review } = await jpCampaignFixture(html, [
      ...jpServants,
      duplicate,
    ]);
    const member =
      report.articles[0]!.inspection!.htmlPickupSections.sections[0]!.names[0]!;
    expect(member).toMatchObject({
      rarity: 5,
      identityStatus: "MATCHED",
      catalogueIdentity: { servantId: 997801 },
    });
    const campaign = prepareJpBannerCampaign(report, review, anchor);
    expect(campaign.pickups[0]!.values?.featured).toEqual([
      { servantId: 997801, soloRateUp: true },
    ]);
    expect(
      planBannerCampaignImport(campaign, [], policy).rows.map((r) => r.status),
    ).toEqual(["READY_TO_CREATE", "READY_TO_CREATE"]);
    const malformed = await jpCampaignFixture(
      html.replace("★5(SSR)", "★5(SR)"),
      [...jpServants, duplicate],
    );
    const held = prepareJpBannerCampaign(
      malformed.report,
      malformed.review,
      anchor,
    );
    expect(planBannerCampaignImport(held, [], policy).rows[0]!.status).toBe(
      "HELD",
    );
  });
  it("extracts independent pickup windows from mocked saved HTTP responses without a spreadsheet", async () => {
    const { report, review, requests } = await jpCampaignFixture();
    expect(report.servantCatalogue.status).toBe("SUCCEEDED");
    expect(review.pickups).toHaveLength(2);
    const campaign = prepareJpBannerCampaign(report, review, anchor);
    expect(campaign.pickups.map((p) => p.issues)).toEqual([[], []]);
    expect(campaign.pickups.map((p) => p.values)).toMatchObject([
      {
        name: "Campaign: 対象キャスター",
        startsAt: "2028-01-23T04:00:00.000Z",
        endsAt: "2028-02-13T03:59:00.000Z",
        status: "PROJECTED",
        featured: [{ servantId: 997801, soloRateUp: true }],
      },
      {
        name: "Campaign: 対象アーチャー",
        startsAt: "2028-01-25T04:00:00.000Z",
        endsAt: "2028-02-13T03:59:00.000Z",
        status: "PROJECTED",
        featured: [{ servantId: 997802, soloRateUp: true }],
      },
    ]);
    expect(
      planBannerCampaignImport(campaign, [], policy).rows.map((r) => r.status),
    ).toEqual(["READY_TO_CREATE", "READY_TO_CREATE"]);
    expect(requests).toHaveLength(2);
  });
  it.each([
    "article",
    "section",
    "complete",
    "rates",
    "anchor",
    "identity",
  ] as const)(
    "holds %s problems instead of publishing guessed values",
    async (problem) => {
      const { report, review } = await jpCampaignFixture();
      if (problem === "article")
        review.pickups[0]!.articleContentHash = "f".repeat(64);
      if (problem === "section")
        review.pickups[0]!.periodEvidenceHash = "f".repeat(64);
      if (problem === "complete") review.pickups[0]!.completeRoster = false;
      if (problem === "rates") review.pickups[0]!.standardRates = false;
      if (problem === "identity")
        report.articles[0]!.inspection!.htmlPickupSections.sections[0]!.names[0]!.identityStatus =
          "AMBIGUOUS";
      const campaign = prepareJpBannerCampaign(
        report,
        review,
        problem === "anchor" ? null : anchor,
      );
      expect(
        planBannerCampaignImport(campaign, [], policy).rows[0]?.status,
      ).toBe("HELD");
    },
  );
  it("keeps restricted notices held even when a review acknowledges completeness and standard rates", async () => {
    const { report, review } = await jpCampaignFixture(
      jpCampaignHtml.replace(
        "テストピックアップ召喚",
        "有償限定テストピックアップ召喚",
      ),
    );
    const campaign = prepareJpBannerCampaign(report, review, anchor);
    expect(campaign.pickups.every((p) => p.issues.length > 0)).toBe(true);
  });
  it("preserves sibling spacing when the accepted event start changes, without applying player DST to source clocks", async () => {
    const { report, review } = await jpCampaignFixture();
    const c = prepareJpBannerCampaign(report, review, {
      ...anchor,
      effectiveStartsAt: new Date("2028-02-01T04:00Z"),
    });
    expect(c.pickups.map((p) => p.values?.startsAt)).toEqual([
      "2028-02-01T04:00:00.000Z",
      "2028-02-03T04:00:00.000Z",
    ]);
  });
});

it.each([
  [
    "paid-only body",
    "この召喚は有償聖晶石のみで召喚できます。",
    "RESTRICTED_SUMMON_NOTICE",
  ],
  [
    "rotating body",
    "ピックアップ対象は日替わりで切り替わります。",
    "ROTATING_PICKUP_SCHEDULE_UNSUPPORTED",
  ],
  [
    "unknown correction",
    "召喚期間は2026年1月24日以降に変更されました。",
    "UNPARSED_PERIOD_EVIDENCE",
  ],
])(
  "keeps %s held despite positive review acknowledgements",
  async (_, body, issue) => {
    const { report, review } = await jpCampaignFixture(
      jpCampaignHtml.replace("</div></div>", `<p>${body}</p></div></div>`),
    );
    const campaign = prepareJpBannerCampaign(report, review, anchor);
    expect(campaign.pickups[0]?.issues).toContain(issue);
  },
);
it("uses the same engine for an ordinary paragraph pickup without requiring NA-style count sentences", async () => {
  const html =
    '<div class="article"><h2 class="title">対象キャスターピックアップ召喚</h2><p>◆「対象キャスターピックアップ召喚」期間◆ 2026年1月23日 18:00～2月13日 12:59</p><div class="attention_gold"><p>【ピックアップ対象】<br>▼期間限定サーヴァント<br>・★5(SSR)対象キャスター</p></div></div>';
  const { report, review } = await jpCampaignFixture(html),
    article = report.articles[0]!.inspection!,
    period = article.pickupEvidence!.windows[0]!;
  review.pickups = [
    {
      sourceKey: "publisher:JP:pickup:paragraph",
      sourceUrl: article.url,
      articleContentHash: article.contentHash,
      periodEvidenceHash: period.periodEvidenceHash,
      completeRoster: true,
      standardRates: true,
    },
  ];
  const campaign = prepareJpBannerCampaign(report, review, anchor);
  expect(campaign.pickups[0]?.issues).toEqual([]);
  expect(planBannerCampaignImport(campaign, [], policy).rows[0]?.status).toBe(
    "READY_TO_CREATE",
  );
  expect(campaign.pickups[0]?.values?.featured).toEqual([
    { servantId: 997801, soloRateUp: true },
  ]);
});

it("keeps exact registered timing usable when roster or catalogue evidence is unavailable, without qualifying creation or roster replacement", async () => {
  const { report, review } = await jpCampaignFixture();
  const article = report.articles[0]!.inspection!;
  const period = article.schedule.periods[0]!;
  review.pickups = [
    {
      sourceKey: "publisher:JP:pickup:timing-only",
      sourceUrl: article.url,
      articleContentHash: article.contentHash,
      periodEvidenceHash: period.evidenceHash,
      targetId: "existing-banner",
      fields: ["SOURCE", "TIMING"],
      completeRoster: false,
      standardRates: false,
    },
  ];
  report.servantCatalogue.status = "NO_NAME_MENTIONS";
  article.pickupEvidence = null;
  article.schedule.pickupRosterLists = [];
  const prepared = prepareJpBannerCampaign(report, review, anchor);
  expect(prepared.pickups[0]!.issues).toEqual([]);
  expect(prepared.pickups[0]!.values).toMatchObject({
    startsAt: "2028-01-23T04:00:00.000Z",
    endsAt: "2028-02-13T03:59:00.000Z",
    startsAtPrecision: "EXACT",
  });
  expect(planBannerCampaignImport(prepared, [], policy).rows[0]!.status).toBe(
    "HELD",
  );
  review.pickups[0]!.fields = ["ROSTER", "SOURCE", "TIMING"];
  expect(
    prepareJpBannerCampaign(report, review, anchor).pickups[0]!.issues,
  ).toContain("ROSTER_REVIEW_REQUIRED");
});

it("accepts an existing NA campaign identity for JP evidence without accepting NA pickup identities", async () => {
  const { jpBannerCampaignReviewSchema } =
    await import("~/server/services/jp-banner-roster");
  const { jpCampaignFixture } = await import("./banner-campaign-fixtures");
  const { review } = await jpCampaignFixture();
  expect(
    jpBannerCampaignReviewSchema.safeParse({
      ...review,
      sourceKey: "publisher:NA:campaign:existing",
    }).success,
  ).toBe(true);
  expect(
    jpBannerCampaignReviewSchema.safeParse({
      ...review,
      sourceKey: "publisher:NA:campaign:existing",
      pickups: review.pickups.map((p) => ({
        ...p,
        sourceKey: "publisher:NA:pickup:other",
      })),
    }).success,
  ).toBe(false);
});

it("classifies beast order and start-dash guaranteed summons as restricted without affecting ordinary pickups", () => {
  const wrap = (title: string) =>
    `<div class="article"><h2 class="title">${title}</h2><p>詳しくは召喚詳細をご確認ください。</p></div>`;
  expect(
    parseJpBannerArticle(
      wrap("【期間限定】「【11周年特別開催】ビーストオーダー召喚」！"),
      "https://news.fate-go.jp/2026/08/11th_beast/",
    ).kind,
  ).toBe("RESTRICTED_SUMMON_CONTENT");
  expect(
    parseJpBannerArticle(
      wrap(
        "【追記・更新】【期間限定】「スタートダッシュ期間限定★5確定召喚 第1弾」！",
      ),
      "https://news.fate-go.jp/2025/start_dash_summon/",
    ).kind,
  ).toBe("RESTRICTED_SUMMON_CONTENT");
  expect(
    parseJpBannerArticle(
      wrap(
        "【期間限定】「11周年記念 ハサン･サッバーハ(アズライール)ピックアップ召喚」！",
      ),
      "https://news.fate-go.jp/2026/08/11th_pickup/",
    ).kind,
  ).toBe("SUMMON_CONTENT");
});

it("matches verified publisher campaign introductions without matching non-campaign events or unrelated campaigns", () => {
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】『「FGO カルデア･サテライトステーション 2026」福井会場開催記念キャンペーン』開催！",
      "【期間限定】『「FGO カルデア･サテライトステーション 2026」開催記念キャンペーン ダンテ･アリギエーリピックアップ召喚』！",
      [
        "「FGO カルデア･サテライトステーション 2026」の開催を記念して ストーリー召喚サーヴァント「★5(SSR)ダンテ･アリギエーリ」 をピックアップ！",
      ],
    ),
  ).toBe(true);
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】『「CBC2026(カルデアボーイズコレクション2026)」開幕直前キャンペーン』開催！",
      "【期間限定】「ホワイトデーメモリアルピックアップ召喚」！",
      [
        "『「CBC2026(カルデアボーイズコレクション2026)」開幕直前キャンペーン』の開催を記念して、サーヴァント10騎をピックアップ！",
      ],
    ),
  ).toBe(true);
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】「Fate/Grand Order 春の新米マスター応援キャンペーン2025！」開催！",
      "【期間限定】『「春の新米マスター応援キャンペーン2025！」 モルガンピックアップ召喚』！",
      [],
    ),
  ).toBe(true);
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】『「Fate/Grand Order ～11th Anniversary～」10大キャンペーン』開催！",
      "【期間限定】「11周年記念 ハサン･サッバーハ(アズライール)ピックアップ召喚」！",
      [],
    ),
  ).toBe(true);
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】「インドラの大試練 ～巡るブロークン･スカイ～」開幕！",
      "【期間限定】「インドラの大試練 ピックアップ召喚」！",
      [
        "「インドラの大試練 ～巡るブロークン･スカイ～」の開幕を記念して、ピックアップ！",
      ],
    ),
  ).toBe(false);
  expect(
    pickupMatchesPublisherCampaign(
      "【期間限定】「春の新米マスター応援キャンペーン2025！」開催！",
      "【期間限定】『「春の新米マスター応援キャンペーン2026！」ピックアップ召喚』！",
      [],
    ),
  ).toBe(false);
});
