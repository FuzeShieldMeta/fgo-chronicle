import { describe, expect, it, vi } from "vitest";
import {
  fetchJpBannerArticle,
  inventoryJpBannerAnnouncements,
  parseJpBannerArticle,
} from "~/server/services/jp-banner-inventory";

const url = "https://news.fate-go.jp/2025/example_pu/";
const article = (body: string, title = "架空のピックアップ召喚") =>
  `<div class="article"><div class="title">${title}</div><div class="wrap">${body}</div></div>`;
const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html" } });
const index = `<ul class="list_news"><li><p class="title">架空の召喚</p><p class="date">2025.04.02</p><a href="${url}"></a></li><li><p class="title">別のお知らせ</p><p class="date">2025.04.02</p><a href="/2025/other/"></a></li></ul><div class="pager"></div>`;

describe("read-only JP article inspection", () => {
  it("collects scoped summon text and approved image references without inventing windows", () => {
    const report = parseJpBannerArticle(
      article(
        '<p>召喚期間 2025年4月2日 18:00～4月23日 12:59</p><p><img src="/wp-content/uploads/2025/calendar.png" alt="召喚スケジュール"></p>',
      ),
      url,
    );
    expect(report).toMatchObject({
      kind: "SUMMON_CONTENT",
      publicationAllowed: false,
      title: "架空のピックアップ召喚",
      imageReferences: [
        {
          url: "https://news.fate-go.jp/wp-content/uploads/2025/calendar.png",
          alt: "召喚スケジュール",
        },
      ],
    });
    expect(report.evidenceBlocks).toContain(
      "召喚期間 2025年4月2日 18:00～4月23日 12:59",
    );
    expect(report).not.toHaveProperty("startsAt");
    expect(report).not.toHaveProperty("servants");
  });
  it("does not classify ordinary news from footer/sidebar summon links", () => {
    const report = parseJpBannerArticle(
      article(
        "<p>利用規約に違反する行為への対応についてお知らせします。</p>",
        "利用規約について",
      ) + "<footer>ピックアップ召喚</footer>",
      url,
    );
    expect(report).toMatchObject({
      kind: "NOT_RELEVANT",
      reasons: ["TEXT_ONLY_NON_SUMMON_NOTICE"],
    });
    expect(report.schedule.pendingEvidence).toEqual([]);
  });
  it("does not discard an image-only or embedded-content notice without interpretation", () => {
    for (const content of [
      '<img src="/wp-content/uploads/2025/chart.png">',
      '<iframe src="https://example.test/video"></iframe>',
      '<svg><rect width="10" height="10"/></svg>',
      '<div style="background-image:url(/schedule.png)"></div>',
    ]) {
      expect(
        parseJpBannerArticle(article(content, "お知らせ"), url),
      ).toMatchObject({ kind: "UNRESOLVED" });
    }
  });
  it("ignores script/template text as source evidence", () => {
    expect(
      parseJpBannerArticle(
        article(
          "<p>利用規約についてのお知らせです。</p><script>召喚</script><template>召喚</template>",
          "お知らせ",
        ),
        url,
      ).kind,
    ).toBe("NOT_RELEVANT");
  });
  it("keeps restricted content separate without turning daily paid summon wording into paid-only classification", () => {
    expect(
      parseJpBannerArticle(article("<p>召喚期間</p>", "有償福袋召喚"), url)
        .kind,
    ).toBe("RESTRICTED_SUMMON_CONTENT");
    expect(
      parseJpBannerArticle(
        article("<p>有償聖晶石による1日1回の召喚も利用できます。</p>"),
        url,
      ).kind,
    ).toBe("SUMMON_CONTENT");
  });
  it("rejects unsupported layouts and retains unsafe image references as unresolved rather than fetching them", () => {
    expect(() =>
      parseJpBannerArticle("<html>No article</html>", url),
    ).toThrow();
    const report = parseJpBannerArticle(
      article('<p>召喚スケジュール</p><img src="http://127.0.0.1/private">'),
      url,
    );
    expect(report.kind).toBe("UNRESOLVED");
    expect(report.reasons).toContain("UNSUPPORTED_IMAGE_REFERENCE");
    expect(JSON.stringify(report)).not.toContain("127.0.0.1");
  });
  it("fetches only validated article paths without following redirects", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(article("<p>召喚期間</p>")));
    await fetchJpBannerArticle(url, fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ redirect: "manual", credentials: "omit" }),
    );
    await expect(
      fetchJpBannerArticle("https://news.fate-go.jp/", fetchFn),
    ).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("opts in to bounded inspection, retaining untouched articles", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(article("<p>召喚期間</p>")));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report).toMatchObject({
      inspectionLimited: true,
      counts: {
        inspectedArticles: 1,
        awaitingArticleInspection: 1,
        parsedBanners: 0,
        publishedBanners: 0,
      },
    });
    expect(report.articles[0]).toMatchObject({
      inspectionStatus: "INSPECTED",
      inspection: { kind: "SUMMON_CONTENT" },
    });
  });
  it("reports period evidence without counting it as a parsed or published banner", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(
        html(
          article(
            "<table><tr><td><p>召喚期間 2025年4月2日 18:00～4月23日 12:59</p></td></tr></table>",
          ),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1 },
      { fetchFn },
    );
    expect(report.counts).toMatchObject({
      extractedPeriodCandidates: 1,
      timedSummonPeriodCandidates: 1,
      articlesAwaitingScheduleEvidence: 1,
      parsedBanners: 0,
      publishedBanners: 0,
    });
    expect(report.status).toBe("succeeded");
    expect(report.articles[0]!.inspection!.schedule.periods).toHaveLength(1);
  });
  it("separates fetch failure from unsupported content without losing discoveries", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockRejectedValueOnce(new Error("secret database password"))
      .mockResolvedValueOnce(
        html(article("<p>一般のお知らせです。</p>", "お知らせ")),
      );
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 2 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      counts: {
        discoveredArticles: 2,
        failedArticleInspections: 1,
        notRelevant: 1,
      },
    });
    expect(report.articles[0]).toMatchObject({
      inspectionStatus: "FETCH_FAILED",
    });
    expect(JSON.stringify(report)).not.toContain("password");
  });
  it("validates the inspection budget before any network request", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const inspect of [-1, 21, NaN, 1.5])
      await expect(
        inventoryJpBannerAnnouncements({ inspect }, { fetchFn }),
      ).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("keeps linked subannouncements for later traversal instead of declaring their parent irrelevant", () => {
    const report = parseJpBannerArticle(
      article(
        '<p>詳細は<a href="/2025/child_pu/#schedule">こちら</a></p><a href="#local">目次</a><a href="https://evil.test/2025/child/">外部</a>',
        "お知らせ",
      ),
      url,
    );
    expect(report).toMatchObject({
      kind: "UNRESOLVED",
      linkedArticles: ["https://news.fate-go.jp/2025/child_pu/"],
    });
    expect(report.reasons).toContain("LINKED_ARTICLES_UNINSPECTED");
  });
  it("distinguishes a fetched but unsupported page from a retrieval failure", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html("<p>Changed article markup</p>"));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      counts: { unresolved: 1, failedArticleInspections: 1 },
      articleFailures: [{ url, code: "ARTICLE_PARSE_FAILED" }],
    });
    expect(report.articles[0]).toMatchObject({
      inspectionStatus: "UNRESOLVED",
      issues: [],
    });
    expect(report.counts.indexMetadataIssues).toBe(0);
  });
  it("does not treat a summon heading alone as a successfully inspected body", () => {
    const report = parseJpBannerArticle(article(""), url);
    expect(report).toMatchObject({
      kind: "UNRESOLVED",
      reasons: ["EMPTY_ARTICLE_CONTENT"],
    });
  });
  it("marks evidence truncation as unresolved instead of implying complete extraction", () => {
    const report = parseJpBannerArticle(
      article("<p>召喚期間</p>".repeat(1025)),
      url,
    );
    expect(report.kind).toBe("UNRESOLVED");
    expect(report.reasons).toContain("ARTICLE_EVIDENCE_LIMIT");
    expect(report.evidenceBlocks).toHaveLength(1024);
  });
  it("retains nearby source text for unnamed images and repeated image occurrences", () => {
    const report = parseJpBannerArticle(
      article(
        '<p>召喚スケジュール</p><p><img src="/wp-content/uploads/calendar.png"></p><p>サーヴァントの紹介</p><p><img src="/wp-content/uploads/calendar.png"></p>',
      ),
      url,
    );
    expect(report.imageReferences.map((image) => image.context)).toEqual([
      "召喚スケジュール",
      "サーヴァントの紹介",
    ]);
    expect(report.imageReferences.every((image) => image.alt === "")).toBe(
      true,
    );
  });
  it("does not discard mixed-language summon evidence", () => {
    expect(
      parseJpBannerArticle(
        article(
          "<p>Pickup Summon period: see the schedule below.</p>",
          "Announcement",
        ),
        url,
      ).kind,
    ).toBe("SUMMON_CONTENT");
  });
  it("does not infer the content of an unsupported outbound source link", () => {
    const report = parseJpBannerArticle(
      article(
        '<p>詳しくは<a href="https://example.test/chart.pdf">こちら</a></p>',
        "お知らせ",
      ),
      url,
    );
    expect(report.kind).toBe("UNRESOLVED");
    expect(report.reasons).toContain("UNINTERPRETED_LINK_REFERENCE");
  });
});
