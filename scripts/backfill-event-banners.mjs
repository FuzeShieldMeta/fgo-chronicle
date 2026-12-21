import { PrismaClient } from "../generated/prisma/index.js";
import { syncEventBannerImages } from "../src/server/services/event-banner-sync.js";
import { safeSyncFailure } from "./lib/event-schedule-monitoring.mjs";

const db = new PrismaClient();
const dryRun = process.argv.includes("--dry-run");

async function main() {
  const report = await syncEventBannerImages(db, dryRun);
  console.log(
    JSON.stringify(
      {
        event: "event_banner_backfill_finished",
        dryRun,
        ...report,
      },
      null,
      2,
    ),
  );
  if (report.status === "failed") process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  console.error("Event banner backfill failed.");
  console.error(safeSyncFailure(error));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
