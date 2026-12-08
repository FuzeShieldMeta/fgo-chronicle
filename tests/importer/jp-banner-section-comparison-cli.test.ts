import { afterAll, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { compareJpBannerEvidence } from "~/server/services/jp-banner-comparison";

const directory = await mkdtemp(join(tmpdir(), "fgo-section-comparison-cli-"));
afterAll(() => rm(directory, { recursive: true, force: true }));
it("runs actual CLI extraction, catalogue resolution, projection and comparison with saved responses only", async () => {
  const url = "https://news.fate-go.jp/2025/section_comparison_pu/";
  const html =
    '<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2025年2月12日 18:00～3月5日 12:59</p><div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2025年2月14日 18:00～3月5日 12:59</p><p><span class="tips">恒常サーヴァント</span></p><div class="heading_ttl"><span class="hd_text">刑部姫</span></div><p><span class="tips">期間限定概念礼装</span></p></div></div>';
  await writeFile(join(directory, "article.html"), html);
  await writeFile(
    join(directory, "catalogue.json"),
    JSON.stringify([
      {
        collectionNo: 990001,
        name: "刑部姫",
        originalName: "刑部姫",
        rarity: 5,
        className: "assassin",
      },
    ]),
  );
  const baseline = join(directory, "baseline.json");
  await writeFile(
    baseline,
    JSON.stringify({
      banners: [
        {
          name: "Synthetic",
          startDate: "2027-02-14",
          endDate: "2027-03-05",
          status: "PROJECTED",
          sourceSchedule: "JP",
          servants: [
            {
              id: 990001,
              name: "Synthetic",
              class: "Assassin",
              soloRateUp: false,
            },
          ],
        },
      ],
    }),
  );
  const calls: string[] = [];
  const fetchFn = vi.fn<typeof fetch>(async (input) => {
    const address = input instanceof Request ? input.url : input.toString();
    calls.push(address);
    if (address === url)
      return new Response(
        await readFile(join(directory, "article.html"), "utf8"),
        { headers: { "content-type": "text/html" } },
      );
    if (address === "https://api.atlasacademy.io/export/JP/basic_servant.json")
      return new Response(
        await readFile(join(directory, "catalogue.json"), "utf8"),
        { headers: { "content-type": "application/json" } },
      );
    throw new Error("Uncached request forbidden");
  });
  const argv = process.argv,
    code = process.exitCode;
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", fetchFn);
  let output: { comparison: ReturnType<typeof compareJpBannerEvidence> };
  try {
    process.argv = [
      "node",
      "review-jp-banner-announcements.ts",
      `--article=${url}`,
      "--resolve-servants",
      "--project-na",
      `--compare=${baseline}`,
    ];
    process.exitCode = undefined;
    vi.resetModules();
    await import("../../scripts/review-jp-banner-announcements");
    expect(process.exitCode).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
    output = JSON.parse(log.mock.calls.flat().join("\n")) as typeof output;
  } finally {
    process.argv = argv;
    process.exitCode = code;
    log.mockRestore();
    error.mockRestore();
    vi.unstubAllGlobals();
  }
  expect(output.comparison).toMatchObject({
    examinedWindows: 2,
    retainedMatches: 1,
    publicationAllowed: false,
    identityConfirmed: false,
  });
  expect(
    output.comparison.windows.find(
      (window: { evidenceKind: string }) =>
        window.evidenceKind === "HTML_PICKUP_SECTION",
    ),
  ).toMatchObject({
    knownServantIds: [990001],
    projectedStartsAt: "2027-02-14T04:00:00.000Z",
    status: "POSSIBLE_MATCHES",
    matches: [
      {
        basis: "CATALOGUE_NAME_OVERLAP_ONLY",
        sharedServantIds: [990001],
        identityConfirmed: false,
      },
    ],
  });
  expect(calls).toEqual([
    url,
    "https://api.atlasacademy.io/export/JP/basic_servant.json",
  ]);
});
