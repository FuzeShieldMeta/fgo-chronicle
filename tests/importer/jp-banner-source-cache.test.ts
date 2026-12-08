import { mkdtemp, writeFile, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, describe, it, expect, vi } from "vitest";
import { collectCachedJpBannerSources } from "../../scripts/lib/jp-banner-source-cache.mjs";
import { JP_BANNER_SERVANT_SOURCE } from "~/server/services/jp-banner-servants";
const roots: string[] = [];
const hash = (body: string | Uint8Array) =>
  createHash("sha256").update(body).digest("hex");
const html =
  '<div class="article"><h2 class="title">架空ピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年1月1日 18:00～1月10日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>';
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "jp-source-cache-"));
  roots.push(root);
  const catalogue = JSON.stringify([
    {
      collectionNo: 990001,
      name: "架空",
      originalName: "架空",
      rarity: 5,
      className: "rider",
    },
  ]);
  const entry = {
    url: "https://news.fate-go.jp/2025/cache_qa_pu/index.html",
    file: "article.html",
    bytes: Buffer.byteLength(html),
    sha256: hash(html),
  };
  await writeFile(join(root, "article.html"), html);
  await writeFile(join(root, "catalogue.json"), catalogue);
  await writeFile(
    join(root, "catalogue.meta.json"),
    JSON.stringify({
      sourceUrl: JP_BANNER_SERVANT_SOURCE,
      contentHash: hash(catalogue),
    }),
  );
  await writeFile(
    join(root, "manifest.json"),
    JSON.stringify({ articles: [entry] }),
  );
  return { root, entry, catalogue: join(root, "catalogue.json") };
}
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
describe("saved responses for the normal JP importer", () => {
  it("uses the shared parser, catalogue resolver and projector without calling live fetch", async () => {
    const f = await fixture(),
      fetch = vi.fn(() => {
        throw new Error("Unexpected live request");
      });
    vi.stubGlobal("fetch", fetch);
    const reports = await collectCachedJpBannerSources(f.root, f.catalogue);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.status).toBe("succeeded");
    const article = reports[0]!.articles[0]!.inspection!;
    expect(article.contentHash).toBe(hash(html));
    expect(
      article.pickupEvidence!.windows[0]!.associations.map(
        (member) => member.servantId,
      ),
    ).toEqual([990001]);
    expect(article.naProjection!.windows[0]!.projectedStartsAt).toBe(
      "2027-01-01T04:00:00.000Z",
    );
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(["missing", "hash", "bytes", "outside", "symlink"])(
    "holds %s HTML and never falls back to network",
    async (mode) => {
      const f = await fixture(),
        fetch = vi.fn(() => {
          throw new Error("Unexpected live request");
        });
      vi.stubGlobal("fetch", fetch);
      if (mode === "missing") await rm(join(f.root, f.entry.file));
      if (mode === "hash")
        await writeFile(
          join(f.root, f.entry.file),
          html.replace("架空", "別名"),
        );
      if (mode === "bytes") f.entry.bytes++;
      if (mode === "outside") f.entry.file = "../outside.html";
      if (mode === "symlink") {
        const other = await fixture();
        await rm(join(f.root, f.entry.file));
        await symlink(
          join(other.root, "article.html"),
          join(f.root, f.entry.file),
        );
      }
      await writeFile(
        join(f.root, "manifest.json"),
        JSON.stringify({ articles: [f.entry] }),
      );
      const reports = await collectCachedJpBannerSources(f.root, f.catalogue);
      expect(reports[0]!.articleFailures).toHaveLength(1);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("rejects changed catalogue data before any source inspection", async () => {
    const f = await fixture();
    await writeFile(
      f.catalogue,
      (await readFile(f.catalogue, "utf8")).replace("990001", "990002"),
    );
    await expect(
      collectCachedJpBannerSources(f.root, f.catalogue),
    ).rejects.toThrow(/catalogue hash/);
  });
  it("refuses duplicate notice identities rather than double-processing them", async () => {
    const f = await fixture();
    await writeFile(
      join(f.root, "manifest.json"),
      JSON.stringify({ articles: [f.entry, f.entry] }),
    );
    await expect(
      collectCachedJpBannerSources(f.root, f.catalogue),
    ).rejects.toThrow(/scope/);
  });
});
