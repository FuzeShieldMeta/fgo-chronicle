import { afterAll, afterEach, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { previewJpBannerDatabaseDiscovery } from "~/server/services/jp-banner-discovery";
import {
  rosterReport,
  rosterUrl,
  rosterBody,
  rosterCatalogue,
} from "./roster-publication-fixture";
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw Error("Disposable DB only");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const prefix = "discovery-qa:";
const data = (id: string) => ({
  id: prefix + id,
  sourceKey: prefix + id,
  name: "Existing protected duplicate",
  sourceUrl: rosterUrl,
  startsAt: new Date("2030-01-01"),
  endsAt: new Date("2030-02-01"),
  hidden: true,
  status: "OFFICIAL" as const,
  sourceRegion: "NA",
});
describe.skipIf(!db)("current database discovery snapshot", () => {
  afterEach(async () => {
    await db!.banner.deleteMany({ where: { id: { startsWith: prefix } } });
  });
  afterAll(async () => {
    await db?.$disconnect();
  });
  it("enumerates beyond the first page including hidden official rows and never changes them", async () => {
    await db!.banner.createMany({
      data: Array.from({ length: 205 }, (_, i) =>
        data(String(i).padStart(4, "0")),
      ),
    });
    const before = await db!.banner.findMany({
      where: { id: { startsWith: prefix } },
      orderBy: { id: "asc" },
    });
    const report = await rosterReport();
    const first = await previewJpBannerDatabaseDiscovery(db!, [report]);
    const repeat = await previewJpBannerDatabaseDiscovery(db!, [report]);
    expect(first.examinedBanners).toBeGreaterThanOrEqual(205);
    expect(
      first.decisions[0]?.candidates.filter((c) =>
        c.bannerId.startsWith(prefix),
      ),
    ).toHaveLength(205);
    expect(first.decisions[0]?.candidates.every((c) => c.protected)).toBe(true);
    expect(first).toEqual(repeat);
    expect(
      await db!.banner.findMany({
        where: { id: { startsWith: prefix } },
        orderBy: { id: "asc" },
      }),
    ).toEqual(before);
  });
  it("reports an empty database as unmatched rather than permitting creation", async () => {
    // Other suites clean their own rows; a fresh schema also verifies query relation compatibility.
    expect(await db!.banner.count()).toBe(0);
    const result = await previewJpBannerDatabaseDiscovery(db!, [
      await rosterReport(),
    ]);
    expect(result).toMatchObject({
      examinedBanners: 0,
      databaseWrites: 0,
      creationAllowed: false,
    });
    expect(result.decisions[0]?.status).toBe("UNMATCHED_REQUIRES_REVIEW");
  });
  it("runs the normal review CLI with saved HTTP responses and the local database", async () => {
    const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    const { pathToFileURL } = await import("node:url");
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const directory = await mkdtemp(path.join(tmpdir(), "fgo-discovery-cli-"));
    try {
      const guard = path.join(directory, "saved-http.mjs");
      await writeFile(
        guard,
        `const html = ${JSON.stringify(`<div class="article">${rosterBody}</div>`)};
        const catalogue = ${JSON.stringify(rosterCatalogue)};
        globalThis.fetch = async input => {
          const url = input instanceof Request ? input.url : String(input);
          if (url === ${JSON.stringify(rosterUrl)}) return new Response(html, { headers: {"content-type":"text/html"} });
          if (url === "https://api.atlasacademy.io/export/JP/basic_servant.json") return Response.json(catalogue);
          throw Error("Unexpected source request");
        };`,
      );
      await db!.banner.create({ data: data("cli-existing") });
      const result = await promisify(execFile)(
        process.execPath,
        [
          "--import",
          "tsx",
          "--import",
          pathToFileURL(guard).href,
          "scripts/review-jp-banner-announcements.ts",
          "--discover-database",
          "--resolve-servants",
          "--project-na",
          `--article=${rosterUrl}`,
        ],
        { env: { ...process.env, DATABASE_URL: url! }, timeout: 15_000 },
      );
      const output = JSON.parse(result.stdout) as {
        databaseDiscovery: {
          databaseWrites: number;
          decisions: { candidates: { bannerId: string }[] }[];
        };
      };
      expect(output.databaseDiscovery.databaseWrites).toBe(0);
      expect(output.databaseDiscovery.decisions[0]?.candidates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ bannerId: prefix + "cli-existing" }),
        ]),
      );
      expect(await db!.banner.count()).toBe(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
