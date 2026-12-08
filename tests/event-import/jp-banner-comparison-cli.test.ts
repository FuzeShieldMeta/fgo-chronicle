import { describe, it, expect, afterAll, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { inspect } = vi.hoisted(() => ({ inspect: vi.fn() }));
vi.mock("../../src/server/services/jp-banner-inventory", () => ({
  inventoryJpBannerAnnouncements: inspect,
}));
const directory = await mkdtemp(join(tmpdir(), "fgo-jp-comparison-"));
afterAll(async () => rm(directory, { recursive: true, force: true }));
async function cli(
  args: string[],
  expectInspection = false,
  expectedOptions?: Record<string, unknown>,
) {
  const argv = process.argv,
    exitCode = process.exitCode;
  const out = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
  inspect.mockReset();
  if (expectInspection)
    inspect.mockResolvedValue({
      status: "succeeded",
      articles: [],
      coverageLimited: true,
      inspectionLimited: false,
      counts: { unresolved: 0, articlesAwaitingScheduleEvidence: 0 },
    });
  try {
    process.argv = ["node", "review-jp-banner-announcements.ts", ...args];
    process.exitCode = undefined;
    vi.resetModules();
    await import("../../scripts/review-jp-banner-announcements");
    if (expectInspection)
      expect(inspect).toHaveBeenCalledWith(
        expectedOptions ?? {
          articleUrls: ["https://news.fate-go.jp/2025/example_pu/"],
          inspectImages: 2,
        },
      );
    else expect(inspect).not.toHaveBeenCalled();
    return {
      code: process.exitCode,
      stdout: out.mock.calls.flat().join("\n"),
      stderr: err.mock.calls.flat().join("\n"),
    };
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
    out.mockRestore();
    err.mockRestore();
  }
}
async function rejected(args: string[]) {
  const result = await cli(args);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Could not inspect JP announcements");
  expect(`${result.stdout}${result.stderr}`).not.toContain("private-marker");
}
describe("comparison CLI local baseline boundaries", () => {
  it("documents the comparison requirements", async () => {
    const result = await cli(["--help"]);
    expect(result.stdout).toContain("--compare=LOCAL_DATASET.json");
    expect(result.stdout).toContain("servant overlap");
    expect(result.stdout).toContain("--inspect-images=0..10");
    expect(result.stdout).toContain("--identity-map=LOCAL_MAP.json");
  });
  it("passes an explicit image budget without implicitly enabling other stages", async () => {
    const result = await cli(
      [
        "--article=https://news.fate-go.jp/2025/example_pu/",
        "--inspect-images=2",
      ],
      true,
    );
    expect(result.code).toBeUndefined();
  });
  it("documents and passes the inclusive archive listing interval", async () => {
    const help = await cli(["--help"]);
    expect(help.stdout).toContain("--listed-from=YYYY-MM-DD");
    expect(help.stdout).toContain("not banner dates");
    const result = await cli(
      ["--listed-from=2025-04-01", "--listed-through=2025-04-30", "--pages=4"],
      true,
      { listedFrom: "2025-04-01", listedThrough: "2025-04-30", pages: 4 },
    );
    expect(result.code).toBeUndefined();
  });
  it("rejects repeated or empty listing date flags before inspection", async () => {
    await rejected(["--listed-from=2025-04-01", "--listed-from=2025-04-02"]);
    await rejected([
      "--listed-through=2025-04-30",
      "--listed-through=2025-04-30",
    ]);
    await rejected(["--listed-from="]);
  });
  it("rejects missing flags and repeated comparison paths before fetching", async () => {
    await rejected(["--compare=private-marker"]);
    await rejected(["--compare=a", "--compare=b"]);
    await rejected(["--image-drafts=private-marker"]);
    await rejected(["--image-drafts=a", "--image-drafts=b"]);
    await rejected(["--identity-map=private-marker"]);
    await rejected(["--identity-map=a", "--identity-map=b"]);
    await rejected(["--identity-map="]);
  });
  it("validates the bounded strict identity map before source retrieval", async () => {
    const baseline = join(directory, "identity-baseline.json");
    await writeFile(
      baseline,
      JSON.stringify({
        banners: [
          {
            name: "Legacy",
            startDate: "2027-01-01",
            endDate: "2027-01-15",
            status: "PROJECTED",
            sourceSchedule: "JP",
            servants: [
              { id: 1, name: "Servant", class: "Rider", soloRateUp: false },
            ],
          },
        ],
      }),
    );
    const flags = [
      `--compare=${baseline}`,
      "--resolve-servants",
      "--project-na",
      "--article=https://news.fate-go.jp/2025/example_pu/",
    ];
    const invalid = join(directory, "identity-invalid.json");
    await writeFile(
      invalid,
      JSON.stringify({ version: 1, mappings: [], approved: true }),
    );
    await rejected([...flags, `--identity-map=${invalid}`]);
    const large = join(directory, "identity-large.json");
    await writeFile(large, Buffer.alloc(1024 * 1024 + 1));
    await rejected([...flags, `--identity-map=${large}`]);
    await rejected([...flags, `--identity-map=${directory}`]);
  });
  it("reports held identity proposals as a failing check rather than a generic fetch error", async () => {
    const url = "https://news.fate-go.jp/2025/example_pu/";
    const baseline = join(directory, "identity-held-baseline.json"),
      mapping = join(directory, "identity-held.json");
    await writeFile(
      baseline,
      JSON.stringify({
        banners: [
          {
            name: "Legacy",
            startDate: "2027-01-01",
            endDate: "2027-01-15",
            status: "PROJECTED",
            sourceSchedule: "JP",
            servants: [
              { id: 1, name: "Servant", class: "Rider", soloRateUp: false },
            ],
          },
        ],
      }),
    );
    await writeFile(
      mapping,
      JSON.stringify({
        version: 1,
        mappings: [
          {
            sourceKey: "publisher:JP:pickup:qa",
            sourceUrl: url,
            articleContentHash: "a".repeat(64),
            periodEvidenceHash: "b".repeat(64),
            targetSourceKey: "missing",
            targetContentHash: "c".repeat(64),
          },
        ],
      }),
    );
    const result = await cli(
      [
        `--article=${url}`,
        "--resolve-servants",
        "--project-na",
        `--compare=${baseline}`,
        `--identity-map=${mapping}`,
      ],
      true,
      { articleUrls: [url], resolveServants: true, projectNa: true },
    );
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({
      status: "partial_failure",
      identityMap: {
        status: "HELD",
        heldMappings: 1,
        publicationAllowed: false,
        databaseWrites: 0,
      },
    });
  });
  it("rejects invalid content without exposing it", async () => {
    const file = join(directory, "invalid.json");
    await writeFile(file, "private-marker");
    await rejected([
      `--compare=${file}`,
      "--resolve-servants",
      "--project-na",
      "--article=https://news.fate-go.jp/2025/example_pu/",
    ]);
  });
  it("rejects directories and oversized files before article requests", async () => {
    const file = join(directory, "oversized.json");
    await writeFile(file, Buffer.alloc(8 * 1024 * 1024 + 1));
    for (const target of [directory, file])
      await rejected([
        `--compare=${target}`,
        "--resolve-servants",
        "--project-na",
        "--article=https://news.fate-go.jp/2025/example_pu/",
      ]);
  });
  it("validates draft content and its smaller byte limit before source requests", async () => {
    const flags = [
      "--inspect-images=1",
      "--project-na",
      "--article=https://news.fate-go.jp/2025/example_pu/",
    ];
    const invalid = join(directory, "draft-invalid.json");
    await writeFile(
      invalid,
      JSON.stringify({
        version: 1,
        method: "MANUAL",
        images: [],
        approved: true,
      }),
    );
    await rejected([`--image-drafts=${invalid}`, ...flags]);
    const large = join(directory, "draft-large.json");
    await writeFile(large, Buffer.alloc(1024 * 1024 + 1));
    await rejected([`--image-drafts=${large}`, ...flags]);
  });
  it("returns a failing check status when draft evidence is unavailable without printing a generic fetch error", async () => {
    const url = "https://news.fate-go.jp/2025/example_pu/",
      file = join(directory, "held-draft.json");
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        method: "MANUAL",
        images: [
          {
            articleUrl: url,
            articleContentHash: "a".repeat(64),
            imageUrl: "https://news.fate-go.jp/wp-content/uploads/test.png",
            imageContentHash: "b".repeat(64),
            width: 10,
            height: 10,
            rows: [
              {
                rowId: "one",
                label: "Draft",
                startsAtJst: "2025-01-01T18:00",
                endsAtJst: "2025-01-02T12:59",
                startEvidence: {
                  text: "18:00開始",
                  x: 0,
                  y: 0,
                  width: 1,
                  height: 1,
                },
                endEvidence: {
                  text: "12:59終了",
                  x: 0,
                  y: 0,
                  width: 1,
                  height: 1,
                },
              },
            ],
          },
        ],
      }),
    );
    const result = await cli(
      [
        `--article=${url}`,
        "--inspect-images=1",
        "--project-na",
        `--image-drafts=${file}`,
      ],
      true,
      { articleUrls: [url], inspectImages: 1, projectNa: true },
    );
    expect(result.code).toBe(1);
    expect(result.stderr).toBe("");
    const output = JSON.parse(result.stdout) as {
      status: string;
      imageDrafts: { status: string };
    };
    expect(output).toMatchObject({
      status: "partial_failure",
      imageDrafts: { status: "HELD" },
    });
  });
});
