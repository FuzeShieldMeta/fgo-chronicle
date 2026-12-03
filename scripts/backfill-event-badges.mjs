import { PrismaClient } from "../generated/prisma/index.js";
import { atlasWarHasRaid } from "./lib/atlas-event-adapter.mjs";

const ATLAS_EVENTS_URL = {
  JP: "https://api.atlasacademy.io/export/JP/nice_event_lang_en.json",
  NA: "https://api.atlasacademy.io/export/NA/nice_event.json",
};
const ATLAS_WARS_URL = {
  JP: "https://api.atlasacademy.io/export/JP/nice_war_lang_en.json",
  NA: "https://api.atlasacademy.io/export/NA/nice_war.json",
};

function parseAtlasEventRef(sourceKey) {
  const match = /^atlas:(JP|NA):event:(\d+)/.exec(sourceKey);
  if (!match) return null;
  return { region: match[1], id: Number(match[2]) };
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${url}: ${response.status}`);
  return response.json();
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const prisma = new PrismaClient();
  try {
    const events = await prisma.event.findMany({
      select: { id: true, sourceKey: true, name: true, hasLottery: true, hasRaid: true },
    });

    const refsByRegion = { JP: new Set(), NA: new Set() };
    for (const event of events) {
      const ref = parseAtlasEventRef(event.sourceKey);
      if (ref) refsByRegion[ref.region].add(ref.id);
    }

    /** @type {Map<string, { hasLottery: boolean; hasRaid: boolean }>} */
    const flagsByRegionId = new Map();
    for (const region of ["JP", "NA"]) {
      if (refsByRegion[region].size === 0) continue;
      const [atlasEvents, atlasWars] = await Promise.all([
        fetchJson(ATLAS_EVENTS_URL[region]),
        fetchJson(ATLAS_WARS_URL[region]),
      ]);
      const warsById = new Map(atlasWars.map((war) => [war.id, war]));
      const warsByEventId = new Map();
      for (const war of atlasWars) {
        if (!war.eventId) continue;
        const list = warsByEventId.get(war.eventId) ?? [];
        list.push(war);
        warsByEventId.set(war.eventId, list);
      }
      for (const raw of atlasEvents) {
        if (!refsByRegion[region].has(raw.id)) continue;
        const wars = new Map();
        for (const wid of raw.warIds ?? []) {
          const war = warsById.get(wid);
          if (war) wars.set(war.id, war);
        }
        for (const war of warsByEventId.get(raw.id) ?? []) {
          wars.set(war.id, war);
        }
        flagsByRegionId.set(`${region}:${raw.id}`, {
          hasLottery: Array.isArray(raw.lotteries) && raw.lotteries.length > 0,
          hasRaid: [...wars.values()].some(atlasWarHasRaid),
        });
      }
    }

    let updated = 0;
    const changed = [];
    for (const event of events) {
      const ref = parseAtlasEventRef(event.sourceKey);
      if (!ref) continue;
      const flags = flagsByRegionId.get(`${ref.region}:${ref.id}`);
      if (!flags) continue;
      if (event.hasLottery === flags.hasLottery && event.hasRaid === flags.hasRaid) {
        continue;
      }
      if (!dryRun) {
        await prisma.event.update({
          where: { id: event.id },
          data: { hasLottery: flags.hasLottery, hasRaid: flags.hasRaid },
        });
      }
      updated++;
      changed.push({
        sourceKey: event.sourceKey,
        name: event.name,
        hasLottery: flags.hasLottery,
        hasRaid: flags.hasRaid,
      });
    }

    console.log(
      JSON.stringify(
        { dryRun, totalEvents: events.length, updated, changed },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

await main();
