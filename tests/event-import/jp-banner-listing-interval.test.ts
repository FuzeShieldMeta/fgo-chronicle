import { describe, expect, it, vi } from "vitest";
import {
  inventoryJpBannerAnnouncements,
  jpBannerIndexUrl,
} from "~/server/services/jp-banner-inventory";

const card = (name: string, day: string, title = "ピックアップ召喚") =>
  `<li><p class="date">${day}</p><p class="title">${title}</p><a href="/2025/${name}/"></a></li>`;
const page = (cards: string, next = "") =>
  `<ul class="list_news">${cards}</ul><div class="pager">${next ? `<a href="${next}">次へ</a>` : ""}</div>`;
const html = (body: string) =>
  new Response(body, { headers: { "content-type": "text/html" } });
const range = { listedFrom: "2025-04-01", listedThrough: "2025-04-30" };

describe("JP listing date selection", () => {
  it("reports observed page bounds and continuation without claiming interval or banner coverage", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        html(
          page(
            card("older", "2025.03.01") +
              card("inside", "2025.04.05") +
              card("newer", "2025.05.01") +
              card("undated", ""),
            "/page/2/",
          ),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 1 },
      { fetchFn },
    );
    expect(report.discoveryCoverage).toMatchObject({
      requestedListingInterval: {
        from: range.listedFrom,
        through: range.listedThrough,
      },
      observedListingDays: {
        oldest: "2025-03-01",
        newest: "2025-05-01",
        undatedObservations: 1,
      },
      archiveTraversal: "INCOMPLETE",
      traversalReasons: ["PAGE_BUDGET_REACHED"],
      pagesRead: 1,
      archiveContinuation: { startPage: 2, pages: 1, ...range },
      dateBoundsProveCoverage: false,
      completeBannerCoverage: false,
      snapshotConsistency: "NOT_VERIFIED",
      selectedArticles: {
        total: 2,
        unknownContent: 2,
        byInspectionStatus: { NOT_INSPECTED: 2 },
      },
    });
    expect(report.indices[0]).toMatchObject({
      url: jpBannerIndexUrl(1),
      entries: 4,
      oldest: "2025-03-01",
      newest: "2025-05-01",
    });
    expect(report.indices[0]!.contentHash).toMatch(/^[a-f0-9]{64}$/);
  });
  it("distinguishes complete observed archive traversal from complete extraction", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(page(card("inside", "2025.04.05"))));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 1 },
      { fetchFn },
    );
    expect(report.discoveryCoverage).toMatchObject({
      archiveTraversal: "OBSERVED_ARCHIVE_TRAVERSED",
      traversalReasons: [],
      archiveContinuation: null,
      completeBannerCoverage: false,
      selectedArticles: { total: 1, unknownContent: 1 },
    });
    expect(report.counts.parsedBanners).toBe(0);
  });
  it("does not call later-page chunks complete even if they reach the archive end", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(page(card("inside", "2025.04.05"))));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, startPage: 20, pages: 1 },
      { fetchFn },
    );
    expect(report.discoveryCoverage).toMatchObject({
      archiveTraversal: "INCOMPLETE",
      traversalReasons: ["EARLIER_PAGES_NOT_READ"],
      archiveContinuation: null,
    });
  });
  it("retains partial boundary evidence on a failed next page without a misleading resume hint", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(page(card("inside", "2025.04.05"), "/page/2/")),
      )
      .mockRejectedValueOnce(new Error("private-marker"));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 2 },
      { fetchFn },
    );
    expect(report.discoveryCoverage).toMatchObject({
      archiveTraversal: "INCOMPLETE",
      traversalReasons: ["INDEX_FETCH_OR_PARSE_FAILED"],
      pagesRead: 1,
      archiveContinuation: null,
    });
    expect(report.nextIndexUrl).toBe(jpBannerIndexUrl(2));
    expect(JSON.stringify(report)).not.toContain("private-marker");
  });
  it("does not offer discovery continuation for direct selections or a failed first page", async () => {
    const direct = await inventoryJpBannerAnnouncements(
      { articleUrls: ["https://news.fate-go.jp/2025/direct/"], inspect: 0 },
      { fetchFn: vi.fn<typeof fetch>() },
    );
    expect(direct.discoveryCoverage).toMatchObject({
      archiveTraversal: "NOT_REQUESTED",
      traversalReasons: ["DIRECT_SELECTION"],
      pagesRead: 0,
      observedListingDays: { oldest: null, newest: null },
      archiveContinuation: null,
    });
    const failed = await inventoryJpBannerAnnouncements(
      { ...range },
      {
        fetchFn: vi.fn<typeof fetch>().mockRejectedValue(new Error("offline")),
      },
    );
    expect(failed.discoveryCoverage).toMatchObject({
      archiveTraversal: "INCOMPLETE",
      pagesRead: 0,
      archiveContinuation: null,
    });
  });
  it("flags skipped archive pages instead of reporting a clean traversal", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(page(card("first", "2025.04.05"), "/page/3/")),
      )
      .mockResolvedValueOnce(html(page(card("third", "2025.04.03"))));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 2 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      coverageLimited: true,
      discoveryCoverage: {
        archiveTraversal: "INCOMPLETE",
        traversalReasons: ["NON_CONTIGUOUS_PAGINATION"],
        archiveContinuation: null,
      },
    });
  });
  it("does not throw while reporting a backward next link at the maximum page", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html(page(card("last", "2025.04.05"), "/page/4999/")));
    const report = await inventoryJpBannerAnnouncements(
      { startPage: 5000, pages: 1 },
      { fetchFn },
    );
    expect(report).toMatchObject({
      status: "partial_failure",
      discoveryCoverage: {
        traversalReasons: [
          "EARLIER_PAGES_NOT_READ",
          "NON_CONTIGUOUS_PAGINATION",
        ],
        archiveContinuation: null,
      },
    });
  });
  it("separates inspected content kinds from failed, uninspected and unresolved records", async () => {
    const article = (title: string, content: string) =>
      `<div class="article"><div class="title">${title}</div><div class="wrap">${content}</div></div>`;
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(
          page(
            card("paid", "2025.04.01", "有償召喚") +
              card("ordinary", "2025.04.01") +
              card("failed", "2025.04.01") +
              card("unknown", "2025.04.01") +
              card("unread", "2025.04.01"),
          ),
        ),
      )
      .mockResolvedValueOnce(html(article("有償福袋召喚", "<p>召喚期間</p>")))
      .mockResolvedValueOnce(
        html(
          article(
            "ピックアップ召喚",
            '<p>召喚期間</p><a href="/2025/child/">詳細</a>',
          ),
        ),
      )
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce(
        html(
          article("お知らせ", '<img src="/wp-content/uploads/schedule.png">'),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 1, inspect: 4 },
      { fetchFn },
    );
    expect(report.discoveryCoverage.selectedArticles).toMatchObject({
      total: 5,
      byInspectionStatus: {
        INSPECTED: 2,
        UNRESOLVED: 1,
        FETCH_FAILED: 1,
        NOT_INSPECTED: 1,
        NOT_RELEVANT: 0,
      },
      byInspectedContentKind: {
        SUMMON_CONTENT: 1,
        RESTRICTED_SUMMON_CONTENT: 1,
        UNRESOLVED: 1,
        NOT_RELEVANT: 0,
      },
      unknownContent: 2,
      sourcesWithUntraversedLinks: 1,
    });
    expect(
      Object.values(
        report.discoveryCoverage.selectedArticles.byInspectionStatus,
      ).reduce((sum, value) => sum + value, 0),
    ).toBe(5);
  });
  it("selects inclusive listing days and reports excluded observations", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        html(
          page(
            card("old", "2025.03.31") +
              card("first", "2025.04.01") +
              card("last", "2025.04.30") +
              card("new", "2025.05.01"),
          ),
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 1 },
      { fetchFn },
    );
    expect(report.articles.map((entry) => entry.url)).toEqual([
      "https://news.fate-go.jp/2025/first/",
      "https://news.fate-go.jp/2025/last/",
    ]);
    expect(report.listingSelection).toMatchObject({
      interval: { from: range.listedFrom, through: range.listedThrough },
      outsideInterval: 2,
      outsideIntervalLinkedExceptions: 0,
      basis: "JP_ARCHIVE_LISTING_DAY",
      inclusive: true,
      linkedNoticesDateFiltered: false,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("retains missing and conflicting dates rather than excluding uncertain sources", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(
          page(card("unknown", "") + card("changed", "2025.03.01"), "/page/2/"),
        ),
      )
      .mockResolvedValueOnce(html(page(card("changed", "2025.04.20"))));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 2 },
      { fetchFn },
    );
    expect(report.articles).toHaveLength(2);
    expect(report.listingSelection).toMatchObject({
      outsideInterval: 0,
      unknownOrConflictingDate: 2,
    });
    expect(report.articles[1]!.issues).toContain("INDEX_METADATA_CONFLICT");
  });
  it("does not stop at an older or pinned listing before later in-range pages", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(html(page(card("old", "2024.01.01"), "/page/2/")))
      .mockResolvedValueOnce(html(page(card("inside", "2025.04.20"))));
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 2 },
      { fetchFn },
    );
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(report.articles).toHaveLength(1);
    expect(report.articles[0]!.url).toContain("inside");
  });
  it("inspects selected articles rather than spending the budget on out-of-range notices", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(
          page(card("outside", "2025.05.01") + card("inside", "2025.04.02")),
        ),
      )
      .mockResolvedValueOnce(html("<html>Unknown article format</html>"));
    await inventoryJpBannerAnnouncements(
      { ...range, pages: 1, inspect: 1 },
      { fetchFn },
    );
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
      jpBannerIndexUrl(1),
      "https://news.fate-go.jp/2025/inside/",
    ]);
  });
  it("follows out-of-range source links while preserving their archive metadata", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        html(page(card("parent", "2025.04.02") + card("child", "2025.03.01"))),
      )
      .mockResolvedValueOnce(
        html(
          '<div class="article"><div class="title">ピックアップ召喚</div><div class="wrap"><p>詳細は<a href="/2025/child/">こちら</a></p></div></div>',
        ),
      )
      .mockResolvedValueOnce(
        html(
          '<div class="article"><div class="title">ピックアップ召喚</div><div class="wrap"><p>召喚期間</p></div></div>',
        ),
      );
    const report = await inventoryJpBannerAnnouncements(
      { ...range, pages: 1, inspect: 1, followLinks: 1 },
      { fetchFn },
    );
    expect(report.articles[1]).toMatchObject({
      url: "https://news.fate-go.jp/2025/child/",
      listedDay: "2025-03-01",
      discovery: "ARCHIVE_INDEX",
      indexUrls: [jpBannerIndexUrl(1)],
      linkedFrom: ["https://news.fate-go.jp/2025/parent/"],
      inspectionStatus: "INSPECTED",
    });
    expect(report.listingSelection).toMatchObject({
      outsideInterval: 1,
      outsideIntervalLinkedExceptions: 1,
    });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
  it.each([
    { listedFrom: "2025-04-01" },
    { listedThrough: "2025-04-30" },
    { listedFrom: "2025-02-30", listedThrough: "2025-04-30" },
    { listedFrom: "2025-05-01", listedThrough: "2025-04-30" },
    { listedFrom: "2025.04.01", listedThrough: "2025.04.30" },
    { listedFrom: "2025-4-1", listedThrough: "2025-04-30" },
    { listedFrom: "2025-04-01T00:00Z", listedThrough: "2025-04-30" },
    { ...range, articleUrls: ["https://news.fate-go.jp/2025/direct/"] },
  ])(
    "rejects malformed or incompatible intervals before retrieval: %j",
    async (options) => {
      const fetchFn = vi.fn<typeof fetch>();
      await expect(
        inventoryJpBannerAnnouncements(options, { fetchFn }),
      ).rejects.toThrow();
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );
  it("accepts a real leap day and preserves old unfiltered defaults", async () => {
    const fetchFn = () =>
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(html(page(card("leap", "2024.02.29"))));
    const report = await inventoryJpBannerAnnouncements(
      { listedFrom: "2024-02-29", listedThrough: "2024-02-29" },
      { fetchFn: fetchFn() },
    );
    expect(report.articles).toHaveLength(1);
    expect(
      (await inventoryJpBannerAnnouncements({}, { fetchFn: fetchFn() }))
        .listingSelection.interval,
    ).toBeNull();
  });
});
