import type { PrismaClient } from "../../../generated/prisma";
import {
  eventBannerAssets,
  isAtlasEventBannerUrl,
} from "../../shared/servant-assets-config.mjs";
import {
  createServantImageStore,
  downloadEventBanner,
  encodeEventBannerWebp,
  eventBannerImagePath,
  type ServantImageStore,
} from "./servant-image-storage";
import {
  servantStorageOrigin,
  storedEventBannerUrl,
} from "./servant-storage-config.mjs";
import type { ServantImageReport } from "./servant-image-sync";

type Database = Pick<PrismaClient, "eventFamily">;
export type EventBannerImageReport = ServantImageReport;

export async function syncEventBannerImages(
  database: Database,
  dryRun: boolean,
  dependencies: {
    store?: ServantImageStore | null;
    download?: typeof downloadEventBanner;
    storageUrl?: string;
  } = {},
): Promise<EventBannerImageReport> {
  const storageUrl = dependencies.storageUrl ?? process.env.IMAGE_STORAGE_URL;
  const store =
    dependencies.store === undefined
      ? createServantImageStore()
      : dependencies.store;
  const origin = store ? servantStorageOrigin(storageUrl) : null;
  const report: EventBannerImageReport = {
    status: store && origin ? "success" : "unavailable",
    examined: 0,
    pending: 0,
    uploaded: 0,
    reused: 0,
    updated: 0,
    failed: 0,
  };
  if (!store || !origin) return report;

  const families = await database.eventFamily.findMany({
    where: { artworkUrl: { not: null } },
    select: { id: true, artworkUrl: true },
  });
  report.examined = families.length;

  const pendingByUrl = new Map<
    string,
    Array<{ id: string; artworkUrl: string }>
  >();
  for (const family of families) {
    const url = family.artworkUrl?.trim();
    if (!url || !isAtlasEventBannerUrl(url)) continue;
    const group = pendingByUrl.get(url) ?? [];
    group.push({ id: family.id, artworkUrl: family.artworkUrl! });
    pendingByUrl.set(url, group);
  }
  report.pending = pendingByUrl.size;
  if (dryRun || pendingByUrl.size === 0) return report;

  const jobs = [...pendingByUrl];
  try {
    await store.prepare?.();
  } catch {
    report.status = "failed";
    report.failed = jobs.length;
    return report;
  }

  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(eventBannerAssets.concurrency, jobs.length) },
      async () => {
        while (next < jobs.length) {
          const [sourceUrl, group] = jobs[next++]!;
          try {
            const sourceBytes = await (
              dependencies.download ?? downloadEventBanner
            )(sourceUrl);
            if (!sourceBytes) continue;
            const webpBytes = await encodeEventBannerWebp(sourceBytes);
            const path = eventBannerImagePath(webpBytes, "webp");
            const { reused } = await store.upload(path, webpBytes);
            if (reused) report.reused++;
            else report.uploaded++;
            const mirroredUrl = storedEventBannerUrl(origin, path);
            if (!mirroredUrl) {
              report.failed++;
              continue;
            }
            for (const family of group) {
              const result = await database.eventFamily.updateMany({
                where: { id: family.id, artworkUrl: family.artworkUrl },
                data: { artworkUrl: mirroredUrl },
              });
              report.updated += result.count;
            }
          } catch {
            report.failed++;
          }
        }
      },
    ),
  );

  if (report.failed) report.status = "failed";
  return report;
}
