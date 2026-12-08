import { describe, it, expect } from "vitest";
import { extractJpBannerSchedule } from "~/server/services/jp-banner-schedule";
const parse = (block: string) =>
  extractJpBannerSchedule({
    sourceUrl: "https://news.fate-go.jp/2024/mystery_house_crafters_pu/",
    title: "ピックアップ召喚",
    blocks: [block],
    images: [],
    summonContent: true,
    evidenceComplete: true,
  });
describe("unparsed JP schedule detection", () => {
  it.each([
    "ピックアップ対象の期間限定概念礼装3種は、装備すると期間限定イベント「ぶち壊せ！ ミステリーハウス･クラフターズ ～星の鉱員と日の出の翼～」におけるイベントアイテムのドロップ獲得数がアップします。",
    "ピックアップ対象の期間限定概念礼装3種は、イベント「A - B」で効果があります。",
  ])(
    "does not confuse a Craft Essence count and title separator with a date",
    (block) => {
      expect(parse(block).unparsedPeriods).toEqual([]);
    },
  );
  it.each([
    "本召喚の開催期間は2025/02/12 18:00 ~ 2025/03/05 12:59です。",
    "本召喚の開催期間中である2024年12月23日 13:00～18:00はメンテナンスです。",
  ])("retains actual unsupported dates and maintenance periods", (block) => {
    expect(parse(block).unparsedPeriods).toHaveLength(1);
  });
});
