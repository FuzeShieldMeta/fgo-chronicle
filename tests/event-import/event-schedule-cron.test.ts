vi.mock("~/server/services/jp-banner-initialization", () => ({
  syncJpAnnouncementBanners: vi.fn().mockResolvedValue({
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
}));
vi.mock("~/server/services/banner-family-timing-sync", () => ({
  syncBannerFamilyTiming: vi.fn().mockResolvedValue({
    status: "success",
    examined: 0,
    changed: 0,
    unchanged: 0,
    held: [],
  }),
}));
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const collectGlobalSources = vi.hoisted(() => vi.fn());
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
const defaultSyncImages = vi.hoisted(() => vi.fn());
const downloadBanners = vi.hoisted(() => vi.fn());
const importBanners = vi.hoisted(() => vi.fn());
vi.mock("~/server/services/banner-spreadsheet", () => ({
  downloadBannerSpreadsheet: downloadBanners,
}));
vi.mock("~/server/services/banner-import", () => ({
  importBannerDataset: importBanners,
}));
vi.mock("~/server/services/servant-image-sync", () => ({
  syncServantImages: defaultSyncImages,
}));
vi.mock("~/server/services/event-banner-sync", () => ({
  syncEventBannerImages: defaultSyncImages,
}));
vi.mock("~/server/services/servant-catalogue-sync", () => ({
  syncServantCatalogue: vi.fn().mockResolvedValue({ examined: 2, updated: 1 }),
}));
vi.mock("~/server/services/global-source-cron", () => ({
  collectGlobalSourcesWithAuthority: collectGlobalSources,
}));
const collected = {
  atlas: { status: "success", inserted: 2, examined: 4 },
  publisher: {
    status: "success",
    inserted: 1,
    examined: 3,
    coverageLimited: false,
  },
  publication: "disabled",
};

import { handleEventScheduleCron } from "~/server/services/event-schedule-cron";
import type { PrismaClient } from "../../generated/prisma";

const request = (secret = "test-cron-secret-value") =>
  new Request("https://example.test/api/cron/event-schedule", {
    headers: { authorization: `Bearer ${secret}` },
  });

function emptyReport() {
  return {
    atlas: {},
    masterMissions: {},
    fandom: {
      atlasFetched: 0,
      atlasSelected: 0,
      fandomListEntries: 0,
      matchedAtlas: 0,
      reviewCandidates: 0,
      heldMatchedRewardSources: [],
      explicitExclusions: [],
      unresolved: [],
      upcoming: [],
      publication: {},
    },
  };
}

const successfulImages = {
  status: "success" as const,
  examined: 384,
  pending: 0,
  uploaded: 0,
  reused: 0,
  updated: 0,
  failed: 0,
};

describe("event schedule cron", () => {
  it("returns family timing holds as a warning in the cron report", async () => {
    const held = {
      status: "success" as const,
      examined: 1,
      changed: 0,
      unchanged: 0,
      held: [
        { bannerId: "held-banner", reason: "REVIEWED_TIMING_BASIS_REQUIRED" },
      ],
    };
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncBannerFamilies: vi.fn().mockResolvedValue(held),
      invalidateCache: vi.fn(),
      warmCache: vi.fn(),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "warning",
      bannerFamilyTiming: held,
    });
  });

  it("retains catalogue-wide holds beyond one transaction in the public cron report", async () => {
    const timing = {
      status: "success" as const,
      examined: 1001,
      changed: 0,
      unchanged: 0,
      held: Array.from({ length: 1001 }, (_, i) => ({
        bannerId: `held-${i}`,
        reason: "REVIEWED_TIMING_REFERENCE_REQUIRED",
      })),
    };
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncBannerFamilies: vi.fn().mockResolvedValue(timing),
      invalidateCache: vi.fn(),
      warmCache: vi.fn(),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "warning",
      bannerFamilyTiming: { examined: 1001, held: timing.held },
    });
  });
  it("reports committed progress and the failed family batch when later reconciliation fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const timing = {
      status: "failed" as const,
      examined: 25,
      changed: 25,
      unchanged: 0,
      held: [],
      failedBatch: {
        familyIds: ["next-family"],
        afterFamilyId: "completed-family",
      },
    };
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncBannerFamilies: vi.fn().mockResolvedValue(timing),
      invalidateCache: vi.fn(),
      warmCache: vi.fn(),
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      importStatus: "partial_failure",
      bannerFamilyTiming: timing,
    });
  });

  it("returns JP initialization counts and held evidence through the shared cron path", async () => {
    const result = {
      status: "success" as const,
      examined: 2,
      eligible: 1,
      registered: 1,
      initialized: 1,
      unchanged: 0,
      inspectedArticles: 2,
      discoveryLimited: true,
      held: [{ sourceKey: "held", bannerId: "held", reasons: ["AMBIGUOUS"] }],
    };
    const initializeJpBanners = vi.fn().mockResolvedValue(result);
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      initializeJpBanners,
      invalidateCache: vi.fn(),
      warmCache: vi.fn(),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "warning",
      jpBanners: result,
    });
    expect(initializeJpBanners.mock.calls[0]?.[1]).toMatchObject({
      kind: "CRON",
    });
  });
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.clearAllMocks();
    collectGlobalSources.mockResolvedValue(collected);
    defaultSyncImages.mockResolvedValue(successfulImages);
    downloadBanners.mockResolvedValue({ banners: [] });
    importBanners.mockResolvedValue({
      examined: 162,
      imported: 162,
      changedBanners: 0,
      servants: 482,
    });
  });

  it.each([false, true])(
    "retains automatic NA creation counters and warns only when held=%s",
    async (held) => {
      const bannerCreation = {
        examined: 21,
        created: held ? 0 : 21,
        unchanged: 0,
        wouldCreate: 0,
        failures: 0,
        held: held
          ? [
              {
                sourceUrl: "https://webview.fate-go.us/2026/pickup/",
                sectionId: "pu01",
                issues: ["COMPLETE_PICKUP_COUNTS_REQUIRED"],
              },
            ]
          : [],
      };
      collectGlobalSources.mockResolvedValue({
        ...collected,
        publisher: { ...collected.publisher, bannerCreation },
      });
      const response = await handleEventScheduleCron(request(), {
        secret: "test-cron-secret-value",
        database: {} as PrismaClient,
        runSync: vi.fn().mockResolvedValue(emptyReport()),
        invalidateCache: vi.fn(),
        warmCache: vi.fn(),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        status: held ? "warning" : "success",
        globalSources: { publisher: { bannerCreation } },
      });
    },
  );
  it("rejects an invalid bearer token", async () => {
    const runSync = vi.fn();
    const response = await handleEventScheduleCron(request("wrong-secret"), {
      secret: "test-cron-secret-value",
      runSync,
    });

    expect(response.status).toBe(401);
    expect(runSync).not.toHaveBeenCalled();
    expect(collectGlobalSources).not.toHaveBeenCalled();
    expect(downloadBanners).not.toHaveBeenCalled();
    expect(importBanners).not.toHaveBeenCalled();
  });

  it("rejects a short configured secret before importing", async () => {
    const runSync = vi.fn();
    const response = await handleEventScheduleCron(request("short"), {
      secret: "short",
      runSync,
    });
    expect(response.status).toBe(503);
    expect(runSync).not.toHaveBeenCalled();
  });
  it("does not download or publish spreadsheet data in cron", async () => {
    downloadBanners.mockRejectedValue(Error("Do not fetch"));
    importBanners.mockRejectedValue(Error("Do not seed"));
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      invalidateCache: vi.fn(),
      warmCache: vi.fn(),
    });
    expect(response.status).toBe(200);
    expect(downloadBanners).not.toHaveBeenCalled();
    expect(importBanners).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      banners: { source: "announcements", created: 0 },
    });
  });

  it("refreshes the cache when Global collection unexpectedly fails", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const invalidateCache = vi.fn();
    const warmCache = vi.fn().mockResolvedValue(undefined);
    collectGlobalSources.mockRejectedValue(new Error("collector unavailable"));
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      runSync: vi.fn().mockResolvedValue({
        atlas: {},
        masterMissions: {},
        fandom: {
          atlasFetched: 0,
          atlasSelected: 0,
          fandomListEntries: 0,
          matchedAtlas: 0,
          reviewCandidates: 0,
          heldMatchedRewardSources: [],
          explicitExclusions: [],
          unresolved: [],
          upcoming: [],
          publication: {},
        },
      }),
      invalidateCache,
      warmCache,
    });
    expect(response.status).toBe(500);
    expect(invalidateCache).toHaveBeenCalledOnce();
    expect(warmCache).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      status: "failed",
      importStatus: "partial_failure",
      cacheWarmed: true,
      globalSources: { atlas: { status: "failed" } },
    });
    warning.mockRestore();
  });

  it.each(["catalogue", "images"])(
    "preserves a %s failure while refreshing successful public writes",
    async (failedStage) => {
      const error = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const invalidateCache = vi.fn();
      const warmCache = vi.fn().mockResolvedValue(undefined);
      const syncServants =
        failedStage === "catalogue"
          ? vi
              .fn()
              .mockRejectedValue(
                new Error("postgresql://user:secret@private.invalid"),
              )
          : vi.fn().mockResolvedValue({ examined: 482, updated: 0 });
      const syncImages = vi
        .fn()
        .mockResolvedValue(
          failedStage === "images"
            ? { ...successfulImages, status: "failed", pending: 1, failed: 1 }
            : successfulImages,
        );
      const response = await handleEventScheduleCron(request(), {
        secret: "test-cron-secret-value",
        database: {} as PrismaClient,
        runSync: vi.fn().mockResolvedValue(emptyReport()),
        syncServants,
        syncImages,
        invalidateCache,
        warmCache,
      });
      expect(response.status).toBe(500);
      const body = (await response.json()) as {
        runId: string;
        servants: { status: string };
        servantImages: { status: string };
      };
      expect(body).toMatchObject({
        ok: false,
        status: "failed",
        importStatus: "partial_failure",
        cacheWarmed: true,
      });
      expect(body.runId).toMatch(/^[0-9a-f-]{36}$/);
      expect(body.servants.status).toBe(
        failedStage === "catalogue" ? "failed" : "success",
      );
      expect(body.servantImages.status).toBe(
        failedStage === "images" ? "failed" : "success",
      );
      expect(invalidateCache).toHaveBeenCalledOnce();
      expect(warmCache).toHaveBeenCalledOnce();
      expect(collectGlobalSources).toHaveBeenCalledOnce();
      const summary: unknown = JSON.parse(String(error.mock.calls.at(-1)?.[0]));
      expect(summary).toMatchObject({
        event: "event_schedule_sync_failed",
        importStatus: "partial_failure",
        runId: body.runId,
      });
      expect(JSON.stringify(body)).not.toContain("private.invalid");
      expect(JSON.stringify(summary)).not.toContain("private.invalid");
    },
  );

  it("reports all successful stages and strips unexpected private stage fields", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncServants: vi.fn().mockResolvedValue({
        examined: 482,
        updated: 2,
        privateProof: "must-not-leak",
      }),
      syncImages: vi
        .fn()
        .mockResolvedValue({ ...successfulImages, secret: "must-not-leak" }),
      invalidateCache: vi.fn(),
      warmCache: vi.fn().mockResolvedValue(undefined),
    });
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toMatchObject({
      ok: true,
      status: "success",
      importStatus: "succeeded",
      servants: { status: "success", examined: 482, updated: 2 },
      servantImages: successfulImages,
    });
    expect(JSON.stringify(body)).not.toContain("must-not-leak");
    expect(JSON.stringify(info.mock.calls)).not.toContain("must-not-leak");
  });

  it("keeps a partial import failed even if cache warming also fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncImages: vi.fn().mockResolvedValue({
        ...successfulImages,
        status: "failed",
        failed: 1,
      }),
      invalidateCache: vi.fn(),
      warmCache: vi.fn().mockRejectedValue(new Error("cache unavailable")),
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      ok: false,
      status: "failed",
      importStatus: "partial_failure",
      cacheWarmed: false,
    });
  });

  it("reports an optional unavailable image store as a warning, not a failed import", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncImages: vi.fn().mockResolvedValue({
        ...successfulImages,
        status: "unavailable",
        examined: 0,
      }),
      invalidateCache: vi.fn(),
      warmCache: vi.fn().mockResolvedValue(undefined),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      status: "warning",
      importStatus: "succeeded",
      servantImages: { status: "unavailable" },
    });
  });

  it("treats Global publication failures as failures even when collection succeeds", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    collectGlobalSources.mockResolvedValue({
      ...collected,
      publisher: { ...collected.publisher, publicationFailures: 1 },
    });
    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      invalidateCache: vi.fn(),
      warmCache: vi.fn().mockResolvedValue(undefined),
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      ok: false,
      status: "failed",
      importStatus: "partial_failure",
      globalSources: {
        publisher: { status: "success", publicationFailures: 1 },
      },
    });
  });

  it("runs the complete schedule pipeline and returns a concise report", async () => {
    const runSync = vi.fn().mockResolvedValue({
      atlas: {
        selected: 88,
        inserted: 1,
        inferredWarAssociations: 17,
        unresolvedPlayableWarAssociations: 7,
      },
      masterMissions: {
        selectedLimitedMissions: 27,
        selectedPermanentMissions: 267,
        omittedWeeklyMissions: 14,
      },
      fandom: {
        atlasFetched: 1475,
        atlasSelected: 88,
        fandomListEntries: 211,
        matchedAtlas: 37,
        reviewCandidates: 142,
        heldMatchedRewardSources: [],
        explicitExclusions: [{ name: "Standalone summoning campaign" }],
        unresolved: [{ name: "Missing detail page" }],
        upcoming: [{ status: "COVERED" }, { status: "MISSING_SOURCE_EVENT" }],
        publication: { inserted: 125, heldEvents: 11 },
      },
      coverageWritten: false,
    });
    const invalidateCache = vi.fn();
    const warmCache = vi.fn().mockResolvedValue(undefined);
    const response = await handleEventScheduleCron(request(), {
      database: {} as PrismaClient,
      now: () => new Date("2026-09-06T00:00:00.000Z"),
      runSync,
      secret: "test-cron-secret-value",
      invalidateCache,
      warmCache,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      globalSources: collected,
      atlas: {
        inferredWarAssociations: 17,
        unresolvedPlayableWarAssociations: 7,
      },
      masterMissions: {
        selectedLimitedMissions: 27,
        selectedPermanentMissions: 267,
        omittedWeeklyMissions: 14,
      },
      fandom: {
        explicitExclusions: 1,
        missingUpcoming: 1,
        unresolved: 1,
      },
    });
    expect(runSync.mock.calls[0]?.slice(0, 2)).toEqual([
      {},
      expect.objectContaining({
        dryRun: false,
        outputPath: null,
        masterMissionSourceFile: null,
        asOf: new Date("2026-09-06T00:00:00.000Z"),
      }),
    ]);
    expect(runSync.mock.calls[0]?.[2]).toHaveProperty("progress.runId");
    expect(invalidateCache).toHaveBeenCalledOnce();
    expect(collectGlobalSources).toHaveBeenCalledOnce();
    expect(collectGlobalSources.mock.calls[0]![2]).toEqual(
      new Date("2026-09-06T00:00:00.000Z"),
    );
    expect(runSync.mock.invocationCallOrder[0]).toBeLessThan(
      collectGlobalSources.mock.invocationCallOrder[0]!,
    );
    expect(collectGlobalSources.mock.invocationCallOrder[0]).toBeLessThan(
      invalidateCache.mock.invocationCallOrder[0]!,
    );
    expect(warmCache).toHaveBeenCalledWith(
      new Date("2026-09-06T00:00:00.000Z"),
    );
  });

  it("keeps a successful sync when cache warming fails", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const runSync = vi.fn().mockResolvedValue({
      atlas: {},
      masterMissions: {},
      fandom: {
        atlasFetched: 0,
        atlasSelected: 0,
        fandomListEntries: 0,
        matchedAtlas: 0,
        reviewCandidates: 0,
        heldMatchedRewardSources: [],
        explicitExclusions: [],
        unresolved: [],
        upcoming: [],
        publication: {},
      },
    });

    const response = await handleEventScheduleCron(request(), {
      runSync,
      secret: "test-cron-secret-value",
      invalidateCache: vi.fn(),
      warmCache: vi.fn().mockRejectedValue(new Error("warming failed")),
    });

    expect(response.status).toBe(200);
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('"event":"event_schedule_cache_failed"'),
    );
    await expect(response.json()).resolves.toMatchObject({
      status: "warning",
      cacheWarmed: false,
    });
    warning.mockRestore();
  });

  it("records partial_failure and warms cache when the JP sync fails", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const warmCache = vi.fn().mockResolvedValue(undefined);
    const invalidateCache = vi.fn().mockResolvedValue(undefined);
    const response = await handleEventScheduleCron(request(), {
      runSync: vi.fn().mockRejectedValue(new Error("Atlas unavailable")),
      secret: "test-cron-secret-value",
      invalidateCache,
      warmCache,
    });

    expect(response.status).toBe(500);
    expect(invalidateCache).toHaveBeenCalledOnce();
    expect(warmCache).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      status: "failed",
      importStatus: "partial_failure",
      cacheWarmed: true,
      globalSources: collected,
    });
    error.mockRestore();
    warn.mockRestore();
  });

  it("does not log secrets from a failed source request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const secret = "private-password";
    await handleEventScheduleCron(request(), {
      runSync: vi
        .fn()
        .mockRejectedValue(
          new Error(`postgresql://user:${secret}@db.test?token=private-token`),
        ),
      secret: "test-cron-secret-value",
      invalidateCache: vi.fn().mockResolvedValue(undefined),
      warmCache: vi.fn().mockResolvedValue(undefined),
    });
    expect(log).toHaveBeenCalledOnce();
    const output = String(log.mock.calls[0]?.[0]);
    expect(output).not.toContain(secret);
    expect(output).not.toContain("private-token");
    const parsed: unknown = JSON.parse(output);
    expect(parsed).toMatchObject({
      event: "event_schedule_sync_failed",
      importStatus: "partial_failure",
    });
    expect(parsed).toHaveProperty("durationMs");
    log.mockRestore();
    warn.mockRestore();
  });

  it("skips optional tail stages and cache warming when the soft deadline is reached while still invalidating cache", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const invalidateCache = vi.fn().mockResolvedValue(undefined);
    const warmCache = vi.fn().mockResolvedValue(undefined);
    const syncImages = vi.fn();
    const syncEventBanners = vi.fn();
    const initializeJpBanners = vi.fn();

    const response = await handleEventScheduleCron(request(), {
      secret: "test-cron-secret-value",
      database: {} as PrismaClient,
      runSync: vi.fn().mockResolvedValue(emptyReport()),
      syncImages,
      syncEventBanners,
      initializeJpBanners,
      invalidateCache,
      warmCache,
      softDeadlineMs: -1,
    });

    expect(response.status).toBe(200);
    expect(syncImages).not.toHaveBeenCalled();
    expect(syncEventBanners).not.toHaveBeenCalled();
    expect(initializeJpBanners).not.toHaveBeenCalled();
    expect(invalidateCache).toHaveBeenCalledOnce();
    expect(warmCache).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      status: "warning",
      cacheWarmed: false,
      servantImages: { status: "skipped" },
      eventBannerImages: { status: "skipped" },
      jpBanners: { status: "skipped" },
    });
    warn.mockRestore();
  });
});
