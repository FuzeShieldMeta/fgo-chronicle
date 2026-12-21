import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma";
import { runGeneralSync } from "~/server/services/general-sync";
import type { FandomPublisherReference } from "~/server/services/jp-banner-source-import";
import {
  cronSourceAuthority,
  type GlobalSourceAuthority,
} from "~/server/services/global-source-authority";
const secret = "test-general-sync-secret";
const authority = cronSourceAuthority(
  new Request("https://example.test", {
    headers: { authorization: `Bearer ${secret}` },
  }),
  secret,
);
const options = {
  dryRun: false,
  asOf: new Date("2026-10-17"),
  sourceFile: null,
  outputPath: null,
};
function dependencies() {
  return {
    initializeJpBanners: vi.fn().mockResolvedValue({
      status: "success",
      examined: 0,
      eligible: 0,
      registered: 0,
      initialized: 0,
      unchanged: 0,
      inspectedArticles: 0,
      discoveryLimited: false,
      held: [],
    }),
    downloadBanners: vi.fn().mockResolvedValue({ banners: [] }),
    importBanners: vi.fn().mockResolvedValue({
      examined: 1,
      imported: 1,
      changedBanners: 1,
      servants: 1,
    }),
    syncBannerFamilies: vi.fn().mockResolvedValue({
      status: "success",
      examined: 0,
      changed: 0,
      unchanged: 0,
      held: [],
    }),
    syncServants: vi.fn().mockResolvedValue({ examined: 1, updated: 0 }),
    syncMaintenance: vi.fn().mockResolvedValue({
      status: "success",
      examined: 0,
      matched: 0,
      changed: 0,
      confirmed: 0,
      unresolved: 0,
      coverageLimited: false,
    }),
    runSync: vi.fn().mockResolvedValue({}),
    syncImages: vi.fn().mockResolvedValue({
      status: "unavailable",
      examined: 0,
      pending: 0,
      uploaded: 0,
      reused: 0,
      updated: 0,
      failed: 0,
    }),
    syncEventBanners: vi.fn().mockResolvedValue({
      status: "unavailable",
      examined: 0,
      pending: 0,
      uploaded: 0,
      reused: 0,
      updated: 0,
      failed: 0,
    }),
    collectGlobalSources: vi.fn().mockResolvedValue({
      atlas: { status: "success", inserted: 0, examined: 0 },
      publisher: { status: "success", publicationFailures: 0 },
    }),
  };
}
describe("general announcement and schedule sync", () => {
  it("runs schedule/family stages before source-first JP banners without downloading a spreadsheet", async () => {
    const deps = dependencies();
    const result = await runGeneralSync(
      {} as PrismaClient,
      options,
      authority,
      deps,
    );
    expect(deps.downloadBanners).not.toHaveBeenCalled();
    expect(deps.importBanners).not.toHaveBeenCalled();
    expect(deps.collectGlobalSources.mock.invocationCallOrder[0]).toBeLessThan(
      deps.syncBannerFamilies.mock.invocationCallOrder[0]!,
    );
    expect(deps.syncBannerFamilies.mock.invocationCallOrder[0]).toBeLessThan(
      deps.initializeJpBanners.mock.invocationCallOrder[0]!,
    );
    expect(result).toMatchObject({
      importStatus: "succeeded",
      banners: { status: "success", source: "announcements" },
    });
    expect(deps.initializeJpBanners).toHaveBeenCalledWith(
      expect.anything(),
      authority,
      options.asOf,
      expect.anything(),
    );
  });
  it("retains earlier banner results when JP initialization fails", async () => {
    const deps = dependencies();
    deps.initializeJpBanners.mockResolvedValue({
      status: "failed",
      examined: 1,
      eligible: 1,
      registered: 1,
      initialized: 0,
      unchanged: 0,
      inspectedArticles: 1,
      discoveryLimited: false,
      held: [],
    });
    expect(
      await runGeneralSync({} as PrismaClient, options, authority, deps),
    ).toMatchObject({
      importStatus: "partial_failure",
      banners: { source: "announcements" },
      jpBanners: { status: "failed", registered: 1 },
    });
  });
  it("passes event source references privately from the schedule run to JP banners", async () => {
    const deps = dependencies();
    const references = [
      {
        eventSourceKey: "fandom:JP:page:42:projection:NA",
        fandomUrl: "https://fategrandorder.fandom.com/wiki/Test",
        publisherUrl: "https://news.fate-go.jp/2025/test/",
        startsAt: "2025-01-01T09:00:00.000Z",
        endsAt: "2025-01-10T03:59:00.000Z",
      },
    ];
    deps.runSync.mockImplementation(
      async (
        _database,
        _options,
        {
          onFandomPublisherReferences,
        }: {
          onFandomPublisherReferences: (
            references: FandomPublisherReference[],
          ) => void;
        },
      ) => {
        onFandomPublisherReferences(references);
        return {};
      },
    );
    const result = await runGeneralSync(
      {} as PrismaClient,
      options,
      authority,
      deps,
    );
    expect(deps.initializeJpBanners).toHaveBeenCalledWith(
      expect.anything(),
      authority,
      options.asOf,
      expect.objectContaining({ fandomPublisherReferences: references }),
    );
    expect(result).not.toHaveProperty("fandomPublisherReferences");
  });
  it("does not depend on either spreadsheet operation", async () => {
    const deps = dependencies();
    deps.downloadBanners.mockRejectedValue(Error("Do not fetch"));
    deps.importBanners.mockRejectedValue(Error("Do not seed"));
    expect(
      await runGeneralSync({} as PrismaClient, options, authority, deps),
    ).toMatchObject({ importStatus: "succeeded" });
    expect(deps.downloadBanners).not.toHaveBeenCalled();
    expect(deps.importBanners).not.toHaveBeenCalled();
  });
  it("passes dry-run through the source-first workflow without using spreadsheet writes", async () => {
    const deps = dependencies();
    await runGeneralSync(
      {} as PrismaClient,
      { ...options, dryRun: true },
      authority,
      deps,
    );
    expect(deps.initializeJpBanners).toHaveBeenCalledWith(
      expect.anything(),
      authority,
      options.asOf,
      { collectSources: undefined, dryRun: true },
    );
    expect(deps.downloadBanners).not.toHaveBeenCalled();
    expect(deps.importBanners).not.toHaveBeenCalled();
  });
  it("checks authority and archive limits before downloading", async () => {
    for (const [auth, opts] of [
      [{} as GlobalSourceAuthority, options],
      [authority, { ...options, announcementBackfillDays: 91 }],
    ] as const) {
      const deps = dependencies();
      await expect(
        runGeneralSync({} as PrismaClient, opts, auth, deps),
      ).rejects.toThrow();
      expect(deps.downloadBanners).not.toHaveBeenCalled();
    }
  });
});
