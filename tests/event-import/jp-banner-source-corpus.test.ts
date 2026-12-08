import { describe, expect, it } from "vitest";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import {
  associateJpBannerPickupEvidence,
  parseJpBannerServantCatalogue,
  resolveJpBannerServantMentions,
} from "~/server/services/jp-banner-servants";

// Reduced source excerpts independently checked against official notices on 26 October 2026.
// Wrappers are test markup, not archived full HTML. Do not claim layout/roster completeness.
const caution =
  "同時期に複数の期間限定ピックアップ召喚が開催されている場合は、各召喚個別に召喚回数がカウントされます。また、日替りでピックアップ召喚の内容が切り替わる場合、それぞれ個別に召喚回数がカウントされます。";
const corpus = [
  {
    url: "https://news.fate-go.jp/2026/10/grand_substitute_pu/",
    title: "【期間限定】『「冠位名代戦」 タマモアリアピックアップ召喚』！",
    blocks: [
      "◆『「冠位名代戦」 タマモアリアピックアップ召喚』期間◆ 2026年10月23日(金) 18:00～11月11日(水) 12:59まで",
      "「冠位名代戦」の開幕を記念して、新登場の期間限定サーヴァント「★5(SSR)タマモアリア」をピックアップ！",
      caution,
    ],
    startsAt: "2026-10-23T09:00:00.000Z",
    endsAt: "2026-11-11T03:59:00.000Z",
    names: ["タマモアリア"],
    groups: [],
    separate: false,
    associations: 1,
  },
  {
    url: "https://news.fate-go.jp/2026/10/re_sr_collaboration_pu4/",
    title:
      "【期間限定】「復刻 Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベントピックアップ4召喚」！",
    blocks: [
      "◆「復刻 Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベントピックアップ4召喚」期間◆ 2026年10月16日(金) 18:00～11月4日(水) 12:59まで",
      "期間限定Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベント「復刻版:盈月剣風帖」の開幕を記念して、期間限定サーヴァント「★5(SSR)宮本武蔵(セイバー)」「★5(SSR)ギルガメッシュ(アーチャー)」などを含む11騎と期間限定概念礼装3種をピックアップする5種類の召喚を開催いたします！",
      "※それぞれのピックアップ召喚は、開催期間が異なりますのでご注意ください。",
      caution,
    ],
    startsAt: "2026-10-16T09:00:00.000Z",
    endsAt: "2026-11-04T03:59:00.000Z",
    names: ["宮本武蔵(セイバー)", "ギルガメッシュ(アーチャー)"],
    groups: [{ pickupCount: 5, declaredServantCount: 11 }],
    separate: true,
    associations: 0,
  },
  {
    url: "https://news.fate-go.jp/2025/re_kikiippatsu_pu/",
    title:
      "【追記・更新】【期間限定】「復刻 ぐだぐだ龍馬危機一髪！ピックアップ召喚」！",
    blocks: [
      "◆「復刻 ぐだぐだ龍馬危機一髪！ピックアップ召喚」期間◆ 2025年4月2日(水) 18:00～4月23日(水) 12:59まで",
      "期間限定イベント「復刻:昭和キ神計画 ぐだぐだ龍馬危機一髪！ 消えたノッブヘッドの謎 ライト版」の開幕を記念して、期間限定サーヴァント「★5(SSR)出雲阿国」を含む3騎と期間限定概念礼装3種をピックアップする3種類の召喚を開催！",
      "※それぞれのピックアップ召喚は、開催期間が異なりますのでご注意ください。",
      caution,
    ],
    startsAt: "2025-04-02T09:00:00.000Z",
    endsAt: "2025-04-23T03:59:00.000Z",
    names: ["出雲阿国"],
    groups: [{ pickupCount: 3, declaredServantCount: 3 }],
    separate: true,
    associations: 0,
  },
  {
    url: "https://news.fate-go.jp/2026/10/re_sr_collaboration_pu3/",
    title:
      "【期間限定】「復刻 Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベント 源頼光／丑御前ピックアップ召喚」！",
    blocks: [
      "◆「復刻 Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベント 源頼光／丑御前ピックアップ召喚」期間◆ 2026年10月16日(金) 18:00～11月4日(水) 12:59まで",
      "期間限定Fate/Samurai Remnant×Fate/Grand Orderコラボレーションイベント「復刻版:盈月剣風帖」の開幕を記念して、期間限定サーヴァント「★5(SSR)源頼光／丑御前」「★4(SR)由井正雪」と期間限定概念礼装3種をピックアップ！",
      caution,
    ],
    startsAt: "2026-10-16T09:00:00.000Z",
    endsAt: "2026-11-04T03:59:00.000Z",
    names: ["源頼光/丑御前", "由井正雪"],
    groups: [],
    separate: false,
    associations: 2,
  },
];
const catalogue = parseJpBannerServantCatalogue([
  {
    collectionNo: 483,
    name: "タマモアリア",
    originalName: "タマモアリア",
    rarity: 5,
    className: "rider",
  },
  {
    collectionNo: 153,
    name: "宮本武蔵",
    originalName: "宮本武蔵",
    rarity: 5,
    className: "saber",
  },
  {
    collectionNo: 12,
    name: "ギルガメッシュ",
    originalName: "ギルガメッシュ",
    rarity: 5,
    className: "archer",
  },
  {
    collectionNo: 403,
    name: "源頼光／丑御前",
    originalName: "源頼光／丑御前",
    rarity: 5,
    className: "avenger",
  },
  {
    collectionNo: 404,
    name: "由井正雪",
    originalName: "由井正雪",
    rarity: 4,
    className: "caster",
  },
]);

describe("reviewed JP notice excerpt corpus", () => {
  it("does not turn hypothetical, negated or guaranteed-roll counts into this notice's pickup groups", () => {
    const parsed = parseJpBannerArticle(
      '<div class="article"><h2 class="title">召喚</h2><p>3種類の召喚を開催する場合は、それぞれの開催期間をご確認ください。</p><p>3種類の召喚を開催しません。</p><p>それぞれのピックアップ召喚は、開催期間が異ならない予定です。</p><p>11回召喚では★3以上のサーヴァント1騎確定！</p></div>',
      corpus[0]!.url,
    );
    expect(parsed.schedule.summonGroupEvidence).toEqual([]);
    expect(parsed.schedule.pendingEvidence).not.toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
  });
  it("normalizes full-width declared counts without inferring missing servant totals", () => {
    const parsed = parseJpBannerArticle(
      '<div class="article"><h2 class="title">召喚</h2><p>５種類の召喚を開催します！</p></div>',
      corpus[0]!.url,
    );
    expect(parsed.schedule.summonGroupEvidence[0]).toMatchObject({
      pickupCount: 5,
      declaredServantCount: null,
    });
    expect(parsed.schedule.pendingEvidence).toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
  });
  it.each(corpus)(
    "retains exact periods, declared group evidence and safe limits: $url",
    (fixture) => {
      const html = `<div class="article"><h2 class="title">${fixture.title}</h2>${fixture.blocks.map((block) => `<p>${block}</p>`).join("")}</div>`;
      const parsed = parseJpBannerArticle(html, fixture.url);
      expect(parsed.schedule.periods).toHaveLength(1);
      expect(parsed.schedule.periods[0]).toMatchObject({
        startsAt: fixture.startsAt,
        endsAt: fixture.endsAt,
        issues: [],
      });
      expect(
        parsed.schedule.servantMentions.map((mention) => mention.name),
      ).toEqual(fixture.names);
      expect(
        parsed.schedule.summonGroupEvidence.map(
          ({ pickupCount, declaredServantCount }) => ({
            pickupCount,
            declaredServantCount,
          }),
        ),
      ).toEqual(fixture.groups);
      expect(
        parsed.schedule.pendingEvidence.includes(
          "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
        ),
      ).toBe(fixture.separate);
      const names = resolveJpBannerServantMentions(
        parsed.schedule.servantMentions,
        catalogue,
      );
      const result = associateJpBannerPickupEvidence(
        parsed.schedule,
        names,
        parsed.kind,
      );
      expect(
        result.windows.reduce(
          (count, window) => count + window.associations.length,
          0,
        ),
      ).toBe(fixture.associations);
      expect(
        result.windows.every(
          (window) =>
            window.rosterComplete === false && !window.publicationAllowed,
        ),
      ).toBe(true);
    },
  );
  it("does not treat one parsed child as complete coverage of a declared multi-pickup notice", () => {
    const fixture = corpus[1]!;
    const parsed = parseJpBannerArticle(
      `<div class="article"><h2 class="title">召喚</h2>${fixture.blocks.map((block) => `<p>${block}</p>`).join("")}<p>「宮本武蔵(セイバー)ピックアップ召喚」期間 2026年10月16日 18:00～11月4日 12:59</p></div>`,
      fixture.url,
    );
    expect(
      parsed.schedule.periods.some(
        (period) => period.scope === "LABELLED_SUMMON",
      ),
    ).toBe(true);
    expect(parsed.schedule.pendingEvidence).toContain(
      "INDIVIDUAL_PICKUP_WINDOWS_UNRESOLVED",
    );
  });
});
