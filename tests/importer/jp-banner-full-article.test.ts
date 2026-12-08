import { describe, expect, it } from "vitest";
import {
  boundJpBannerTextEvidence,
  extractJpBannerSchedule,
  JP_BANNER_TEXT_EVIDENCE_LIMITS,
} from "~/server/services/jp-banner-schedule";
import {
  parseJpBannerArticle,
  inventoryJpBannerAnnouncements,
  JP_BANNER_INVENTORY_LIMITS,
} from "~/server/services/jp-banner-inventory";
import { previewJpBannerProjection } from "~/server/services/jp-banner-projection";
import { JP_BANNER_SERVANT_SOURCE } from "~/server/services/jp-banner-servants";
const url = "https://news.fate-go.jp/2025/full_article_pu/";
const title = "架空ピックアップ召喚";
const period = "「架空ピックアップ召喚」期間 2025年2月12日 18:00～3月5日 12:59";
const html = (blocks: string[], heading = title) =>
  `<div class="article"><h2 class="title">${heading}</h2>${blocks.map((block) => `<p>${block}</p>`).join("")}</div>`;
const input = (blocks: string[]) => ({
  sourceUrl: url,
  title,
  blocks,
  images: [],
  summonContent: true,
  evidenceComplete: true,
});
describe("bounded complete JP article text", () => {
  it("uses the approved shared limits in inspection and extraction", () => {
    expect(JP_BANNER_TEXT_EVIDENCE_LIMITS).toEqual({
      maxBlocks: 1024,
      maxBlockCharacters: 4000,
      maxTotalCharacters: 65536,
    });
    expect(JP_BANNER_INVENTORY_LIMITS).toMatchObject({
      maxEvidenceBlocks: 1024,
      maxEvidenceCharacters: 4000,
      maxTotalEvidenceCharacters: 65536,
      maxBodyBytes: 2097152,
      maxNodes: 50000,
      maxImageReferences: 100,
    });
  });
  it("accepts exactly 1024 blocks and rejects the next block", () => {
    const blocks = Array.from({ length: 1024 }, () => "説明");
    expect(boundJpBannerTextEvidence(blocks).budget).toMatchObject({
      observedBlocks: 1024,
      retainedBlocks: 1024,
      exceededLimits: [],
    });
    expect(() => extractJpBannerSchedule(input(blocks))).not.toThrow();
    blocks.push("末尾");
    expect(boundJpBannerTextEvidence(blocks).budget.exceededLimits).toContain(
      "BLOCK_COUNT",
    );
    expect(() => extractJpBannerSchedule(input(blocks))).toThrow(
      "extraction limit",
    );
  });
  it("enforces the per-block limit independently of the total budget", () => {
    expect(
      boundJpBannerTextEvidence(["あ".repeat(4000)]).budget.exceededLimits,
    ).toEqual([]);
    const over = boundJpBannerTextEvidence(["あ".repeat(4001)]);
    expect(over.budget).toMatchObject({
      observedCharacters: 4001,
      retainedCharacters: 4000,
      exceededLimits: ["BLOCK_CHARACTERS"],
    });
    expect(() => extractJpBannerSchedule(input(["あ".repeat(4001)]))).toThrow(
      "extraction limit",
    );
  });
  it("accepts exactly 65536 code units and rejects the next one without relying on block count", () => {
    const blocks = [
      ...Array.from({ length: 16 }, () => "あ".repeat(4000)),
      "い".repeat(1536),
    ];
    expect(boundJpBannerTextEvidence(blocks).budget).toMatchObject({
      observedCharacters: 65536,
      retainedCharacters: 65536,
      exceededLimits: [],
    });
    expect(() => extractJpBannerSchedule(input(blocks))).not.toThrow();
    expect(boundJpBannerTextEvidence([...blocks, ""]).blocks).toEqual([
      ...blocks,
      "",
    ]);
    blocks[16] += "う";
    expect(boundJpBannerTextEvidence(blocks).budget).toMatchObject({
      observedCharacters: 65537,
      retainedCharacters: 65536,
      exceededLimits: ["TOTAL_CHARACTERS"],
    });
    expect(() => extractJpBannerSchedule(input(blocks))).toThrow(
      "extraction limit",
    );
  });
  it("counts UTF-16 code units consistently for astral characters", () => {
    const blocks = Array.from({ length: 16 }, () => "😀".repeat(2000));
    blocks.push("😀".repeat(768));
    expect(boundJpBannerTextEvidence(blocks).budget.observedCharacters).toBe(
      65536,
    );
    expect(boundJpBannerTextEvidence(blocks).budget.exceededLimits).toEqual([]);
    blocks[16] += "😀";
    expect(boundJpBannerTextEvidence(blocks).budget.exceededLimits).toEqual([
      "TOTAL_CHARACTERS",
    ]);
  });
  it("keeps a bounded source-order diagnostic prefix and does not mutate inputs", () => {
    const blocks = [
      "先頭",
      ...Array.from({ length: 20 }, (_, i) => String(i).repeat(3500)),
      "末尾",
    ];
    const before = [...blocks],
      result = boundJpBannerTextEvidence(blocks);
    expect(result.blocks[0]).toBe("先頭");
    expect(result.blocks.join("").length).toBeLessThanOrEqual(65536);
    expect(result.blocks).not.toContain("末尾");
    expect(result.budget.exceededLimits).toContain("TOTAL_CHARACTERS");
    expect(blocks).toEqual(before);
  });
  it("extracts dates and pickup names after block 80 instead of silently dropping the tail", () => {
    const article = parseJpBannerArticle(
      html([
        ...Array.from({ length: 180 }, () => "説明"),
        period,
        "期間限定サーヴァント「★5(SSR)架空」をピックアップ！",
      ]),
      url,
    );
    expect(article.kind).toBe("SUMMON_CONTENT");
    expect(article.reasons).toEqual([]);
    expect(article.textEvidenceBudget.article).toMatchObject({
      observedBlocks: 183,
      retainedBlocks: 183,
      exceededLimits: [],
    });
    expect(article.schedule.periods[0]).toMatchObject({
      startsAt: "2025-02-12T09:00:00.000Z",
      endsAt: "2025-03-05T03:59:00.000Z",
    });
    expect(article.schedule.servantMentions).toMatchObject([
      { name: "架空", rarity: 5 },
    ]);
    expect(article.schedule.pendingEvidence).not.toContain(
      "INCOMPLETE_ARTICLE_EVIDENCE",
    );
  });
  it("retains restrictions found after block 80 rather than treating a long notice as ordinary", () => {
    const article = parseJpBannerArticle(
      html(
        [...Array.from({ length: 180 }, () => "説明"), period],
        "有償聖晶石 福袋召喚",
      ),
      url,
    );
    expect(article.kind).toBe("RESTRICTED_SUMMON_CONTENT");
    expect(article.restrictionEvidence?.terms).toEqual(["有償", "福袋"]);
    expect(
      previewJpBannerProjection(article.schedule, article.kind).status,
    ).toBe("HELD");
  });
  it.each(["count", "total", "block"])(
    "holds over-budget article evidence and exposes the actual %s limit",
    (kind) => {
      const blocks =
        kind === "count"
          ? Array.from({ length: 1025 }, () => "説明")
          : kind === "total"
            ? Array.from({ length: 17 }, () => "あ".repeat(4000))
            : ["あ".repeat(4001)];
      const article = parseJpBannerArticle(html([period, ...blocks]), url);
      expect(article.kind).toBe("UNRESOLVED");
      expect(article.reasons).toContain("ARTICLE_EVIDENCE_LIMIT");
      expect(article.schedule.pendingEvidence).toContain(
        "INCOMPLETE_ARTICLE_EVIDENCE",
      );
      expect(article.evidenceBlocks.length).toBeLessThanOrEqual(1024);
      expect(article.evidenceBlocks.join("").length).toBeLessThanOrEqual(65536);
      expect(article.textEvidenceBudget.article.exceededLimits).toContain(
        kind === "count"
          ? "BLOCK_COUNT"
          : kind === "total"
            ? "TOTAL_CHARACTERS"
            : "BLOCK_CHARACTERS",
      );
    },
  );
  it("holds a grouped roster that exceeds the block budget even when individual paragraphs fit", () => {
    const paragraphs = [
      period,
      "【ピックアップ対象】 ▼期間限定サーヴァント ・★5(SSR)" +
        "あ".repeat(2100),
      "▼恒常サーヴァント ・★4(SR)" + "い".repeat(2100),
    ];
    const article = parseJpBannerArticle(html(paragraphs), url);
    expect(article.textEvidenceBudget.article.exceededLimits).toEqual([]);
    expect(article.textEvidenceBudget.schedule.exceededLimits).toContain(
      "BLOCK_CHARACTERS",
    );
    expect(article.kind).toBe("UNRESOLVED");
    expect(article.schedule.pendingEvidence).toContain(
      "INCOMPLETE_ARTICLE_EVIDENCE",
    );
  });
  it("preserves incomplete/image holds independently of the new text budget", () => {
    const article = parseJpBannerArticle(
      html([period]).replace(
        "</div>",
        '<img src="https://news.fate-go.jp/wp-content/uploads/schedule.png" alt="召喚スケジュール"></div>',
      ),
      url,
    );
    expect(article.textEvidenceBudget.article.exceededLimits).toEqual([]);
    expect(article.schedule.pendingEvidence).toContain(
      "IMAGE_SCHEDULE_UNINTERPRETED",
    );
    expect(article.publicationAllowed).toBe(false);
  });
  it("keeps the existing image reference limit instead of hiding non-text coverage gaps", () => {
    const article = parseJpBannerArticle(
      html([period]).replace(
        "</div>",
        '<img src="https://news.fate-go.jp/wp-content/uploads/example.png">'.repeat(
          101,
        ) + "</div>",
      ),
      url,
    );
    expect(article.kind).toBe("SUMMON_CONTENT");
    expect(article.reasons).toContain("IMAGE_REFERENCE_LIMIT");
    expect(article.imageReferences.length).toBeLessThanOrEqual(100);
  });
  it("runs the normal inventory path over saved long HTML and catalogue responses", async () => {
    const saved = html([
      ...Array.from({ length: 180 }, () => "説明"),
      period,
      "期間限定サーヴァント「★5(SSR)架空」をピックアップ！",
    ]);
    const calls: string[] = [];
    const result = await inventoryJpBannerAnnouncements(
      { articleUrls: [url], resolveServants: true, projectNa: true },
      {
        fetchFn: async (input) => {
          const address =
            input instanceof Request ? input.url : input.toString();
          calls.push(address);
          if (address === url)
            return new Response(saved, {
              headers: { "content-type": "text/html" },
            });
          if (address === JP_BANNER_SERVANT_SOURCE)
            return Response.json([
              {
                collectionNo: 990001,
                name: "架空",
                originalName: "架空",
                rarity: 5,
                className: "rider",
              },
            ]);
          throw new Error("Uncached request forbidden");
        },
      },
    );
    const inspection = result.articles[0]!.inspection!;
    expect(inspection.servantIdentities).toMatchObject([
      { status: "MATCHED", servantId: 990001 },
    ]);
    expect(inspection.naProjection!.windows[0]).toMatchObject({
      projectedStartsAt: "2027-02-12T04:00:00.000Z",
      projectedEndsAt: "2027-03-05T03:59:00.000Z",
    });
    expect(inspection.publicationAllowed).toBe(false);
    expect(calls).toEqual([url, JP_BANNER_SERVANT_SOURCE]);
  });
});
