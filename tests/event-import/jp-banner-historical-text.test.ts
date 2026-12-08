import { describe, it, expect } from "vitest";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import {
  associateJpBannerPickupEvidence,
  resolveJpBannerServantMentions,
  parseJpBannerServantCatalogue,
} from "~/server/services/jp-banner-servants";
// Reduced source excerpts checked 27 October 2026. Wrappers and negative variants
// are test scaffolding, not full HTML snapshots. IDs were checked against the JP catalogue.
const idUrl = "https://news.fate-go.jp/2024/new_chapter_id_pu3/";
const durgaUrl = "https://news.fate-go.jp/2024/intermission21_pu2/";
const catalogue = parseJpBannerServantCatalogue([
  {
    collectionNo: 303,
    name: "平景清",
    originalName: "平景清",
    rarity: 5,
    className: "avenger",
  },
  {
    collectionNo: 29,
    name: "マリー・アントワネット",
    originalName: "マリー・アントワネット",
    rarity: 4,
    className: "rider",
  },
  {
    collectionNo: 383,
    name: "ドゥルガー",
    originalName: "ドゥルガー",
    rarity: 5,
    className: "archer",
  },
  {
    collectionNo: 325,
    name: "ゼノビア",
    originalName: "ゼノビア",
    rarity: 4,
    className: "archer",
  },
  {
    collectionNo: 395,
    name: "杉谷善住坊",
    originalName: "杉谷善住坊",
    rarity: 3,
    className: "archer",
  },
]);
const idStatement =
  "「奏章Ⅱ 不可逆廃棄孔 イド」の開幕を記念して、期間限定サーヴァント「★5(SSR)平景清」と、恒常サーヴァント「★4(SR)マリー･アントワネット(ライダー)」をピックアップ！";
const durgaList =
  "【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)ドゥルガー ▼恒常サーヴァント ・★4(SR)ゼノビア ・★3(R)杉谷善住坊";
function inspect(title: string, blocks: string[], url = idUrl) {
  const article = parseJpBannerArticle(
    `<div class="article"><h2 class="title">${title}</h2>${blocks.map((block) => `<p>${block}</p>`).join("")}</div>`,
    url,
  );
  const names = resolveJpBannerServantMentions(
    article.schedule.servantMentions,
    catalogue,
  );
  return {
    article,
    result: associateJpBannerPickupEvidence(
      article.schedule,
      names,
      article.kind,
    ),
  };
}
const idPeriod =
  "◆「イド 平景清ピックアップ召喚」期間◆ 期間:2024年3月25日(月) 18:00～4月3日(水) 17:59まで";
const durgaPeriod =
  "◆「幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚」期間◆ 期間:2024年11月30日(土) 18:00～12月7日(土) 12:59まで";
describe("historical text coverage", () => {
  it("links an exact evidenced suffix after a campaign prefix and joins explicit servant roles", () => {
    const { result } = inspect("イド 平景清ピックアップ召喚", [
      idPeriod,
      idStatement,
    ]);
    expect(
      result.windows[0]!.associations.map((member) => member.servantId),
    ).toEqual([303, 29]);
    expect(result.windows[0]).toMatchObject({
      startsAt: "2024-03-25T09:00:00.000Z",
      endsAt: "2024-04-03T08:59:00.000Z",
      rosterComplete: false,
      publicationAllowed: false,
    });
  });
  it("supports mixed servant categories in one explicitly scoped list", () => {
    const { article, result } = inspect(
      "幕間の物語キャンペーン第21弾 ドゥルガーピックアップ召喚",
      [durgaPeriod, durgaList],
      durgaUrl,
    );
    expect(article.schedule.pickupRosterLists[0]).toMatchObject({
      subset: "MIXED",
      issues: [],
    });
    expect(
      result.windows[0]!.associations.map((member) => member.servantId),
    ).toEqual([383, 325, 395]);
    expect(
      result.windows[0]!.associations.every(
        (member) => member.rosterListEvidenceHashes.length === 1,
      ),
    ).toBe(true);
  });
  it.each([
    durgaList.replace("▼恒常サーヴァント", "▼恒常概念礼装"),
    durgaList.replace("・★4(SR)ゼノビア", "").replace("・★3(R)杉谷善住坊", ""),
    durgaList.replace("・★3(R)杉谷善住坊", "・★5(SSR)ドゥルガー"),
  ])("holds mixed-role, empty or duplicate sections %#", (list) => {
    const { article, result } = inspect(
      "ドゥルガーピックアップ召喚",
      [durgaPeriod, list],
      durgaUrl,
    );
    expect(article.schedule.pendingEvidence).toContain(
      "PICKUP_ROSTER_LIST_UNRESOLVED",
    );
    expect(result.windows[0]!.associations).toEqual([]);
  });
  it.each([
    idStatement.replace("と、恒常サーヴァント", "より恒常サーヴァント"),
    idStatement.replace("と、恒常サーヴァント", "ではなく恒常サーヴァント"),
    idStatement.replace("と、恒常サーヴァント", "を除く恒常サーヴァント"),
  ])(
    "does not treat comparison or exclusion wording as shared membership %#",
    (statement) => {
      const { result } = inspect("イド 平景清ピックアップ召喚", [
        idPeriod,
        statement,
      ]);
      expect(
        result.windows[0]!.associations.map((member) => member.servantId),
      ).toEqual([303]);
    },
  );
  it("requires a whitespace boundary rather than matching a servant-name substring", () => {
    const { result } = inspect("超平景清ピックアップ召喚", [
      idPeriod.replace("イド 平景清", "超平景清"),
      idStatement,
    ]);
    expect(result.windows[0]!.associations).toEqual([]);
  });
  it.each([
    [
      "さらに、期間限定★5(SSR)サーヴァント7騎を含む14騎と期間限定概念礼装をピックアップする7種類の召喚を期間毎に切り替わりで開催いたします！",
      7,
    ],
    [
      "「カルデアボーイズコレクション2024」の開催を記念して、ストーリー召喚サーヴァントを含む男性サーヴァントのみが排出対象の16種類の召喚が期間毎に切り替わりで開催されるほか、初回召喚時にボイスが再生される期間限定概念礼装9種をピックアップ！",
      16,
    ],
  ] as const)(
    "retains an observed multi-summon declaration without assigning its envelope %#",
    (statement, count) => {
      const { article, result } = inspect("記念ピックアップ召喚", [
        idPeriod,
        statement,
        idStatement,
      ]);
      expect(article.schedule.summonGroupEvidence[0]!.pickupCount).toBe(count);
      expect(article.schedule.pendingEvidence).toContain(
        "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
      );
      expect(
        result.windows[0]!.associations.map((member) => member.servantId),
      ).toEqual([303]);
    },
  );
  it.each([
    "7種類の召喚を期間毎に切り替わりで開催いたしません。",
    "7種類の召喚が期間毎に切り替わりで開催されることはありません。",
    "7種類の召喚を期間毎に切り替わりで開催する場合は、個別の期間をご確認ください。",
  ])(
    "does not turn negative or hypothetical rules into pickup counts %#",
    (statement) => {
      expect(
        inspect("召喚", [statement]).article.schedule.summonGroupEvidence,
      ).toEqual([]);
    },
  );
  it("retains a revised envelope without applying its end to every named child", () => {
    const { article, result } = inspect(
      "CBC2024 ピックアップ召喚",
      [
        "◆「CBC2024 ピックアップ召喚」期間◆ 期間:2024年3月10日(日) 18:00～3月20日(水) 12:59まで",
        "2024年3月20日(水) 13:00に実施予定の「奏章Ⅱ」開幕準備のためのメンテナンスにともない、一部の期間限定聖晶石召喚の終了時刻を2024年3月20日(水) 12:59に変更いたします。",
        "・「CBC2024 ネモピックアップ召喚」 ・「CBC2024 ディオスクロイピックアップ召喚」",
      ],
      "https://news.fate-go.jp/2024/cbc2024_boys_pu/",
    );
    expect(article.schedule.periods[0]).toMatchObject({
      startsAt: "2024-03-10T09:00:00.000Z",
      endsAt: "2024-03-20T03:59:00.000Z",
    });
    expect(result.windows[0]!.associations).toEqual([]);
  });
  it("retains a New Year midnight boundary as the previous UTC date", () => {
    const { article } = inspect(
      "ニューイヤー2024ピックアップ召喚",
      [
        "◆「ニューイヤー2024ピックアップ召喚」期間◆ 期間:2024年1月1日(月) 0:00～1月10日(水) 23:59まで",
      ],
      "https://news.fate-go.jp/2024/newyear2024_pu/",
    );
    expect(article.schedule.periods[0]).toMatchObject({
      startsAt: "2023-12-31T15:00:00.000Z",
      endsAt: "2024-01-10T14:59:00.000Z",
    });
  });
});
