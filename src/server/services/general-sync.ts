import {
  syncJpAnnouncementBanners,
  type collectJpBannerSources,
  type JpBannerInitializationReport,
} from "./jp-banner-initialization";
import type { PrismaClient } from "../../../generated/prisma";
import { runCompleteEventSchedule } from "./complete-event-schedule";
import {
  requireSourceAuthority,
  type GlobalSourceAuthority,
} from "./global-source-authority";
import { createImportProgress } from "./import-progress";
import { validateAnnouncementBackfillDays } from "./global-announcement-source";
import type { FandomPublisherReference } from "./jp-banner-source-import";

type Options = Parameters<typeof runCompleteEventSchedule>[1];
type Dependencies = NonNullable<
  Parameters<typeof runCompleteEventSchedule>[3]
> & {
  initializeJpBanners?: typeof syncJpAnnouncementBanners;
  collectJpBannerSources?: typeof collectJpBannerSources;
};

export async function runGeneralSync(
  database: PrismaClient,
  options: Options,
  authority: GlobalSourceAuthority,
  dependencies: Dependencies = {},
) {
  validateAnnouncementBackfillDays(options.announcementBackfillDays);
  await requireSourceAuthority(database, authority);
  const progress = dependencies.progress ?? createImportProgress();
  let fandomPublisherReferences: FandomPublisherReference[] = [];
  const report = await runCompleteEventSchedule(database, options, authority, {
    ...dependencies,
    progress,
    onFandomPublisherReferences: (references) => {
      fandomPublisherReferences = references;
    },
  });
  let jpBanners: JpBannerInitializationReport;
  try {
    jpBanners = await progress.stage("jp_banner_initialization", () =>
      (dependencies.initializeJpBanners ?? syncJpAnnouncementBanners)(
        database,
        authority,
        options.asOf,
        {
          collectSources: dependencies.collectJpBannerSources,
          dryRun: options.dryRun,
          ...(fandomPublisherReferences.length
            ? { fandomPublisherReferences }
            : {}),
        },
      ),
    );
  } catch {
    jpBanners = {
      status: "failed",
      examined: 0,
      eligible: 0,
      registered: 0,
      initialized: 0,
      unchanged: 0,
      inspectedArticles: 0,
      discoveryLimited: false,
      held: [],
      failure: { phase: "INITIALIZATION", familyId: null },
    };
  }
  return {
    ...report,
    jpBanners,
    importStatus:
      report.importStatus === "partial_failure" || jpBanners.status === "failed"
        ? ("partial_failure" as const)
        : ("succeeded" as const),
    banners: {
      status: jpBanners.status,
      source: "announcements" as const,
      wouldChange: jpBanners.sourceCampaigns?.wouldChange ?? 0,
      created: jpBanners.sourceCampaigns?.created ?? 0,
      adopted: jpBanners.sourceCampaigns?.adopted ?? 0,
      updated: jpBanners.sourceCampaigns?.updated ?? 0,
      unchanged: jpBanners.unchanged,
    },
  };
}
