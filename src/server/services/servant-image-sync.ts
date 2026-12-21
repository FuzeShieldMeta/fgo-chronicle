import type { PrismaClient } from "../../../generated/prisma";
import { safeSyncFailure } from "../../../scripts/lib/event-schedule-monitoring.mjs";
import {
  servantAssets,
  isWebpServantThumbnailPath,
} from "../../shared/servant-assets-config.mjs";
import {
  createServantImageStore,
  downloadServantFace,
  encodeServantThumbnailWebp,
  servantImagePath,
  type ServantImageStore,
} from "./servant-image-storage";

type Database = Pick<PrismaClient, "servant">;
export type ServantImageReport = {
  status: "success" | "failed" | "unavailable" | "skipped";
  examined: number;
  pending: number;
  uploaded: number;
  reused: number;
  updated: number;
  failed: number;
};

export async function syncServantImages(
  database: Database,
  dryRun: boolean,
  dependencies: {
    store?: ServantImageStore | null;
    download?: typeof downloadServantFace;
    deadlineAt?: number;
    maxUploads?: number;
  } = {},
): Promise<ServantImageReport> {
  const store =
    dependencies.store === undefined
      ? createServantImageStore()
      : dependencies.store;
  const report: ServantImageReport = {
    status: store ? "success" : "unavailable",
    examined: 0,
    pending: 0,
    uploaded: 0,
    reused: 0,
    updated: 0,
    failed: 0,
  };
  // Unconfigured deployments continue to use Atlas and do not need Storage queries.
  if (!store) return report;
  const servants = await database.servant.findMany({
    where: { OR: [{ banners: { some: {} } }, { lineups: { some: {} } }] },
    select: { id: true, faceId: true, thumbnailPath: true },
  });
  report.examined = servants.length;
  const savedFaces = new Map<number, string>();
  for (const servant of servants) {
    if (
      servant.faceId &&
      isWebpServantThumbnailPath(servant.thumbnailPath) &&
      servant.thumbnailPath!.startsWith(`faces/${servant.faceId}/`)
    )
      savedFaces.set(servant.faceId, servant.thumbnailPath!);
  }
  const faces = new Map<number, typeof servants>();
  for (const servant of servants) {
    const face = servant.faceId;
    if (
      !face ||
      (isWebpServantThumbnailPath(servant.thumbnailPath) &&
        servant.thumbnailPath!.startsWith(`faces/${face}/`))
    )
      continue;
    const group = faces.get(face) ?? [];
    group.push(servant);
    faces.set(face, group);
  }
  report.pending = faces.size;
  if (dryRun) return report;
  const allJobs = [...faces];
  const jobs =
    dependencies.maxUploads !== undefined
      ? allJobs.slice(0, Math.max(0, dependencies.maxUploads))
      : allJobs;
  if (
    jobs.length === 0 ||
    (dependencies.deadlineAt !== undefined &&
      Date.now() >= dependencies.deadlineAt)
  ) {
    return report;
  }
  if (jobs.some(([face]) => !savedFaces.has(face))) {
    try {
      await store.prepare?.();
    } catch (error) {
      console.warn(
        JSON.stringify({
          event: "servant_image_storage_prepare_failed",
          error: safeSyncFailure(error),
        }),
      );
      report.status = "failed";
      report.failed = jobs.length;
      return report;
    }
  }
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(servantAssets.concurrency, jobs.length) },
      async () => {
        while (next < jobs.length) {
          if (
            dependencies.deadlineAt !== undefined &&
            Date.now() >= dependencies.deadlineAt
          ) {
            break;
          }
          const [faceId, group] = jobs[next++]!;
          try {
            let path = savedFaces.get(faceId);
            if (path) report.reused++;
            else {
              const sourceBytes = await (
                dependencies.download ?? downloadServantFace
              )(faceId);
              const bytes = await encodeServantThumbnailWebp(sourceBytes);
              path = servantImagePath(faceId, bytes, "webp");
              const { reused } = await store.upload(path, bytes);
              if (reused) report.reused++;
              else report.uploaded++;
            }
            // Prevent a slow upload from overwriting a newer face or mirror reference.
            for (const servant of group) {
              const result = await database.servant.updateMany({
                where: {
                  id: servant.id,
                  faceId,
                  thumbnailPath: servant.thumbnailPath,
                },
                data: { thumbnailPath: path },
              });
              report.updated += result.count;
            }
          } catch (error) {
            console.warn(
              JSON.stringify({
                event: "servant_image_sync_item_failed",
                error: safeSyncFailure(error),
              }),
            );
            report.failed++;
          }
        }
      },
    ),
  );
  if (report.failed) report.status = "failed";
  return report;
}
