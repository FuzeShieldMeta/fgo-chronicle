import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { PrismaClient } from "../generated/prisma/index.js";

const EXAMPLE_PATH = path.resolve("data/timeline-events.example.json");

function shiftIso(value, offsetMs) {
  if (!value) return value;
  return new Date(new Date(value).getTime() + offsetMs).toISOString();
}

async function seedSummons(targetStart) {
  const db = new PrismaClient();
  const morgan = { id: 309, name: "Morgan", className: "Berserker", rarity: 5 };
  const saber = {
    id: 2,
    name: "Altria Pendragon",
    className: "Saber",
    rarity: 5,
  };
  const day = 24 * 60 * 60 * 1000;
  try {
    await db.$transaction(async (tx) => {
      for (const servant of [morgan, saber]) {
        await tx.servant.upsert({
          where: { id: servant.id },
          create: servant,
          update: servant,
        });
      }
      for (const { format, name, offset, roster } of [
        {
          format: "STANDARD",
          name: "Morgan and Altria Pickup",
          offset: 0,
          roster: [morgan, saber],
        },
        {
          format: "LUCKY_BAG",
          name: "Lucky Bag Summon",
          offset: 14,
          roster: [morgan],
        },
      ]) {
        const sourceKey = "e2e:" + format;
        const startsAt = new Date(targetStart + offset * day);
        const endsAt = new Date(startsAt.getTime() + 10 * day);
        await tx.banner.upsert({
          where: { sourceKey },
          create: {
            sourceKey,
            name,
            format,
            startsAt,
            endsAt,
            endsAtPrecision: "EXACT",
            sourceRegion: "NA",
            status: "OFFICIAL",
            paidSqCost: format === "LUCKY_BAG" ? 15 : null,
            featured: {
              create: roster.map(({ id }) => ({
                servantId: id,
                soloRateUp: false,
              })),
            },
          },
          update: { startsAt, endsAt },
        });
      }
    });
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  const target = new URL(process.env.DATABASE_URL ?? "");
  if (
    !["127.0.0.1", "localhost"].includes(target.hostname) ||
    target.pathname !== "/fgo_curator_qa"
  ) {
    throw new Error(
      "Use the disposable local fgo_curator_qa database for E2E seeds.",
    );
  }
  const raw = await readFile(EXAMPLE_PATH, "utf8");
  const dataset = JSON.parse(raw);

  const earliestStart = Math.min(
    ...dataset.events.map((event) => new Date(event.startsAt).getTime()),
  );
  // Anchor the first sample event 2 days from today (04:00 UTC) so E2E tests
  // always render upcoming rails inside the initial timeline window.
  const now = new Date();
  const targetStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 2,
    4,
    0,
    0,
  );
  const offsetMs = targetStart - earliestStart;

  const shifted = {
    ...dataset,
    events: dataset.events.map((event) => ({
      ...event,
      startsAt: shiftIso(event.startsAt, offsetMs),
      endsAt: shiftIso(event.endsAt, offsetMs),
    })),
    rewardSources: dataset.rewardSources.map((source) => ({
      ...source,
      rewards: source.rewards.map((reward) => ({
        ...reward,
        expectedAt: shiftIso(reward.expectedAt, offsetMs),
      })),
    })),
  };

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "fgo-e2e-seed-"));
  const tempFile = path.join(tempDir, "timeline-events.e2e.json");
  try {
    await writeFile(tempFile, JSON.stringify(shifted, null, 2), "utf8");
    execFileSync(
      process.execPath,
      [path.resolve("scripts/import-event-data.mjs"), tempFile],
      { stdio: "inherit" },
    );
    await seedSummons(targetStart);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

await main();
