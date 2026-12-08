import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { isJpBannerPickupUrl } from "~/server/services/jp-banner-source-url";
const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable URL-policy database required.");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const bannerId = "qa-url-policy-fixes";
beforeAll(async () => {
  if (db)
    await db.banner.create({
      data: {
        id: bannerId,
        sourceKey: bannerId,
        name: "URL policy QA",
        startsAt: new Date("2028-01-01T00:00:00Z"),
        status: "PROJECTED",
        sourceRegion: "JP_PROJECTED",
      },
    });
});
afterAll(async () => {
  if (db) {
    await db.bannerSourceIdentity.deleteMany({ where: { bannerId } });
    await db.banner.deleteMany({ where: { id: bannerId } });
    await db.$disconnect();
  }
});
describe.skipIf(!db)("forward SQL URL constraint agrees with runtime", () => {
  const urls = [
    "https://news.fate-go.jp/2025/example/index.html",
    "https://news.fate-go.jp/2026/03/example/index.html",
    "https://news.fate-go.jp/2025/example/",
    "https://news.fate-go.jp/2026/03/cbc2026_boys_pu/",
    "https://news.fate-go.jp/2026/12/example/",
    `https://news.fate-go.jp/2026/${"a".repeat(233)}/`,
    "https://news.fate-go.jp/2026/example/index.html/",
    "https://news.fate-go.jp/2026/example/index.php",
    "https://news.fate-go.jp/2026/13/example/",
    "https://news.fate-go.jp/2026/00/example/",
    "https://news.fate-go.jp/info/example/",
    "https://evil.test/2026/03/example/",
    "https://news.fate-go.jp/2026/03/example/?",
    "https://news.fate-go.jp/2026/03/example/#",
    "https://news.fate-go.jp:443/2026/03/example/",
    `https://news.fate-go.jp/2026/${"a".repeat(234)}/`,
  ];
  it.each(urls.map((sourceUrl, index) => ({ sourceUrl, allowed: index < 6 })))(
    "validates $sourceUrl in PostgreSQL as well as the application",
    async ({ sourceUrl, allowed }) => {
      const key = `publisher:JP:pickup:qa-url-${urls.indexOf(sourceUrl)}`;
      const write = db!.bannerSourceIdentity.create({
        data: {
          sourceKey: key,
          bannerId,
          sourceUrl,
          articleContentHash: "a".repeat(64),
          periodEvidenceHash: "b".repeat(64),
        },
      });
      expect(isJpBannerPickupUrl(sourceUrl)).toBe(allowed);
      if (allowed) await expect(write).resolves.toMatchObject({ sourceUrl });
      else await expect(write).rejects.toThrow();
    },
  );
});
