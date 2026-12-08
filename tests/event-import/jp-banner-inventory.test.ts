import { describe, expect, it, vi } from "vitest";
import {
  fetchJpBannerIndex,
  inventoryJpBannerAnnouncements,
  jpBannerIndexUrl,
  JP_BANNER_INVENTORY_LIMITS as LIMITS,
  parseJpBannerIndex,
} from "~/server/services/jp-banner-inventory";

const card = (
  path = "/2025/04/example_pu/",
  title = "架空イベントピックアップ召喚",
  date = "2025.04.02",
) =>
  `<li><p class="date">${date}</p><p class="title">${title}</p><a href="${path}"></a></li>`;
const index = (cards = card(), next = "") =>
  `<ul class="list_news">${cards}</ul><div class="pager">${next ? `<a href="${next}">次へ »</a>` : ""}</div>`;
const html = (body: string) =>
  new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

describe("read-only JP banner inventory", () => {
  it("keeps uninspected news separate from genuinely unresolved index conflicts", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        html(index(card() + card("/info/tips/", "お助けTIPS集"))),
      );
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1 },
      { fetchFn },
    );
    expect(report.articles.map((entry) => entry.inspectionStatus)).toEqual([
      "NOT_INSPECTED",
      "NOT_INSPECTED",
    ]);
    expect(report.articles[1]).toMatchObject({
      classification: "UNCLASSIFIED",
      issues: [],
    });
    expect(report.counts).toMatchObject({
      awaitingArticleInspection: 2,
      unresolved: 0,
      unclassified: 1,
    });
    expect(report.counts).not.toHaveProperty("reviewRequired");
  });
  it("does not claim missing index metadata needs human review before inspecting the article", () => {
    const report = parseJpBannerIndex(
      index(card(undefined, "", "")),
      jpBannerIndexUrl(1),
    );
    expect(report.entries[0]).toMatchObject({
      classification: "UNCLASSIFIED",
      inspectionStatus: "NOT_INSPECTED",
      issues: ["TITLE_UNAVAILABLE", "DATE_UNAVAILABLE"],
    });
  });
  it("retains a summon title hint when an index date is missing, without claiming inspection", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(index(card(undefined, undefined, ""))));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1 },
      { fetchFn },
    );
    expect(report.articles[0]).toMatchObject({
      classification: "SUMMON_CANDIDATE",
      inspectionStatus: "NOT_INSPECTED",
      issues: ["DATE_UNAVAILABLE"],
    });
    expect(report.counts).toMatchObject({
      summonCandidates: 1,
      awaitingArticleInspection: 1,
      unresolved: 0,
      indexMetadataIssues: 1,
      parsedBanners: 0,
    });
  });
  it("keeps candidate hints and inspection-state counts internally consistent", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        html(
          index(
            card() +
              card("/2025/paid/", "有償召喚") +
              card("/2025/news/", "アップデート情報"),
          ),
        ),
      );
    const { counts } = await inventoryJpBannerAnnouncements(
      { pages: 1 },
      { fetchFn },
    );
    expect(
      counts.summonCandidates +
        counts.restrictedSummonCandidates +
        counts.unclassified,
    ).toBe(counts.discoveredArticles);
    expect(counts.awaitingArticleInspection + counts.unresolved).toBe(
      counts.discoveredArticles,
    );
  });
  it("reads overlay-anchor titles, canonical identity and source date", () => {
    const report = parseJpBannerIndex(index(), jpBannerIndexUrl(1));
    expect(report.entries[0]).toMatchObject({
      url: "https://news.fate-go.jp/2025/04/example_pu/",
      title: "架空イベントピックアップ召喚",
      listedDay: "2025-04-02",
      classification: "SUMMON_CANDIDATE",
    });
    expect(report.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(
      parseJpBannerIndex(
        index(card(undefined, "別の名前", "2025.04.03")),
        jpBannerIndexUrl(1),
      ).entries[0]!.sourceRecordId,
    ).toBe(report.entries[0]!.sourceRecordId);
  });
  it("retains non-summon and restricted candidates rather than claiming extracted banners", () => {
    const report = parseJpBannerIndex(
      index(
        card("/2025/gift/", "プレゼントのお知らせ") +
          card("/2025/paid/", "有償福袋召喚") +
          card("/2025/fp/", "フレンドポイント召喚"),
      ),
      jpBannerIndexUrl(1),
    );
    expect(report.entries.map((entry) => entry.classification)).toEqual([
      "UNCLASSIFIED",
      "RESTRICTED_SUMMON_CANDIDATE",
      "RESTRICTED_SUMMON_CANDIDATE",
    ]);
  });
  it("retains observed undated info notices without aborting the page or guessing a year", () => {
    const report = parseJpBannerIndex(
      index(card() + card("/info/tips/", "お助けTIPS集")),
      jpBannerIndexUrl(1),
    );
    expect(report.entries).toHaveLength(2);
    expect(report.entries[1]).toMatchObject({
      url: "https://news.fate-go.jp/info/tips/",
      classification: "UNCLASSIFIED",
      inspectionStatus: "NOT_INSPECTED",
      issues: [],
    });
  });
  it("keeps missing/invalid title/date metadata unresolved", () => {
    const entry = parseJpBannerIndex(
      index(card(undefined, "", "2025.02.30")),
      jpBannerIndexUrl(1),
    ).entries[0]!;
    expect(entry).toMatchObject({
      listedDay: null,
      title: null,
      issues: ["TITLE_UNAVAILABLE", "DATE_UNAVAILABLE"],
    });
  });
  it.each([
    "https://evil.test/2025/example/",
    "https://news.fate-go.jp@evil.test/2025/example/",
    "/2025/example/?key=secret",
    "/2025/example/#fragment",
  ])("rejects unsupported card URL %s", (url) => {
    expect(() =>
      parseJpBannerIndex(index(card(url)), jpBannerIndexUrl(1)),
    ).toThrow();
  });
  it.each([
    "<html>Changed markup</html>",
    '<ul class="list_news"></ul><div class="pager"></div>',
    index().replace('class="pager"', 'class="unknown"'),
    index(undefined, "https://evil.test/page/2/"),
  ])(
    "does not interpret missing/unsafe markup as archive completion",
    (body) => {
      expect(() => parseJpBannerIndex(body, jpBannerIndexUrl(1))).toThrow();
    },
  );
  it("ignores footer links and script/template fake news", () => {
    const result = parseJpBannerIndex(
      index() +
        `<a href="https://evil.test/">External</a><template>${index(card("/2025/fake/"))}</template>`,
      jpBannerIndexUrl(1),
    );
    expect(result.entries).toHaveLength(1);
  });
  it("bounds pages and reports unseen archive coverage", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(index(undefined, "/page/2/")));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 1 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      publicationAllowed: false,
      coverageLimited: true,
      stopReason: "PAGE_LIMIT",
      nextIndexUrl: jpBannerIndexUrl(2),
      counts: { parsedBanners: 0, publishedBanners: 0 },
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("deduplicates articles across pages but keeps both observations", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index(undefined, "/page/2/")))
      .mockResolvedValueOnce(html(index()));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 2 },
      { fetchFn },
    );
    expect(report.articles).toHaveLength(1);
    expect(report.articles[0]!.indexUrls).toEqual([
      jpBannerIndexUrl(1),
      jpBannerIndexUrl(2),
    ]);
    expect(report).toMatchObject({
      coverageLimited: false,
      stopReason: "ARCHIVE_END",
    });
  });
  it("does not claim the entire archive when starting from a later page", async () => {
    expect(
      await inventoryJpBannerAnnouncements(
        { startPage: 20, pages: 1 },
        { fetchFn: vi.fn<typeof fetch>().mockResolvedValue(html(index())) },
      ),
    ).toMatchObject({ coverageLimited: true, stopReason: "ARCHIVE_END" });
  });
  it("retains prior pages and sanitizes an interrupted collection", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index(undefined, "/page/2/")))
      .mockRejectedValueOnce(new Error("secret credentials"));
    const report = await inventoryJpBannerAnnouncements(
      { pages: 2 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      coverageLimited: true,
      counts: { discoveredArticles: 1 },
      failure: {
        url: jpBannerIndexUrl(2),
        code: "INDEX_FETCH_OR_PARSE_FAILED",
      },
    });
    expect(JSON.stringify(report)).not.toContain("secret");
  });
  it("stops pagination loops", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(index(undefined, "/")));
    expect(
      await inventoryJpBannerAnnouncements({ pages: 3 }, { fetchFn }),
    ).toMatchObject({
      status: "partial_failure",
      stopReason: "PAGINATION_LOOP",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("does not misread an unfamiliar next-link label as the archive end", () => {
    expect(() =>
      parseJpBannerIndex(
        index(undefined, "/page/2/").replace("次へ", "Next"),
        jpBannerIndexUrl(1),
      ),
    ).toThrow("pagination");
  });
  it("flags conflicting duplicate metadata rather than choosing a confident category", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(index(undefined, "/page/2/")))
      .mockResolvedValueOnce(
        html(index(card(undefined, "改訂された召喚", "2025.04.03"))),
      );
    const report = await inventoryJpBannerAnnouncements(
      { pages: 2 },
      { fetchFn },
    );
    expect(report.articles[0]).toMatchObject({
      classification: "UNCLASSIFIED",
      inspectionStatus: "UNRESOLVED",
      issues: ["INDEX_METADATA_CONFLICT"],
    });
    expect(report.counts).toMatchObject({
      unresolved: 1,
      awaitingArticleInspection: 0,
      indexMetadataIssues: 1,
    });
  });
  it("validates options before retrieval", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const pages of [0, -1, 51, NaN, 1.1])
      await expect(
        inventoryJpBannerAnnouncements({ pages }, { fetchFn }),
      ).rejects.toThrow();
    for (const startPage of [0, 5001, NaN])
      await expect(
        inventoryJpBannerAnnouncements({ startPage }, { fetchFn }),
      ).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("does not fetch year paths masquerading as archives", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    await expect(
      fetchJpBannerIndex("https://news.fate-go.jp/2025/", fetchFn),
    ).rejects.toThrow();
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("sends no credentials and never follows redirects", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(html(index()));
    await fetchJpBannerIndex(jpBannerIndexUrl(1), fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(
      jpBannerIndexUrl(1),
      expect.objectContaining({
        credentials: "omit",
        redirect: "manual",
        cache: "no-store",
      }),
    );
  });
  it.each([
    () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://evil.test/" },
      }),
    () =>
      new Response("{}", { headers: { "content-type": "application/json" } }),
    () =>
      new Response("", {
        headers: { "content-type": "text/html", "content-length": "invalid" },
      }),
    () => html("x".repeat(LIMITS.maxBodyBytes + 1)),
  ])("rejects unsafe or oversized responses", async (response) => {
    await expect(
      fetchJpBannerIndex(
        jpBannerIndexUrl(1),
        vi.fn<typeof fetch>().mockResolvedValue(response()),
      ),
    ).rejects.toThrow();
  });
});
