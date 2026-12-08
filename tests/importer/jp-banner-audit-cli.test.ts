import { readFile } from "node:fs/promises";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { auditJpBannerEvidence } from "~/server/services/jp-banner-audit";
const directory = await mkdtemp(join(tmpdir(), "fgo-audit-command-"));
afterAll(() => rm(directory, { recursive: true, force: true }));
const url = "https://news.fate-go.jp/2026/03/qa_audit_pu/";
const html =
  '<div class="article"><h2 class="title">架空ピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2026年3月1日 18:00～3月10日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>';
async function fixtures(name: string) {
  const root = join(directory, name);
  await mkdir(root);
  const file = join(root, "article.html"),
    manifest = join(root, "manifest.json"),
    catalogue = join(root, "catalogue.json"),
    baseline = join(root, "baseline.json");
  const source = {
    url,
    file: "article.html",
    bytes: Buffer.byteLength(html),
    sha256: createHash("sha256").update(html).digest("hex"),
  };
  const cache = {
    version: 1,
    listedFrom: "2024-10-29",
    listedThrough: "2026-10-29",
    articles: [source],
  };
  await Promise.all([
    writeFile(file, html),
    writeFile(manifest, JSON.stringify(cache)),
    writeFile(
      catalogue,
      JSON.stringify([
        {
          collectionNo: 990001,
          name: "架空",
          originalName: "架空",
          className: "saber",
          rarity: 5,
        },
      ]),
    ),
    writeFile(
      baseline,
      JSON.stringify({
        banners: [
          {
            name: "Synthetic",
            startDate: "2028-03-01",
            endDate: "2028-03-10",
            sourceSchedule: "JP",
            status: "PROJECTED",
            servants: [
              {
                id: 990001,
                name: "Synthetic",
                class: "Saber",
                soloRateUp: false,
              },
            ],
          },
        ],
      }),
    ),
  ]);
  return {
    root,
    file,
    manifest,
    catalogue,
    baseline,
    cache,
    source,
    args: [
      `--cache=${root}`,
      `--catalogue=${catalogue}`,
      `--compare=${baseline}`,
      "--from=2026-10-29",
      "--through=2028-10-29",
    ],
  };
}
async function run(args: string[]) {
  const argv = process.argv,
    exit = process.exitCode;
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined),
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const network = vi.fn(() => {
    throw new Error("Live network forbidden");
  });
  vi.stubGlobal("fetch", network);
  try {
    process.argv = ["node", "audit-jp-banner-announcements.ts", ...args];
    process.exitCode = undefined;
    vi.resetModules();
    await import("../../scripts/audit-jp-banner-announcements");
    expect(network).not.toHaveBeenCalled();
    return {
      code: process.exitCode,
      stdout: log.mock.calls.flat().join("\n"),
      stderr: error.mock.calls.flat().join("\n"),
    };
  } finally {
    process.argv = argv;
    process.exitCode = exit;
    log.mockRestore();
    error.mockRestore();
    vi.unstubAllGlobals();
  }
}
describe("offline whole-period audit command", () => {
  it("documents offline input, timezone assumptions and failing review/incomplete status", async () => {
    const result = await run(["--help"]);
    expect(result.code).toBeUndefined();
    expect(result.stdout).toContain("--sheet-time-zone");
    expect(result.stdout).toContain("no live fallback");
    expect(result.stdout).toContain("exit 1");
  });
  it("runs the actual cached extraction/resolution/audit flow and accounts for all inputs", async () => {
    const f = await fixtures("valid"),
      result = await run(f.args);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(1);
    const audit = JSON.parse(result.stdout) as ReturnType<
      typeof auditJpBannerEvidence
    > & { sourceCache: { liveRequests: number; htmlReads: number } };
    expect(audit).toMatchObject({
      status: "REVIEW_REQUIRED",
      processingComplete: true,
      summary: {
        sourceArticles: 1,
        sourceWindows: 1,
        jpSheetBanners: 1,
        candidatePairs: 1,
      },
      sourceCache: { liveRequests: 0, htmlReads: 1 },
    });
    expect(audit.candidatePairs[0]).toMatchObject({
      observedIdsAgree: true,
      startDayDelta: 0,
      endDayDelta: 0,
    });
  });
  it.each(["missing", "hash", "bytes"])(
    "reports %s cached HTML as incomplete instead of fetching live",
    async (mode) => {
      const f = await fixtures(mode);
      if (mode === "missing") await rm(f.file);
      if (mode === "hash") f.source.sha256 = "a".repeat(64);
      if (mode === "bytes") f.source.bytes++;
      await writeFile(f.manifest, JSON.stringify(f.cache));
      const result = await run(f.args);
      expect(result.code).toBe(1);
      expect(JSON.parse(result.stdout) as unknown).toMatchObject({
        status: "INCOMPLETE",
        processingComplete: false,
        summary: { sourceArticles: 1, candidatePairs: 0 },
      });
    },
  );
  it("reads explicit index.html canonical notices through the normal cached importer", async () => {
    const f = await fixtures("index-html");
    f.cache.articles[0]!.url =
      "https://news.fate-go.jp/2025/10th_anniversary_cp/index.html";
    await writeFile(f.manifest, JSON.stringify(f.cache));
    const result = await run(f.args);
    expect(JSON.parse(result.stdout) as unknown).toMatchObject({
      processingComplete: true,
      unavailableSources: [],
      summary: { sourceArticles: 1 },
      sourceCache: { htmlReads: 1, liveRequests: 0 },
    });
  });
  it("records unsupported static source URLs without aborting supported articles", async () => {
    const f = await fixtures("unsupported");
    f.cache.articles.push({
      ...f.source,
      url: "https://news.fate-go.jp/2025/10th_anniversary_cp/index.php",
    });
    await writeFile(f.manifest, JSON.stringify(f.cache));
    const result = await run(f.args);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout) as unknown).toMatchObject({
      status: "INCOMPLETE",
      summary: { sourceArticles: 1, candidatePairs: 1 },
      unavailableSources: [{ reason: "UNSUPPORTED_CACHED_NOTICE_URL" }],
    });
  });
  it("rejects path traversal in the cache without reading outside it", async () => {
    const f = await fixtures("traversal");
    await writeFile(join(directory, "private-marker"), html);
    f.source.file = "../private-marker";
    await writeFile(f.manifest, JSON.stringify(f.cache));
    const result = await run(f.args);
    expect(result.code).toBe(1);
    expect(result.stdout).not.toContain("private-marker");
    expect(JSON.parse(result.stdout) as unknown).toMatchObject({
      status: "INCOMPLETE",
      summary: { candidatePairs: 0 },
    });
  });
  it("rejects duplicate cache URLs and unsupported/duplicate CLI flags before extraction", async () => {
    const f = await fixtures("duplicate");
    f.cache.articles.push({ ...f.source });
    await writeFile(f.manifest, JSON.stringify(f.cache));
    const result = await run(f.args);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Duplicate cache source");
    for (const args of [
      [...f.args, "--from=2026-01-01"],
      [...f.args, "--publish-reviewed=private-marker"],
      [...f.args, "--sheet-time-zone=Invalid/Zone"],
    ]) {
      const bad = await run(args);
      expect(bad.code).toBe(1);
      expect(bad.stdout).toBe("");
      expect(bad.stderr).not.toContain("private-marker");
    }
  });
});

it("makes the original review CLI fail when its comparison output is truncated", async () => {
  const f = await fixtures("partial-review");
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : input.toString();
        if (address === url)
          return new Response(await readFile(f.file, "utf8"), {
            headers: { "content-type": "text/html" },
          });
        if (
          address === "https://api.atlasacademy.io/export/JP/basic_servant.json"
        )
          return new Response(await readFile(f.catalogue, "utf8"), {
            headers: { "content-type": "application/json" },
          });
        throw new Error("Unexpected request");
      },
    },
  );
  expect(report.status).toBe("succeeded");
  const window = report.articles[0]!.inspection!.pickupEvidence!.windows[0]!;
  report.articles[0]!.inspection!.pickupEvidence!.windows = Array.from(
    { length: 30 },
    () => ({ ...window }),
  );
  await writeFile(
    f.baseline,
    JSON.stringify({
      banners: Array.from({ length: 12 }, (_, i) => ({
        name: `Possible ${i}`,
        startDate: "2028-03-01",
        endDate: "2028-03-10",
        sourceSchedule: "JP",
        status: "PROJECTED",
        servants: [
          { id: 990001, name: "Synthetic", class: "Saber", soloRateUp: false },
        ],
      })),
    }),
  );
  vi.doMock("../../src/server/services/jp-banner-inventory", () => ({
    inventoryJpBannerAnnouncements: async () => report,
  }));
  const argv = process.argv,
    exit = process.exitCode;
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined),
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    vi.resetModules();
    process.exitCode = undefined;
    process.argv = [
      "node",
      "review-jp-banner-announcements.ts",
      `--article=${url}`,
      "--resolve-servants",
      "--project-na",
      `--compare=${f.baseline}`,
    ];
    await import("../../scripts/review-jp-banner-announcements");
    expect(process.exitCode).toBe(1);
    expect(error).not.toHaveBeenCalled();
    expect(
      JSON.parse(log.mock.calls.flat().join("\n")) as unknown,
    ).toMatchObject({
      status: "partial_failure",
      comparison: {
        comparisonLimited: true,
        retainedMatches: 200,
        matchingPairs: 360,
      },
    });
  } finally {
    process.argv = argv;
    process.exitCode = exit;
    log.mockRestore();
    error.mockRestore();
    vi.doUnmock("../../src/server/services/jp-banner-inventory");
    vi.resetModules();
  }
});
