import { BANNER_SYNC_LIMITS } from "~/shared/banner-sync-config.mjs";
import { BANNER_FAMILY_TIMING_LIMITS } from "~/shared/global-reconciliation-config";
import { env } from "~/env";
import { timelineWindows } from "~/app/timeline/_lib/progressive-timeline";
import {
  getCachedTimelineWindow,
  getCuratorRevision,
} from "~/server/api/routers/timeline";
import { db } from "~/server/db";
import { revalidateTag } from "next/cache";
import { z } from "zod";
import type { GlobalSourceAuthority } from "./global-source-authority";
import { cronSourceAuthority } from "./global-source-authority";
import { runGeneralSync } from "./general-sync";
import type { PrismaClient } from "../../../generated/prisma";

import {
  safeSyncFailure,
  summariseEventSchedule,
} from "../../../scripts/lib/event-schedule-monitoring.mjs";

const CRON_SOFT_DEADLINE_MS = 260_000;
const CRON_MAX_IMAGE_UPLOADS_PER_RUN = 25;

const stageCount = z.number().int().nonnegative().safe();
const imageSyncReportSchema = z.object({
  status: z.enum(["success", "failed", "unavailable", "skipped"]),
  examined: stageCount,
  pending: stageCount,
  uploaded: stageCount,
  reused: stageCount,
  updated: stageCount,
  failed: stageCount,
  notFound: stageCount.optional(),
  cleared: stageCount.optional(),
});
const syncReportSchema = z.object({
  runId: z.string().uuid(),
  importStatus: z.enum(["succeeded", "partial_failure"]),
  jpBanners: z.object({
    status: z.enum(["success", "failed", "skipped"]),
    examined: stageCount,
    eligible: stageCount,
    registered: stageCount,
    initialized: stageCount,
    unchanged: stageCount,
    sourceCampaigns: z
      .object({
        status: z.enum(["success", "failed"]),
        failedCampaign: z.string().nullable(),
        passes: stageCount,
        converged: z.boolean(),
        examined: stageCount,
        created: stageCount,
        adopted: stageCount,
        updated: stageCount,
        unchanged: stageCount,
        wouldChange: stageCount,
        held: z
          .array(
            z.object({
              sourceUrl: z.string(),
              sectionId: z.string().nullable(),
              issues: z.array(z.string()),
            }),
          )
          .max(BANNER_SYNC_LIMITS.maxBanners),
      })
      .optional(),
    campaignAssociations: z
      .object({
        campaignChanges: stageCount.optional(),
        examined: stageCount,
        changed: stageCount,
        unchanged: stageCount,
        wouldChange: stageCount.optional(),
        held: z
          .array(z.object({ sourceUrl: z.string(), reason: z.string() }))
          .max(BANNER_SYNC_LIMITS.maxBanners),
      })
      .optional(),
    inspectedArticles: stageCount,
    discoveryLimited: z.boolean(),
    held: z
      .array(
        z.object({
          sourceKey: z.string(),
          bannerId: z.string().nullable(),
          reasons: z.array(z.string()),
        }),
      )
      .max(BANNER_SYNC_LIMITS.maxBanners),
    failure: z
      .object({
        phase: z.enum(["COLLECTION", "QUALIFICATION", "INITIALIZATION"]),
        familyId: z.string().nullable(),
      })
      .optional(),
  }),
  banners: z.object({
    status: z.enum(["success", "failed", "skipped"]),
    source: z.literal("announcements"),
    wouldChange: stageCount,
    created: stageCount,
    adopted: stageCount,
    updated: stageCount,
    unchanged: stageCount,
  }),
  servants: z.object({
    status: z.enum(["success", "failed"]),
    examined: stageCount,
    updated: stageCount,
  }),
  servantImages: imageSyncReportSchema,
  eventBannerImages: imageSyncReportSchema.optional(),
  bannerFamilyTiming: z.object({
    status: z.enum(["success", "failed"]),
    examined: stageCount,
    changed: stageCount,
    unchanged: stageCount,
    failedBatch: z
      .object({
        familyIds: z
          .array(z.string())
          .max(BANNER_FAMILY_TIMING_LIMITS.familiesPerPage),
        afterFamilyId: z.string().nullable(),
      })
      .optional(),
    held: z
      .array(z.object({ bannerId: z.string(), reason: z.string() }))
      .max(BANNER_FAMILY_TIMING_LIMITS.maxMembersPerRun),
  }),
  atlas: z.unknown(),
  masterMissions: z.unknown(),
  fandom: z
    .object({
      atlasFetched: z.number(),
      atlasSelected: z.number(),
      fandomListEntries: z.number(),
      matchedAtlas: z.number(),
      reviewCandidates: z.number(),
      heldMatchedRewardSources: z.array(z.unknown()),
      explicitExclusions: z.array(z.unknown()),
      unresolved: z.array(z.unknown()),
      upcoming: z.array(z.object({ status: z.string() }).passthrough()),
      publication: z.unknown(),
    })
    .optional(),
});

type CronDependencies = Pick<
  NonNullable<Parameters<typeof runGeneralSync>[3]>,
  | "runSync"
  | "collectGlobalSources"
  | "syncServants"
  | "syncImages"
  | "syncEventBanners"
  | "syncMaintenance"
  | "syncBannerFamilies"
  | "initializeJpBanners"
  | "collectJpBannerSources"
> & {
  database?: PrismaClient;
  now?: () => Date;
  invalidateCache?: () => void | Promise<void>;
  warmCache?: (asOf: Date) => Promise<void>;
  secret?: string;
  softDeadlineMs?: number;
  maxImageUploads?: number;
};

function invalidateTimelineCache() {
  revalidateTag("timeline-public-data");
}

async function warmTimelineCache(asOf: Date) {
  const scheduleStartDay = asOf.toISOString().slice(0, 10);
  const revision = await getCuratorRevision();
  for (const { index } of timelineWindows(scheduleStartDay)) {
    await getCachedTimelineWindow({ scheduleStartDay, index }, revision);
  }
}

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status });
}

export async function handleEventScheduleCron(
  request: Request,
  dependencies: CronDependencies = {},
) {
  const secret = dependencies.secret ?? env.CRON_SECRET;
  if (!secret || secret.length < 16) {
    return json(
      { ok: false, error: "Event schedule synchronisation is not configured." },
      503,
    );
  }
  let authority: GlobalSourceAuthority;
  try {
    authority = cronSourceAuthority(request, secret);
  } catch {
    return json({ ok: false, error: "Unauthorised." }, 401);
  }

  const started = performance.now();
  const deadlineAt =
    Date.now() + (dependencies.softDeadlineMs ?? CRON_SOFT_DEADLINE_MS);
  const maxImageUploads =
    dependencies.maxImageUploads ?? CRON_MAX_IMAGE_UPLOADS_PER_RUN;
  const startedAt = (dependencies.now ?? (() => new Date()))().toISOString();
  const durationMs = () => Math.round(performance.now() - started);
  console.info(
    JSON.stringify({ event: "event_schedule_sync_started", startedAt }),
  );
  let stage = "pipeline";
  try {
    const asOf = new Date(startedAt);
    const rawReport = await runGeneralSync(
      dependencies.database ?? db,
      {
        dryRun: false,
        asOf,
        sourceFile: null,
        warSourceFile: null,
        masterMissionSourceFile: null,
        outputPath: null,
        deadlineAt,
        maxImageUploads,
      },
      authority,
      {
        runSync: dependencies.runSync,
        collectGlobalSources: dependencies.collectGlobalSources,
        syncServants: dependencies.syncServants,
        syncImages: dependencies.syncImages,
        syncEventBanners: dependencies.syncEventBanners,
        syncMaintenance: dependencies.syncMaintenance,
        syncBannerFamilies: dependencies.syncBannerFamilies,
        initializeJpBanners: dependencies.initializeJpBanners,
        collectJpBannerSources: dependencies.collectJpBannerSources,
      },
    );
    stage = "summary";
    const parsed = syncReportSchema.parse(rawReport);
    const report = summariseEventSchedule(parsed);
    const {
      runId,
      importStatus,
      servants,
      servantImages,
      eventBannerImages,
      banners,
    } = parsed;
    const { globalSources, maintenance } = rawReport;
    const { bannerFamilyTiming, jpBanners } = parsed;
    stage = "cache";
    let cacheWarmed = true;
    try {
      await (dependencies.invalidateCache ?? invalidateTimelineCache)();
      if (Date.now() >= deadlineAt) {
        cacheWarmed = false;
        console.warn(
          JSON.stringify({
            event: "event_schedule_cache_warm_skipped_deadline",
            startedAt,
            durationMs: durationMs(),
          }),
        );
      } else {
        await (dependencies.warmCache ?? warmTimelineCache)(asOf);
      }
    } catch (error) {
      cacheWarmed = false;
      console.warn(
        JSON.stringify({
          event: "event_schedule_cache_failed",
          startedAt,
          durationMs: durationMs(),
          error: safeSyncFailure(error),
        }),
      );
    }
    const status =
      importStatus === "partial_failure"
        ? "failed"
        : report.totals.warningCount > 0 ||
            !cacheWarmed ||
            globalSources.publisher.coverageLimited ||
            (globalSources.publisher.bannerCreation?.held.length ?? 0) > 0 ||
            maintenance.coverageLimited ||
            maintenance.unresolved > 0 ||
            bannerFamilyTiming.held.length > 0 ||
            jpBanners.held.length > 0 ||
            jpBanners.discoveryLimited ||
            jpBanners.status === "skipped" ||
            servantImages.status === "unavailable" ||
            servantImages.status === "skipped" ||
            eventBannerImages?.status === "unavailable" ||
            eventBannerImages?.status === "skipped"
          ? "warning"
          : "success";
    const completion = {
      runId,
      importStatus,
      startedAt,
      durationMs: durationMs(),
      status,
      cacheWarmed,
      ...report,
      globalSources,
      maintenance,
      bannerFamilyTiming,
      jpBanners,
      servants,
      servantImages,
      ...(eventBannerImages ? { eventBannerImages } : {}),
      banners,
    };
    const log =
      status === "failed"
        ? console.error
        : status === "warning"
          ? console.warn
          : console.info;
    log(
      JSON.stringify({ event: `event_schedule_sync_${status}`, ...completion }),
    );
    return json(
      { ok: status !== "failed", ...completion },
      status === "failed" ? 500 : 200,
    );
  } catch (error) {
    // Banner publication can have committed before a later schedule stage fails.
    // Invalidate without warming so those successful writes are not hidden by stale cache.
    try {
      await (dependencies.invalidateCache ?? invalidateTimelineCache)();
    } catch {
      console.warn(
        JSON.stringify({
          event: "event_schedule_cache_invalidation_failed",
          startedAt,
        }),
      );
    }
    console.error(
      JSON.stringify({
        event: "event_schedule_sync_failed",
        stage,
        startedAt,
        durationMs: durationMs(),
        error: safeSyncFailure(error),
      }),
    );
    return json(
      { ok: false, error: "Event schedule synchronisation failed." },
      500,
    );
  }
}
