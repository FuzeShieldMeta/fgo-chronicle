import type { syncServantCatalogue as catalogueSync } from "~/server/services/servant-catalogue-sync";
vi.mock("~/server/services/banner-family-timing-sync", () => ({
  syncBannerFamilyTiming: vi.fn().mockResolvedValue({
    status: "success",
    examined: 0,
    changed: 0,
    unchanged: 0,
    held: [],
  }),
}));
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../generated/prisma";
import { runCompleteEventSchedule } from "~/server/services/complete-event-schedule";
import {
  cliSourceAuthority,
  cronSourceAuthority,
  type GlobalSourceAuthority,
} from "~/server/services/global-source-authority";
import { resolve } from "node:path";
vi.mock("~/server/services/maintenance-compensation", () => ({
  syncMaintenanceCompensation: vi.fn().mockResolvedValue({
    status: "success",
    examined: 0,
    matched: 0,
    changed: 0,
    confirmed: 0,
    unresolved: 0,
    coverageLimited: false,
  }),
}));
const syncServants = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ examined: 2, updated: 1 }),
);
vi.mock("~/server/services/servant-catalogue-sync", () => ({
  syncServantCatalogue: syncServants,
}));
const syncImages = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    status: "unavailable",
    examined: 0,
    pending: 0,
    uploaded: 0,
    reused: 0,
    updated: 0,
    failed: 0,
  }),
);
vi.mock("~/server/services/servant-image-sync", () => ({
  syncServantImages: syncImages,
}));
vi.mock("~/server/services/event-banner-sync", () => ({
  syncEventBannerImages: syncImages,
}));
const secret = "test-import-secret-value";
const authentication = {
  secret,
  request: new Request("https://example.test/import", {
    headers: { authorization: `Bearer ${secret}` },
  }),
};
const authority = cronSourceAuthority(authentication.request, secret);
const options = {
  dryRun: false,
  asOf: new Date("2026-10-06"),
  sourceFile: null,
  outputPath: null,
};
const collected = {
  atlas: { status: "success" as const, inserted: 1, examined: 2 },
  publisher: {
    status: "success" as const,
    inserted: 1,
    examined: 3,
    coverageLimited: false,
    publishedCount: 0,
    publicationFailures: 0,
  },
  publication: "official-dates" as const,
};
describe("shared complete event importer", () => {
  it("reports family-following failures as partial failure after source collection", async () => {
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const syncBannerFamilies = vi
      .fn()
      .mockRejectedValue(new Error("Family transaction failed"));
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources,
        syncBannerFamilies,
      },
    );
    expect(collectGlobalSources).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      importStatus: "partial_failure",
      bannerFamilyTiming: { status: "failed" },
    });
  });
  it("passes dry-run and the same authority to family reconciliation after collection", async () => {
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const syncBannerFamilies = vi.fn().mockResolvedValue({
      status: "success",
      examined: 2,
      changed: 2,
      unchanged: 0,
      held: [],
    });
    await runCompleteEventSchedule(
      {} as PrismaClient,
      { ...options, dryRun: true },
      authority,
      {
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources,
        syncBannerFamilies,
      },
    );
    expect(syncBannerFamilies).toHaveBeenCalledWith(
      expect.anything(),
      authority,
      true,
    );
    expect(collectGlobalSources.mock.invocationCallOrder[0]).toBeLessThan(
      syncBannerFamilies.mock.invocationCallOrder[0]!,
    );
  });

  it("reports thumbnail failures without preventing Global collection", async () => {
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources,
        syncImages: vi.fn().mockResolvedValue({
          status: "failed",
          examined: 1,
          pending: 1,
          uploaded: 0,
          reused: 0,
          updated: 0,
          failed: 1,
        }),
      },
    );
    expect(collectGlobalSources).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      importStatus: "partial_failure",
      servantImages: { status: "failed", failed: 1 },
    });
  });
  it("continues importing and reports a partial failure when the servant catalogue fails", async () => {
    const runSync = vi.fn().mockResolvedValue({});
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        runSync,
        collectGlobalSources,
        syncServants: vi
          .fn()
          .mockRejectedValue(new Error("Source unavailable")),
      },
    );
    expect(runSync).toHaveBeenCalledOnce();
    expect(collectGlobalSources).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      importStatus: "partial_failure",
      servants: { status: "failed", updated: 0 },
    });
  });
  it("passes explicit archive mode through to Global collection", async () => {
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    await runCompleteEventSchedule(
      {} as PrismaClient,
      { ...options, dryRun: true, announcementBackfillDays: 90 },
      authority,
      { runSync: vi.fn().mockResolvedValue({}), collectGlobalSources },
    );
    expect(collectGlobalSources.mock.calls[0]![4]).toMatchObject({
      dryRun: true,
      announcementBackfillDays: 90,
    });
  });
  it("rejects invalid archive mode before the JP importer can write", async () => {
    const runSync = vi.fn();
    await expect(
      runCompleteEventSchedule(
        {} as PrismaClient,
        { ...options, announcementBackfillDays: 91 },
        authority,
        { runSync },
      ),
    ).rejects.toThrow("backfill");
    expect(runSync).not.toHaveBeenCalled();
  });
  it("runs from the CLI entry without a cron secret", async () => {
    const argv = process.argv;
    const configuredSecret = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      process.argv = [argv[0]!, resolve("scripts/sync-event-schedule.mjs")];
      const cli = cliSourceAuthority();
      const runSync = vi.fn().mockResolvedValue({});
      const collectGlobalSources = vi.fn().mockResolvedValue(collected);
      await runCompleteEventSchedule({} as PrismaClient, options, cli, {
        runSync,
        collectGlobalSources,
      });
      expect(cli).toMatchObject({
        kind: "CLI",
        actorId: "system:event-schedule-cli",
      });
      expect(runSync).toHaveBeenCalledOnce();
      expect(collectGlobalSources.mock.calls[0]![1]).toBe(cli);
    } finally {
      process.argv = argv;
      if (configuredSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = configuredSecret;
    }
  });
  it("cannot issue CLI authority from the web server entry", () => {
    const argv = process.argv;
    try {
      process.argv = [argv[0]!, resolve("node_modules/next/dist/bin/next")];
      expect(() => cliSourceAuthority()).toThrow(
        "CLI authority requires the local import command.",
      );
    } finally {
      process.argv = argv;
    }
  });
  it("runs the JP pipeline before both Global collectors", async () => {
    const runSync = vi.fn().mockResolvedValue({ atlas: { inserted: 2 } });
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const database = {} as PrismaClient;
    const result = await runCompleteEventSchedule(
      database,
      options,
      authority,
      { runSync, collectGlobalSources },
    );
    expect(runSync.mock.calls[0]![0]).toBe(database);
    expect(runSync.mock.calls[0]![1]).toBe(options);
    expect(runSync.mock.calls[0]![2]).toHaveProperty("progress.runId");
    expect(collectGlobalSources).toHaveBeenCalledWith(
      database,
      authority,
      options.asOf,
      {},
      expect.objectContaining({ dryRun: false }),
    );
    expect(runSync.mock.invocationCallOrder[0]).toBeLessThan(
      collectGlobalSources.mock.invocationCallOrder[0]!,
    );
    expect(result).toMatchObject({
      atlas: { inserted: 2 },
      globalSources: collected,
      servants: { examined: 2, updated: 1 },
      importStatus: "succeeded",
    });
  });
  it("passes dry-run mode to every stage", async () => {
    const runSync = vi.fn().mockResolvedValue({});
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    await runCompleteEventSchedule(
      {} as PrismaClient,
      { ...options, dryRun: true },
      authority,
      { runSync, collectGlobalSources },
    );
    expect(runSync.mock.calls[0]![1]).toMatchObject({ dryRun: true });
    expect(syncServants.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      expect.anything(),
      true,
    ]);
    expect(collectGlobalSources.mock.calls[0]![4]).toMatchObject({
      dryRun: true,
    });
  });
  it("rejects missing authority before any importer runs", async () => {
    const runSync = vi.fn(),
      collectGlobalSources = vi.fn();
    await expect(
      runCompleteEventSchedule(
        {} as PrismaClient,
        options,
        {
          kind: "CLI",
          actorId: "system:event-schedule-cli",
        } as GlobalSourceAuthority,
        { runSync, collectGlobalSources },
      ),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(runSync).not.toHaveBeenCalled();
    expect(collectGlobalSources).not.toHaveBeenCalled();
  });
  it("continues Global collection and reports partial failure after a failed JP import", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const collectGlobalSources = vi.fn().mockResolvedValue(collected);
      const result = await runCompleteEventSchedule(
        {} as PrismaClient,
        options,
        authority,
        {
          runSync: vi.fn().mockRejectedValue(new Error("JP failed")),
          collectGlobalSources,
        },
      );
      expect(collectGlobalSources).toHaveBeenCalledOnce();
      expect(result.importStatus).toBe("partial_failure");
      expect(result.globalSources).toEqual(collected);
    } finally {
      log.mockRestore();
    }
  });
  it("retains an already completed import when Global collection fails", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const result = await runCompleteEventSchedule(
        {} as PrismaClient,
        options,
        authority,
        {
          runSync: vi.fn().mockResolvedValue({ atlas: {} }),
          collectGlobalSources: vi
            .fn()
            .mockRejectedValue(
              new Error("postgresql://user:private-password@db.test"),
            ),
        },
      );
      expect(result.globalSources.atlas.status).toBe("failed");
      expect(result.importStatus).toBe("partial_failure");
      expect(JSON.stringify(log.mock.calls)).not.toContain("private-password");
    } finally {
      log.mockRestore();
    }
  });
  it("reports a partial failure if a family publication failed", async () => {
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources: vi.fn().mockResolvedValue({
          ...collected,
          publisher: { ...collected.publisher, publicationFailures: 1 },
        }),
      },
    );
    expect(result.importStatus).toBe("partial_failure");
  });
  it("reuses the synchronized catalogue for Global collection without returning it in the report", async () => {
    const catalogue = new Map([
      [
        312,
        {
          name: "Tam Lin Lancelot",
          aliases: ["Mélusine"],
          className: "Lancer",
          rarity: 5,
          faceId: null,
          atlasNaAvailable: true,
        },
      ],
    ]);
    const downloadServants = vi.fn(async () => catalogue);
    const syncServants = vi.fn(
      async (
        _database: unknown,
        _dryRun: boolean,
        load?: Parameters<typeof catalogueSync>[2],
      ) => {
        const loaded = await load!();
        return { examined: loaded.size, updated: 1 };
      },
    );
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        downloadServants,
        syncServants,
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources,
      },
    );
    expect(downloadServants).toHaveBeenCalledTimes(1);
    expect(collectGlobalSources.mock.calls[0]![4]).toHaveProperty(
      "servantCatalogue",
      catalogue,
    );
    expect(result.servants).toEqual({
      examined: 1,
      updated: 1,
      status: "success",
    });
    expect(JSON.stringify(result)).not.toContain("Mélusine");
  });
  it("does not forward aliases when catalogue persistence fails after the download", async () => {
    const catalogue = new Map([
      [
        312,
        {
          name: "Tam Lin Lancelot",
          aliases: ["Mélusine"],
          className: "Lancer",
          rarity: 5,
          faceId: null,
          atlasNaAvailable: true,
        },
      ],
    ]);
    const collectGlobalSources = vi.fn().mockResolvedValue(collected);
    const syncServants = vi.fn(
      async (
        _database: unknown,
        _dryRun: boolean,
        load?: Parameters<typeof catalogueSync>[2],
      ) => {
        await load!();
        throw Error("Write failed");
      },
    );
    const result = await runCompleteEventSchedule(
      {} as PrismaClient,
      options,
      authority,
      {
        downloadServants: async () => catalogue,
        syncServants,
        runSync: vi.fn().mockResolvedValue({}),
        collectGlobalSources,
      },
    );
    expect(collectGlobalSources.mock.calls[0]![4]).not.toHaveProperty(
      "servantCatalogue",
    );
    expect(result.servants.status).toBe("failed");
    expect(result.importStatus).toBe("partial_failure");
  });
});
