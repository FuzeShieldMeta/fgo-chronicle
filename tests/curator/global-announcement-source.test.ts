import { describe, expect, it, vi } from "vitest";
import { discoverPublisherArticles } from "~/server/services/global-announcement-parser";
import {
  fetchPublisherHtml,
  loadPublisherAnnouncements,
  PUBLISHER_FEEDS,
} from "~/server/services/global-announcement-source";
import { GLOBAL_ANNOUNCEMENT_LIMITS as LIMITS } from "~/shared/global-reconciliation-config";

const articleUrl = "https://webview.fate-go.us/2026/1001_example/";
const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
const index = `<a href="/2023/tips/">Outside list</a><ul class="list">
<li><a href="/2026/1001_example/">News</a></li><li><a href="https://evil.example/2026/1001_other/">External</a></li>
<li><a href="/2026/1001_example/">Duplicate</a></li></ul><a class="next" href="/page/2/">Next</a>`;

describe("bounded publisher source retrieval", () => {
  it("backfills dated archive articles without stopping at an older pinned entry", async () => {
    const recent = "https://webview.fate-go.us/2026/0728_oc3_participation_cp/";
    const old = "https://webview.fate-go.us/2026/0101_old/";
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (url === PUBLISHER_FEEDS[0])
        return html(
          `<ul class="list"><a href="${old}">Old</a></ul><a class="next" href="/page/2/">Next</a>`,
        );
      if (url === `${PUBLISHER_FEEDS[0]}page/2/`)
        return html(`<ul class="list"><a href="${recent}">Support</a></ul>`);
      if (url === PUBLISHER_FEEDS[1]) return html('<ul class="list"></ul>');
      return html('<div class="article">No dates</div>');
    });
    const report = await loadPublisherAnnouncements(
      { fetchFn },
      { backfillDays: 90, asOf: new Date("2026-10-11") },
    );
    expect(report.articles.map((article) => article.sourceUrl)).toEqual([
      recent,
    ]);
    expect(report.coverageLimited).toBe(false);
    expect(fetchFn.mock.calls.map(([url]) => url)).not.toContain(old);
  });
  it("rejects invalid archive ranges before fetching", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const backfillDays of [0, -1, 91, 1.5, NaN, Infinity])
      await expect(
        loadPublisherAnnouncements({ fetchFn }, { backfillDays }),
      ).rejects.toThrow("backfill");
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("flags undated archive articles rather than silently excluding them", async () => {
    const undated = "https://webview.fate-go.us/2026/tips/";
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async (url) =>
        html(
          url === undated
            ? '<div class="article">No dates</div>'
            : `<ul class="list"><a href="${undated}">Tips</a></ul>`,
        ),
      );
    const report = await loadPublisherAnnouncements(
      { fetchFn },
      { backfillDays: 90 },
    );
    expect(report.articles).toHaveLength(1);
    expect(report.coverageLimited).toBe(true);
  });
  it("normalises slashless article links before retrieval without following redirects", async () => {
    const discovered = discoverPublisherArticles(
      '<ul class="list"><a href="/2026/1001_example">News</a></ul>',
      PUBLISHER_FEEDS[0],
    );
    expect(discovered.articleUrls).toEqual([articleUrl]);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html("<p>News</p>"));
    await fetchPublisherHtml(articleUrl.slice(0, -1), { fetchFn });
    expect(fetchFn).toHaveBeenCalledWith(
      articleUrl,
      expect.objectContaining({ redirect: "manual", credentials: "omit" }),
    );
  });
  it("discovers only publisher article links within the news list", () => {
    expect(discoverPublisherArticles(index, PUBLISHER_FEEDS[0])).toEqual({
      articleUrls: [articleUrl],
      nextUrl: `${PUBLISHER_FEEDS[0]}page/2/`,
    });
    expect(() =>
      discoverPublisherArticles(
        "<html>No article list</html>",
        PUBLISHER_FEEDS[0],
      ),
    ).toThrow("no supported");
    expect(
      discoverPublisherArticles(
        index.replace("/page/2/", "https://evil.example/page/2/"),
        PUBLISHER_FEEDS[0],
      ).nextUrl,
    ).toBeNull();
  });

  it("fetches without credentials or automatic redirect following", async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(html("<p>News</p>"));
    expect(await fetchPublisherHtml(articleUrl, { fetchFn })).toBe(
      "<p>News</p>",
    );
    expect(fetchFn).toHaveBeenCalledWith(
      articleUrl,
      expect.objectContaining({
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
      }),
    );
    expect(fetchFn.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    await expect(
      fetchPublisherHtml("http://127.0.0.1/private", { fetchFn }),
    ).rejects.toThrow();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each([
    new Response("redirect", {
      status: 302,
      headers: { location: "http://127.0.0.1/private" },
    }),
    new Response("json", { headers: { "content-type": "application/json" } }),
    html("short", { "content-length": String(LIMITS.maxBodyBytes + 1) }),
    html("short", { "content-length": "invalid" }),
  ])("rejects unsafe response metadata", async (response) => {
    await expect(
      fetchPublisherHtml(articleUrl, {
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(response),
      }),
    ).rejects.toThrow("unsupported response");
  });

  it("bounds actual streamed bytes even when the declared length is absent", async () => {
    const response = html("x".repeat(LIMITS.maxBodyBytes + 1));
    await expect(
      fetchPublisherHtml(articleUrl, {
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(response),
      }),
    ).rejects.toThrow("body limit");
  });

  it("retains separate publisher source revisions and never authorises publication", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (url === articleUrl)
        return html(
          '<div class="article"><p>Event Period: 2026-10-01 01:00 - 10-15 20:59 PDT</p></div>',
        );
      return html(
        index.replace('<a class="next" href="/page/2/">Next</a>', ""),
      );
    });
    const result = await loadPublisherAnnouncements({
      fetchFn,
      now: () => new Date("2026-10-04T12:00:00Z"),
    });
    expect(result.articles).toHaveLength(1);
    expect(result.coverageLimited).toBe(false);
    expect(result.publicationAllowed).toBe(false);
    expect(result.articles[0]!.periods[0]!.kind).toBe("EVENT");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("stops pagination loops and reports limited coverage", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (url === articleUrl)
        return html('<div class="article">No dates</div>');
      return html(index.replace("/page/2/", "/"));
    });
    const result = await loadPublisherAnnouncements({ fetchFn });
    expect(result.coverageLimited).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("reserves collection capacity for both news and maintenance", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      if (url === PUBLISHER_FEEDS[0] || url === PUBLISHER_FEEDS[1]) {
        const prefix = url === PUBLISHER_FEEDS[0] ? "news" : "maintenance";
        return html(
          `<ul class="list">${Array.from({ length: LIMITS.maxArticles }, (_, index) => `<li><a href="/2026/1004_${prefix}_${index}/">Article</a></li>`).join("")}</ul>`,
        );
      }
      return html('<div class="article">No supported dates</div>');
    });
    const report = await loadPublisherAnnouncements({ fetchFn });
    expect(report.articles).toHaveLength(LIMITS.maxArticles);
    expect(
      report.articles.filter((article) =>
        article.sourceUrl.includes("maintenance"),
      ).length,
    ).toBe(LIMITS.maxArticles / PUBLISHER_FEEDS.length);
    expect(report.coverageLimited).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(
      LIMITS.maxArticles + PUBLISHER_FEEDS.length,
    );
  });

  it("keeps embedded announcement content visible as unsupported coverage", async () => {
    const { parsePublisherAnnouncement } =
      await import("~/server/services/global-announcement-parser");
    const report = parsePublisherAnnouncement(
      '<div class="article"><iframe src="https://evil.example/"></iframe></div>',
      articleUrl,
      new Date(),
    );
    expect(report.issues).toContain("EMBEDDED_CONTENT_NOT_FETCHED");
    expect(report.issues).toContain("NO_SUPPORTED_DATE_RANGES");
  });
});

it.skipIf(process.env.GLOBAL_ANNOUNCEMENT_LIVE_CHECK !== "1")(
  "checks a live publisher article without database access",
  async () => {
    const { parsePublisherAnnouncement } =
      await import("~/server/services/global-announcement-parser");
    const url = "https://webview.fate-go.us/2026/0917_sugoroku/";
    const report = parsePublisherAnnouncement(
      await fetchPublisherHtml(url),
      url,
      new Date(),
    );
    expect(
      report.periods.some(
        (period) => period.kind === "EVENT" && !period.issues.length,
      ),
    ).toBe(true);
    expect(report.periods.some((period) => period.kind === "SHOP")).toBe(true);
    expect(report.publicationAllowed).toBe(false);
  },
  20_000,
);

it.skipIf(process.env.GLOBAL_ANNOUNCEMENT_LIVE_CHECK !== "1")(
  "discovers articles from both live publisher feeds",
  async () => {
    for (const feed of PUBLISHER_FEEDS) {
      const discovered = discoverPublisherArticles(
        await fetchPublisherHtml(feed),
        feed,
      );
      expect(discovered.articleUrls.length).toBeGreaterThan(0);
    }
  },
  35_000,
);
