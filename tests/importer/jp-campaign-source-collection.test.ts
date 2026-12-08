import { afterEach, expect, it, vi } from "vitest";
import {
  collectJpBannerSources,
  planJpBannerInitialization,
} from "~/server/services/jp-banner-initialization";
const baseline = {
  banners: [
    {
      name: "Unrelated Preview Banner",
      startDate: "2026-11-15",
      endDate: "2026-11-25",
      status: "PROJECTED",
      sourceSchedule: "JP",
      servants: [
        { id: 1, name: "Target", class: "Saber", rarity: 5, soloRateUp: true },
      ],
    },
  ],
};
const origin = "https://news.fate-go.jp";
const child = `${origin}/2025/river_pickup/`;
const root = `${origin}/2025/river_festival/`;
const index = `<ul class="list_news"><li><p class="date">2025.04.02</p><p class="title">River ピックアップ召喚</p><a href="${child}"></a></li></ul><div class="pager"></div>`;
const page = (links: string[]) =>
  `<div class="article"><h2 class="title">River Festival</h2><p>Event information</p>${links.map((url) => `<a href="${url}">Event</a>`).join("")}</div>`;
afterEach(() => vi.unstubAllGlobals());
it("collects a missing reciprocal parent through the real HTTP/parser boundary without downloading a primary notice twice", async () => {
  const fetcher = vi.fn(async (request: RequestInfo | URL) => {
    const url = request instanceof Request ? request.url : request.toString();
    const body =
      url === `${origin}/`
        ? index
        : url === child
          ? page([root])
          : url === root
            ? page([child])
            : null;
    if (!body) throw Error(`Unexpected URL ${url}`);
    return new Response(body, { headers: { "content-type": "text/html" } });
  });
  vi.stubGlobal("fetch", fetcher);
  const reports = await collectJpBannerSources();
  expect(reports).toHaveLength(2);
  expect(
    reports.flatMap((report) =>
      report.articles
        .filter((article) => article.inspection)
        .map((article) => article.url),
    ),
  ).toEqual([child, root]);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
it("keeps primary evidence and reports incomplete coverage when a supporting notice fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: RequestInfo | URL) => {
      const url = request instanceof Request ? request.url : request.toString();
      if (url === root) return new Response("unavailable", { status: 503 });
      return new Response(url === `${origin}/` ? index : page([root]), {
        headers: { "content-type": "text/html" },
      });
    }),
  );
  const reports = await collectJpBannerSources();
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    status: "succeeded",
    coverageLimited: true,
  });
  expect(reports[0]!.articles[0]!.inspection!.url).toBe(child);
}, 20000);
it("bounds supporting requests and marks truncated coverage", async () => {
  const links = Array.from(
    { length: 25 },
    (_, i) => `${origin}/2025/support_${i}/`,
  );
  const fetcher = vi.fn(async (request: RequestInfo | URL) => {
    const url = request instanceof Request ? request.url : request.toString();
    return new Response(
      url === `${origin}/` ? index : page(url === child ? links : []),
      { headers: { "content-type": "text/html" } },
    );
  });
  vi.stubGlobal("fetch", fetcher);
  const reports = await collectJpBannerSources();
  expect(reports[0]!.coverageLimited).toBe(true);
  expect(reports[1]!.articles).toHaveLength(20);
  expect(fetcher).toHaveBeenCalledTimes(22);
});
it("rejects conflicting non-null catalogue snapshots before database access", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: RequestInfo | URL) => {
      const url = request instanceof Request ? request.url : request.toString();
      return new Response(
        url === `${origin}/` ? index : page(url === child ? [root] : [child]),
        { headers: { "content-type": "text/html" } },
      );
    }),
  );
  const reports = await collectJpBannerSources();
  reports.forEach((report, index) => {
    report.servantCatalogue = {
      ...report.servantCatalogue,
      status: "SUCCEEDED",
      contentHash: String(index).repeat(64),
    };
  });
  await expect(
    planJpBannerInitialization(
      {} as never,
      reports,
      baseline,
      new Date("2026-11-15"),
    ),
  ).rejects.toThrow("source collection is incomplete");
});

it("allows a supporting report without names to share the primary catalogue without claiming a second catalogue", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: RequestInfo | URL) => {
      const url = request instanceof Request ? request.url : request.toString();
      return new Response(
        url === `${origin}/` ? index : page(url === child ? [root] : [child]),
        { headers: { "content-type": "text/html" } },
      );
    }),
  );
  const reports = await collectJpBannerSources();
  reports[0]!.servantCatalogue = {
    ...reports[0]!.servantCatalogue,
    status: "SUCCEEDED",
    contentHash: "a".repeat(64),
  };
  expect(reports[1]!.servantCatalogue).toMatchObject({
    status: "NO_NAME_MENTIONS",
    contentHash: null,
  });
  const database = {
    banner: { findMany: vi.fn().mockResolvedValue([]) },
    bannerSourceIdentity: { findMany: vi.fn().mockResolvedValue([]) },
  };
  await expect(
    planJpBannerInitialization(
      database as never,
      reports,
      baseline,
      new Date("2026-11-15"),
    ),
  ).resolves.toMatchObject({ inspectedArticles: 2 });
});

it("downloads one parsed catalogue for both primary and supporting servant evidence", async () => {
  const catalogueUrl =
    "https://api.atlasacademy.io/export/JP/basic_servant.json";
  const catalogue = [
    {
      collectionNo: 1,
      name: "アルトリア",
      originalName: "アルトリア",
      rarity: 5,
      className: "saber",
    },
  ];
  const fetcher = vi.fn(async (request: RequestInfo | URL) => {
    const url = request instanceof Request ? request.url : request.toString();
    if (url === catalogueUrl) return Response.json(catalogue);
    const body =
      url === `${origin}/`
        ? index
        : page(url === child ? [root] : [child]).replace(
            "<p>Event information</p>",
            "<p>サーヴァント「★5(SSR)アルトリア」をピックアップ！</p>",
          );
    return new Response(body, { headers: { "content-type": "text/html" } });
  });
  vi.stubGlobal("fetch", fetcher);
  const reports = await collectJpBannerSources();
  expect(reports.map((report) => report.servantCatalogue.status)).toEqual([
    "SUCCEEDED",
    "SUCCEEDED",
  ]);
  expect(reports[0]!.servantCatalogue.contentHash).toBe(
    reports[1]!.servantCatalogue.contentHash,
  );
  expect(
    fetcher.mock.calls.filter(
      ([request]) =>
        (request instanceof Request ? request.url : request.toString()) ===
        catalogueUrl,
    ),
  ).toHaveLength(1);
});
