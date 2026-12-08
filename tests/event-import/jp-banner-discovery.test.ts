import { describe, expect, it, vi } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";

const parent = "https://news.fate-go.jp/2025/parent_pu/";
const child = "https://news.fate-go.jp/2025/child_pu/";
const other = "https://news.fate-go.jp/2025/other_pu/";
const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html" } });
const body = (
  links: string[] = [],
  title = "テストピックアップ召喚",
  period = "2025年4月2日 18:00～4月23日 12:59",
) =>
  `<div class="article"><h2 class="title">${title}</h2><p>「${title}」期間 ${period}</p>${links.map((url) => `<a href="${url}">詳細</a>`).join("")}</div>`;
const index = `<ul class="list_news"><li><p class="title">テスト召喚</p><p class="date">2025.04.02</p><a href="${parent}"></a></li><li><p class="title">別の召喚</p><p class="date">2025.04.02</p><a href="${child}"></a></li></ul><div class="pager"></div>`;

describe("bounded direct and linked JP notice discovery", () => {
  it("looks up a direct notice without an index and preserves independent body metadata", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(html(body()));
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], projectNa: true },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0]![0]).toBe(parent);
    expect(report).toMatchObject({
      scope: "DIRECT_JP_ARTICLE_SELECTION",
      startPage: null,
      requestedPages: 0,
      coverageLimited: true,
      stopReason: "EXPLICIT_ARTICLES",
      counts: { inspectedArticles: 1, projectedPeriodCandidates: 1 },
    });
    expect(report.articles[0]).toMatchObject({
      sourceRecordId: "publisher:JP:article:/2025/parent_pu/",
      discovery: "DIRECT_LOOKUP",
      title: null,
      listedDay: null,
      indexUrls: [],
      linkedFrom: [],
      issues: [],
      inspection: { title: "テストピックアップ召喚" },
    });
  });
  it("deduplicates canonical direct URLs and can inventory without inspecting", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent, parent.replace(".jp/", ".jp:443/")], inspect: 0 },
      { fetchFn },
    );
    expect(report.counts.discoveredArticles).toBe(1);
    expect(report.counts.awaitingArticleInspection).toBe(1);
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it.each([
    { articleUrls: [] },
    { articleUrls: Array(21).fill(parent) },
    { articleUrls: ["https://evil.test/2025/parent_pu/"] },
    { articleUrls: ["https://news.fate-go.jp/"] },
    { articleUrls: ["https://news.fate-go.jp/2025/parent_pu/?secret=hidden"] },
    { articleUrls: [parent], pages: 1 },
    { articleUrls: [parent], startPage: 1 },
    { articleUrls: [parent], inspect: 20, followLinks: 1 },
    { followLinks: 1 },
    { articleUrls: [parent], followLinks: -1 },
    { articleUrls: [parent], followLinks: 1.5 },
  ])(
    "rejects invalid modes, URLs and budgets before requests %#",
    async (options) => {
      const fetchFn = vi.fn<typeof fetch>();
      await expect(
        inventoryJpBannerAnnouncements(options, { fetchFn }),
      ).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );
  it("never follows links by default", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(body([child])));
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent] },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(report.articles[0]!.inspection!.linkedArticles).toEqual([child]);
    expect(report.linkedTraversal).toMatchObject({
      stopReason: "NOT_REQUESTED",
      discoveredArticles: 0,
    });
  });
  it("follows bounded links through the same parser, keeps provenance and child anchors separate", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(body([child, other])))
      .mockResolvedValueOnce(
        html(
          body([], "別のピックアップ召喚", "2025年4月9日 07:00～4月23日 12:59"),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], followLinks: 1, projectNa: true },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report.linkedTraversal).toMatchObject({
      requestedInspections: 1,
      attemptedInspections: 1,
      discoveredArticles: 2,
      inspectionLimited: true,
      stopReason: "ARTICLE_LIMIT",
    });
    expect(report.articles.find((a) => a.url === child)).toMatchObject({
      discovery: "LINKED_NOTICE",
      linkedFrom: [parent],
      indexUrls: [],
      listedDay: null,
    });
    expect(
      report.articles.find((a) => a.url === child)!.inspection!.naProjection!
        .jpAnchorDay,
    ).toBe("2025-04-09");
    expect(report.articles.find((a) => a.url === other)!.inspectionStatus).toBe(
      "NOT_INSPECTED",
    );
    expect(JSON.stringify(report)).not.toContain("familyId");
  });
  it("does not refetch cycles or duplicates and records additional parents", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(body([child, `${child}#schedule`])))
      .mockResolvedValueOnce(html(body([parent])));
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], followLinks: 5 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report.articles).toHaveLength(2);
    expect(report.articles.find((a) => a.url === parent)!.linkedFrom).toEqual([
      child,
    ]);
    expect(report.linkedTraversal.stopReason).toBe("ELIGIBLE_LINKS_ATTEMPTED");
  });
  it("reuses an already selected archive article rather than reading it twice", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(body([child])))
      .mockResolvedValueOnce(html(body()));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 2, followLinks: 1 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(report.articles.find((a) => a.url === child)).toMatchObject({
      discovery: "ARCHIVE_INDEX",
      linkedFrom: [parent],
      listedDay: "2025-04-02",
    });
    expect(report.linkedTraversal.attemptedInspections).toBe(0);
  });
  it("can inspect an indexed but unselected child using the linked budget", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(body([child])))
      .mockResolvedValueOnce(html(body()));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, followLinks: 1 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(report.linkedTraversal.attemptedInspections).toBe(1);
    expect(report.counts.inspectedArticles).toBe(2);
  });
  it("keeps overall coverage limited when archive pages end but linked articles remain unread", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index))
      .mockResolvedValueOnce(html(body([child, other])))
      .mockResolvedValueOnce(html(body()));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1, inspect: 1, followLinks: 1 },
      { fetchFn },
    );
    expect(report.nextIndexUrl).toBeNull();
    expect(report.coverageLimited).toBe(true);
    expect(report.linkedTraversal.inspectionLimited).toBe(true);
    expect(
      report.articles.find((article) => article.url === other)!
        .inspectionStatus,
    ).toBe("NOT_INSPECTED");
  });
  it("preserves the parent and sanitized child failure diagnostics", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(body([child])))
      .mockRejectedValueOnce(new Error("secret-token"));
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], followLinks: 1 },
      { fetchFn },
    );
    expect(report.status).toBe("partial_failure");
    expect(
      report.articles.find((a) => a.url === parent)!.inspectionStatus,
    ).toBe("INSPECTED");
    expect(report.articles.find((a) => a.url === child)!.inspectionStatus).toBe(
      "FETCH_FAILED",
    );
    expect(JSON.stringify(report)).not.toContain("secret-token");
  });
  it("does not follow unsafe outbound links or fetch image URLs", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        html(
          body([
            "http://127.0.0.1/secret",
            "https://evil.test/a",
            "https://news.fate-go.jp/wp-content/uploads/calendar.png",
          ]),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], followLinks: 5 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(report.linkedTraversal.attemptedInspections).toBe(0);
  });
  it("bounds discovered linked records as well as fetched articles", async () => {
    const links = (prefix: string) =>
      Array.from(
        { length: 100 },
        (_, i) => `https://news.fate-go.jp/2025/${prefix}_${i}/`,
      );
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(body(links("root"))))
      .mockResolvedValueOnce(html(body(links("nested"))))
      .mockResolvedValueOnce(html(body(links("overflow"))));
    const report = await inventoryJpBannerAnnouncements(
      { articleUrls: [parent], followLinks: 2 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(report.articles).toHaveLength(201);
    expect(report.linkedTraversal).toMatchObject({
      discoveredArticles: 200,
      discoveryLimited: true,
      inspectionLimited: true,
      stopReason: "DISCOVERY_LIMIT",
    });
  });
});
