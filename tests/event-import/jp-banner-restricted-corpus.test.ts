import { describe, expect, it } from "vitest";
import { parseJpBannerArticle } from "~/server/services/jp-banner-inventory";
import { previewJpBannerProjection } from "~/server/services/jp-banner-projection";
import { associateJpBannerPickupEvidence } from "~/server/services/jp-banner-servants";

// Reduced excerpts checked against the official notices on 26 October 2026.
// Wrappers and limit-pressure paragraphs are synthetic, not full archived pages.
const sources = [
  {
    url: "https://news.fate-go.jp/2025/luckybag2025/",
    title:
      "【追記・更新】【期間限定】「2025年お正月福袋召喚(男女別×三騎士･四騎士･EXTRA別×宝具タイプ･効果別)」！",
    period:
      "◆「2025年お正月福袋召喚(男女別×三騎士･四騎士･EXTRA別×宝具タイプ･効果別)」期間◆ 期間:2025年1月1日(水) 0:00～1月15日(水) 12:59まで",
    terms: ["福袋"],
    start: "2024-12-31T15:00:00.000Z",
    end: "2025-01-15T03:59:00.000Z",
  },
  {
    url: "https://news.fate-go.jp/2025/10th_destiny_1/",
    title: "【期間限定】「デスティニーオーダー召喚(七騎士)」開催！",
    period:
      "◆「デスティニーオーダー召喚(七騎士)」期間◆ 2025年8月3日(日) 18:00～8月13日(水) 12:59まで",
    terms: ["デスティニーオーダー"],
    start: "2025-08-03T09:00:00.000Z",
    end: "2025-08-13T03:59:00.000Z",
  },
];
const html = (title: string, body: string) =>
  `<div class="article"><h2 class="title">${title}</h2>${body}</div>`;
describe("restricted notice corpus and independent evidence limits", () => {
  it.each(sources)(
    "retains restricted title evidence and source clocks: $url",
    (source) => {
      const parsed = parseJpBannerArticle(
        html(source.title, `<p>${source.period}</p>`),
        source.url,
      );
      expect(parsed.kind).toBe("RESTRICTED_SUMMON_CONTENT");
      expect(parsed.restrictionEvidence).toEqual({
        basis: "TITLE_HINT",
        terms: source.terms,
      });
      expect(parsed.schedule.periods[0]).toMatchObject({
        startsAt: source.start,
        endsAt: source.end,
      });
      const projection = previewJpBannerProjection(
        parsed.schedule,
        parsed.kind,
      );
      expect(projection).toMatchObject({ status: "HELD", windows: [] });
      expect(projection.issues).toContain("RESTRICTED_SUMMON_NOTICE");
      expect(
        associateJpBannerPickupEvidence(
          parsed.schedule,
          [],
          parsed.kind,
        ).windows.every(
          (window) => !window.associations.length && !window.publicationAllowed,
        ),
      ).toBe(true);
    },
  );
  it.each(sources)(
    "does not lose restriction hints when a long notice is incomplete: $url",
    (source) => {
      const parsed = parseJpBannerArticle(
        html(
          source.title,
          `<p>${source.period}</p>` + "<p>追加の対象一覧</p>".repeat(1025),
        ),
        source.url,
      );
      expect(parsed.kind).toBe("UNRESOLVED");
      expect(parsed.reasons).toContain("ARTICLE_EVIDENCE_LIMIT");
      expect(parsed.restrictionEvidence).toEqual({
        basis: "TITLE_HINT",
        terms: source.terms,
      });
      expect(parsed.schedule.pendingEvidence).toContain(
        "INCOMPLETE_ARTICLE_EVIDENCE",
      );
      expect(
        previewJpBannerProjection(parsed.schedule, parsed.kind),
      ).toMatchObject({
        status: "HELD",
        windows: [],
        publicationAllowed: false,
      });
    },
  );
  it("does not establish ordinary summon rules from an absent title hint", () => {
    const parsed = parseJpBannerArticle(
      html(
        "ピックアップ召喚",
        "<p>有償聖晶石による1日1回の召喚も利用できます。</p>",
      ),
      sources[0]!.url,
    );
    expect(parsed.restrictionEvidence).toBeNull();
    expect(parsed.kind).toBe("SUMMON_CONTENT");
    expect(parsed.publicationAllowed).toBe(false);
  });
  it("does not use an unretained oversized title as restriction evidence", () => {
    const parsed = parseJpBannerArticle(
      html("召喚" + "あ".repeat(1000) + "有償", "<p>召喚</p>"),
      sources[0]!.url,
    );
    expect(parsed.reasons).toContain("ARTICLE_TITLE_LIMIT");
    expect(parsed.restrictionEvidence).toBeNull();
    expect(parsed.kind).toBe("UNRESOLVED");
  });
  it("preserves mixed-language restricted title classification", () => {
    const parsed = parseJpBannerArticle(
      html("有償 Pickup Summon", "<p>Summon period</p>"),
      sources[0]!.url,
    );
    expect(parsed.kind).toBe("RESTRICTED_SUMMON_CONTENT");
    expect(parsed.restrictionEvidence).toEqual({
      basis: "TITLE_HINT",
      terms: ["有償"],
    });
  });
});
