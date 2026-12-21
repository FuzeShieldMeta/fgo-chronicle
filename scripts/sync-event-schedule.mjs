import { PrismaClient } from "../generated/prisma/index.js";
import { runCompleteEventSchedule } from "../src/server/services/complete-event-schedule.js";
import { runGeneralSync } from "../src/server/services/general-sync.js";
import { cliSourceAuthority } from "../src/server/services/global-source-authority.js";
import { validateAnnouncementBackfillDays } from "../src/server/services/global-announcement-source.js";
import {
  safeSyncFailure,
  summariseEventSchedule,
} from "./lib/event-schedule-monitoring.mjs";

const db = new PrismaClient();

function parseArguments(values) {
  const options = {
    dryRun: false,
    withBanners: false,
    asOf: new Date(),
    sourceFile: null,
    warSourceFile: null,
    masterMissionSourceFile: null,
    outputPath: process.env.FANDOM_COVERAGE_DATA_PATH?.trim() || null,
    jpBannerCacheDir: /** @type {string | null} */ (null),
    jpBannerCatalogueFile: /** @type {string | null} */ (null),
    announcementBackfillDays: /** @type {number | undefined} */ (undefined),
  };
  for (const value of values) {
    if (value === "--with-banners") {
      options.withBanners = true;
    } else if (value === "--dry-run") {
      options.dryRun = true;
    } else if (value.startsWith("--jp-banner-cache=")) {
      options.jpBannerCacheDir = value
        .slice("--jp-banner-cache=".length)
        .trim();
      if (!options.jpBannerCacheDir)
        throw new Error("JP cache path must not be empty.");
    } else if (value.startsWith("--jp-banner-catalogue=")) {
      options.jpBannerCatalogueFile = value
        .slice("--jp-banner-catalogue=".length)
        .trim();
      if (!options.jpBannerCatalogueFile)
        throw new Error("JP catalogue path must not be empty.");
    } else if (value.startsWith("--announcement-backfill-days=")) {
      const days = value.slice("--announcement-backfill-days=".length);
      if (!/^\d+$/.test(days))
        throw new Error("Announcement backfill days must be an integer.");
      options.announcementBackfillDays = validateAnnouncementBackfillDays(
        Number(days),
      );
    } else if (value.startsWith("--as-of=")) {
      const date = value.slice("--as-of=".length);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error("--as-of must use YYYY-MM-DD.");
      }
      options.asOf = new Date(`${date}T00:00:00.000Z`);
      if (Number.isNaN(options.asOf.getTime())) {
        throw new Error("--as-of contains an invalid date.");
      }
    } else if (value.startsWith("--source-file=")) {
      options.sourceFile = value.slice("--source-file=".length);
    } else if (value.startsWith("--war-source-file=")) {
      options.warSourceFile = value.slice("--war-source-file=".length);
    } else if (value.startsWith("--master-mission-source-file=")) {
      options.masterMissionSourceFile = value.slice(
        "--master-mission-source-file=".length,
      );
    } else if (value.startsWith("--output=")) {
      options.outputPath = value.slice("--output=".length);
    } else {
      throw new Error(`Unknown argument: ${value}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.withBanners && options.dryRun) {
    console.error(
      "data:sync does not support --dry-run. Use data:sync-event-schedule -- --dry-run for schedule-only checks.",
    );
    process.exitCode = 1;
    return;
  }
  const { jpBannerCacheDir, jpBannerCatalogueFile } = options;
  if (jpBannerCacheDir || jpBannerCatalogueFile) {
    if (process.env.NODE_ENV === "production")
      throw new Error("Saved JP sources are for local development only.");
    if (!options.withBanners || !jpBannerCacheDir || !jpBannerCatalogueFile)
      throw new Error(
        "Saved JP sources require --with-banners and both cache and catalogue paths.",
      );
  }
  const dependencies =
    jpBannerCacheDir && jpBannerCatalogueFile
      ? {
          collectJpBannerSources: async () => {
            const { collectCachedJpBannerSources } =
              await import("./lib/jp-banner-source-cache.mjs");
            return collectCachedJpBannerSources(
              jpBannerCacheDir,
              jpBannerCatalogueFile,
            );
          },
        }
      : {};
  const report = await (
    options.withBanners ? runGeneralSync : runCompleteEventSchedule
  )(db, options, cliSourceAuthority(), dependencies);
  console.log(
    JSON.stringify(
      {
        event: "import_finished",
        runId: report.runId,
        status: report.importStatus,
        dryRun: options.dryRun,
        ...summariseEventSchedule(report),
        globalSources: report.globalSources,
        servants: report.servants,
        servantImages: report.servantImages,
        eventBannerImages: report.eventBannerImages,
        maintenance: report.maintenance,
        bannerFamilyTiming: report.bannerFamilyTiming,
        ...("banners" in report
          ? { banners: report.banners, jpBanners: report.jpBanners }
          : {}),
      },
      null,
      2,
    ),
  );
  if (report.importStatus === "partial_failure") process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error("Event schedule synchronisation failed.");
  console.error(safeSyncFailure(error));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
