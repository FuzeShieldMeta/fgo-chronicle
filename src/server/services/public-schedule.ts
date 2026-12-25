import { unstable_cache } from "next/cache";
import { gunzipSync, gzipSync } from "node:zlib";
import superjson from "superjson";

import { db } from "~/server/db";

export const incomeSourceEventTypes = [
  "LOGIN_BONUS",
  "EVENT_SHOP",
  "LIMITED_MISSION",
  "MAINTENANCE",
] as const;

export function intervalWhere(from: Date, to: Date) {
  return {
    startsAt: { lte: to },
    OR: [{ endsAt: { gte: from } }, { endsAt: null, startsAt: { gte: from } }],
  };
}

export function curatedEventIntervalOrWhere(from: Date, to: Date) {
  return [
    {
      curation: {
        is: {
          active: true,
          ...intervalWhere(from, to),
        },
      },
    },
    {
      curation: {
        is: { active: true, startsAt: { lte: to } },
      },
      OR: [
        { endsAt: { gte: from } },
        { globalBaseline: { is: { endsAt: { gte: from } } } },
        { dateOverlay: { is: { endsAt: { gte: from } } } },
      ],
    },
    {
      curation: {
        is: { active: true, endsAt: { gte: from } },
      },
      OR: [
        { startsAt: { lte: to } },
        { globalBaseline: { is: { startsAt: { lte: to } } } },
        { dateOverlay: { is: { startsAt: { lte: to } } } },
      ],
    },
  ];
}

export const publicEventCurationSelect = {
  select: {
    active: true,
    revision: true,
    ownedFields: true,
    name: true,
    startsAt: true,
    startsAtPrecision: true,
    endsAt: true,
    endsAtPrecision: true,
    hidden: true,
    shiftRewardDates: true,
    updatedAt: true,
  },
} as const;

export const publicRewardCurationSelect = {
  select: {
    rewardId: true,
    active: true,
    revision: true,
    ownedFields: true,
    itemType: true,
    amount: true,
    expectedAt: true,
    nature: true,
    eligibility: true,
    defaultIncluded: true,
    updatedAt: true,
  },
} as const;

export const publicServantCatalogueSelect = {
  id: true,
  name: true,
  className: true,
  rarity: true,
  faceId: true,
  thumbnailPath: true,
  atlasNaAvailable: true,
  wikiUrl: true,
} as const;

export const publicTimelineCacheOptions = {
  revalidate: 60 * 60 * 24,
  tags: ["timeline-public-data"],
};

export function encodeCachePayload(value: unknown): string {
  return gzipSync(superjson.stringify(value), { level: 4 }).toString("base64");
}

export function decodeCachePayload<T>(encoded: string): T {
  return superjson.parse<T>(
    gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"),
  );
}

async function queryCuratorRevision(
  database: Pick<typeof db, "curatorChange">,
) {
  return database.curatorChange.count({
    where: {
      targetKind: { in: ["EVENT", "REWARD", "FAMILY", "BANNER"] },
      // Binding an identity records evidence without changing public content.
      action: { not: "BIND_SOURCE_IDENTITY" },
    },
  });
}

// Share publicTimelineCacheOptions (24h + timeline-public-data tag) rather than a
// shorter unstable_cache revalidate, because Next.js propagates the shortest
// unstable_cache revalidate up to every calling ISR route.
const cachedCuratorRevision = unstable_cache(
  async () => queryCuratorRevision(db),
  ["curator-revision-v1"],
  publicTimelineCacheOptions,
);

export async function getCuratorRevision(
  database: Pick<typeof db, "curatorChange"> = db,
) {
  return database === db
    ? cachedCuratorRevision()
    : queryCuratorRevision(database);
}

const cachedServantCatalogue = unstable_cache(
  async (_revision: number) =>
    db.servant.findMany({
      select: publicServantCatalogueSelect,
      orderBy: { id: "asc" },
    }),
  ["servant-catalogue-v2"],
  publicTimelineCacheOptions,
);

export async function getCachedServantCatalogue(revision?: number) {
  return cachedServantCatalogue(revision ?? (await getCuratorRevision()));
}
