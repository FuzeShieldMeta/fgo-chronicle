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

export const publicTimelineCacheOptions = {
  revalidate: 60 * 60 * 24,
  tags: ["timeline-public-data"],
};

export async function getCuratorRevision(
  database: Pick<typeof db, "curatorChange"> = db,
) {
  // Keep this outside unstable_cache: missed tag invalidation must not hide edits.
  // Audit rows are appended in the same transaction as corrections and resets.
  return database.curatorChange.count({
    where: {
      targetKind: { in: ["EVENT", "REWARD", "FAMILY", "BANNER"] },
      // Binding an identity records evidence without changing public content.
      action: { not: "BIND_SOURCE_IDENTITY" },
    },
  });
}
