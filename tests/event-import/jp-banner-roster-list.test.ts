import { describe, expect, it } from "vitest";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import {
  associateJpBannerPickupEvidence,
  parseJpBannerServantCatalogue,
  resolveJpBannerServantMentions,
} from "~/server/services/jp-banner-servants";

const url = "https://news.fate-go.jp/2026/10/re_sr_collaboration_pu3/";
// Observed roster markup; title and period wrappers below are reduced test scaffolding.
const roster =
  "<p><span>【ピックアップ対象】</span><br><span>▼期間限定サーヴァント</span><br><span>・★5(SSR)源頼光／丑御前</span> <span>・★4(SR)由井正雪</span></p>";
const essence =
  "<p>▼期間限定概念礼装<br>・★5(SSR)二天一流の女 ・★4(SR)萍水相逢</p>";
const period =
  "<p>「復刻 コラボレーションイベント 源頼光／丑御前ピックアップ召喚」期間 2026年10月16日 18:00～11月4日 12:59</p>";
const article = (body: string) =>
  `<div class="article"><h2 class="title">復刻 コラボレーションイベント 源頼光／丑御前ピックアップ召喚</h2>${body}</div>`;
const catalogue = parseJpBannerServantCatalogue([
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
const inspect = (body: string) => parseJpBannerArticle(article(body), url);
const link = (body: string) => {
  const parsed = inspect(body);
  return associateJpBannerPickupEvidence(
    parsed.schedule,
    resolveJpBannerServantMentions(parsed.schedule.servantMentions, catalogue),
    parsed.kind,
  );
};
describe("explicit pickup servant lists", () => {
  it("extracts an observed pickup-list excerpt without Craft Essences or an intro dependency", () => {
    const parsed = inspect(period + roster + essence);
    expect(parsed.schedule.pickupRosterLists).toHaveLength(1);
    expect(parsed.schedule.pickupRosterLists[0]).toMatchObject({
      subset: "LIMITED",
      issues: [],
      members: [
        { name: "源頼光/丑御前", rarity: 5 },
        { name: "由井正雪", rarity: 4 },
      ],
    });
    expect(
      parsed.schedule.servantMentions.map((mention) => mention.name),
    ).toEqual(["源頼光/丑御前", "由井正雪"]);
    expect(
      link(period + roster + essence).windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([403, 404]);
    expect(link(period + roster + essence).windows[0]!.rosterComplete).toBe(
      false,
    );
  });
  it("retains source-list evidence hashes in linked associations", () => {
    const parsed = inspect(period + roster);
    const result = link(period + roster);
    expect(
      result.windows[0]!.associations.every((association) =>
        association.rosterListEvidenceHashes.includes(
          parsed.schedule.pickupRosterLists[0]!.evidenceHash,
        ),
      ),
    ).toBe(true);
  });
  it.each([
    roster.replace("【ピックアップ対象】", "【イベントボーナス対象】"),
    roster.replace("▼期間限定サーヴァント", "▼期間限定概念礼装"),
    "<p>【ピックアップ対象】</p><p>▼期間限定サーヴァント ・★5(SSR)源頼光／丑御前</p>",
    "<p>【ピックアップ対象】▼期間限定概念礼装「★5(SSR)サーヴァントへの願い」「★4(SR)偽のサーヴァント」</p>",
  ])(
    "does not inherit another heading or confuse other lists with servant pickups %#",
    (body) => {
      const parsed = inspect(period + body);
      expect(parsed.schedule.pickupRosterLists).toEqual([]);
      expect(parsed.schedule.servantMentions).toEqual([]);
    },
  );
  it.each([
    roster.replace("★4(SR)", "★4(SSR)"),
    roster.replace("・★4(SR)由井正雪", "説明文が途中にあります。"),
    roster.replace("・★4(SR)由井正雪", "・★5(SSR)源頼光／丑御前"),
    roster.replace(
      "・★4(SR)由井正雪",
      "▼期間限定概念礼装 ・★5(SSR)二天一流の女",
    ),
    roster.replace("・★4(SR)由井正雪", "「★4(SR)由井正雪」"),
  ])(
    "keeps malformed, duplicate and mixed-role lists unresolved without publishing members %#",
    (body) => {
      const parsed = inspect(period + body);
      expect(
        parsed.schedule.pickupRosterLists[0]!.issues.length,
      ).toBeGreaterThan(0);
      expect(parsed.schedule.servantMentions).toEqual([]);
      expect(parsed.schedule.pendingEvidence).toContain(
        "PICKUP_ROSTER_LIST_UNRESOLVED",
      );
      expect(link(period + body).windows[0]!.associations).toEqual([]);
    },
  );
  it("does not spread a list across multiple pickup periods", () => {
    const another =
      "<p>「別のピックアップ召喚」期間 2026年10月17日 18:00～11月4日 12:59</p>";
    const result = link(period + another + roster);
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([403]);
  });
  it("does not apply a whole list when the notice declares multiple pickups or a visual schedule", () => {
    for (const extra of [
      "<p>3種類の召喚を開催します！</p>",
      '<p><img src="/wp-content/uploads/calendar.png" alt="召喚スケジュール"></p>',
    ]) {
      expect(
        link(period + roster + extra).windows[0]!.associations.map(
          (association) => association.servantId,
        ),
      ).toEqual([403]);
    }
  });
  it("does not accept a rarity label with no servant name", () => {
    const parsed = inspect(period + roster.replace("源頼光／丑御前", ""));
    expect(parsed.schedule.pickupRosterLists[0]!.issues).toContain(
      "EMPTY_PICKUP_ROSTER_NAME",
    );
    expect(parsed.schedule.servantMentions).toEqual([]);
  });
  it("does not combine competing pickup lists in one notice", () => {
    const result = link(
      period + roster + roster.replace("由井正雪", "未解決のサーヴァント"),
    );
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([403]);
  });
  it("does not accept a partly unresolved list as a fully linked group", () => {
    const result = link(
      period + roster.replace("由井正雪", "未解決のサーヴァント"),
    );
    expect(
      result.windows[0]!.associations.map(
        (association) => association.servantId,
      ),
    ).toEqual([403]);
    expect(result.unassociatedMentionHashes).toHaveLength(1);
    expect(result.windows[0]!.rosterComplete).toBe(false);
  });
});
