import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "../generated/prisma/index.js";

const manifestPath = path.resolve(
  process.cwd(),
  "data/reviewed-paid-banners.json",
);

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const raw = JSON.parse(await readFile(manifestPath, "utf8"));
  const campaigns = raw.campaigns ?? [];
  const prisma = new PrismaClient();
  try {
    const existingServants = new Set(
      (await prisma.servant.findMany({ select: { id: true } })).map(
        (s) => s.id,
      ),
    );
    let createdOrUpdated = 0;
    let totalPools = 0;
    const summary = [];

    for (const campaign of campaigns) {
      const startsAt = new Date(campaign.startsAt);
      const endsAt = new Date(campaign.endsAt);
      const allServantIds = [
        ...new Set(
          campaign.pools.flatMap((pool) => [
            ...pool.ssrServantIds,
            ...(pool.srServantIds ?? []),
          ]),
        ),
      ].filter((id) => existingServants.has(id));

      if (!dryRun) {
        await prisma.$transaction(async (tx) => {
          const banner = await tx.banner.upsert({
            where: { sourceKey: campaign.campaignKey },
            create: {
              sourceKey: campaign.campaignKey,
              name: campaign.name,
              startsAt,
              startsAtPrecision: "EXACT",
              endsAt,
              endsAtPrecision: "EXACT",
              status: campaign.status,
              sourceUrl: campaign.sourceUrl,
              sourceRegion: campaign.sourceRegion,
              format: campaign.format,
              paidSqCost: campaign.paidSqCost,
              paidMaxSummons: campaign.maxSummons,
              siblingGroupKey: campaign.siblingGroupKey ?? null,
              hidden: false,
            },
            update: {
              name: campaign.name,
              startsAt,
              startsAtPrecision: "EXACT",
              endsAt,
              endsAtPrecision: "EXACT",
              status: campaign.status,
              sourceUrl: campaign.sourceUrl,
              sourceRegion: campaign.sourceRegion,
              format: campaign.format,
              paidSqCost: campaign.paidSqCost,
              paidMaxSummons: campaign.maxSummons,
              siblingGroupKey: campaign.siblingGroupKey ?? null,
              hidden: false,
            },
          });

          await tx.bannerServant.deleteMany({ where: { bannerId: banner.id } });
          if (allServantIds.length > 0) {
            await tx.bannerServant.createMany({
              data: allServantIds.map((servantId) => ({
                bannerId: banner.id,
                servantId,
                soloRateUp: false,
              })),
              skipDuplicates: true,
            });
          }

          await tx.summonLineup.deleteMany({ where: { bannerId: banner.id } });
          if (campaign.pools.length > 0) {
            const createdLineups = await tx.summonLineup.createManyAndReturn({
              data: campaign.pools.map((pool, index) => ({
                sourceKey: `${campaign.campaignKey}:pool:${pool.poolId}`,
                bannerId: banner.id,
                name: pool.label,
                groupTag: pool.groupTag ?? null,
                slotIndex: pool.slotIndex ?? null,
                sortOrder: pool.slotIndex ?? index + 1,
                startsAt,
                endsAt,
                evidenceUrl: campaign.sourceUrl,
                sourceRegion: campaign.sourceRegion,
              })),
              select: { id: true, sourceKey: true },
            });
            const lineupIdBySourceKey = new Map(
              createdLineups.map((l) => [l.sourceKey, l.id]),
            );
            const lineupServants = [];
            for (const pool of campaign.pools) {
              const lineupId = lineupIdBySourceKey.get(
                `${campaign.campaignKey}:pool:${pool.poolId}`,
              );
              if (!lineupId) continue;
              const poolServantIds = [
                ...new Set([
                  ...pool.ssrServantIds,
                  ...(pool.srServantIds ?? []),
                ]),
              ].filter((id) => existingServants.has(id));
              for (const servantId of poolServantIds) {
                lineupServants.push({
                  lineupId,
                  servantId,
                  soloRateUp: false,
                });
              }
            }
            if (lineupServants.length > 0) {
              await tx.summonLineupServant.createMany({
                data: lineupServants,
                skipDuplicates: true,
              });
            }
          }
        },
        { timeout: 60000, maxWait: 20000 },
      );
      }

      createdOrUpdated++;
      totalPools += campaign.pools.length;
      summary.push({
        campaignKey: campaign.campaignKey,
        format: campaign.format,
        paidSqCost: campaign.paidSqCost,
        paidMaxSummons: campaign.maxSummons,
        pools: campaign.pools.length,
        servants: allServantIds.length,
      });
    }

    console.log(
      JSON.stringify(
        { dryRun, campaigns: createdOrUpdated, totalPools, summary },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

await main();
