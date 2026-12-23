import { beforeEach, describe, expect, it, vi } from "vitest";

const { database, cacheEntries } = vi.hoisted(() => ({
  database: {
    event: { findMany: vi.fn() },
    banner: { findMany: vi.fn() },
    rewardDefinition: { findMany: vi.fn() },
    curatorChange: { count: vi.fn() },
  },
  cacheEntries: new Map<string, unknown>(),
}));
vi.mock("~/server/db", () => ({ db: database }));
// Keep data caches pinned across calls to simulate missed tag purges on long-lived
// payloads; expireRevisionCache() simulates the 5-minute revision TTL or tag purge.
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>, keys: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([keys, args]);
      if (!cacheEntries.has(key)) cacheEntries.set(key, await fn(...args));
      return cacheEntries.get(key);
    },
}));

import {
  getCachedTimelineIncome,
  getCachedTimelineList,
  getCachedTimelineWindow,
} from "~/server/api/routers/timeline";

function expireRevisionCache() {
  cacheEntries.delete(JSON.stringify([["curator-revision-v1"], []]));
}

const from = new Date("2026-10-03T00:00:00Z");
const to = new Date("2026-11-02T23:59:59Z");
const event = {
  id: "event",
  name: "Imported title",
  type: "MAIN_EVENT",
  status: "PROJECTED",
  startsAt: new Date("2026-10-16T11:00:00Z"),
  endsAt: new Date("2026-11-01T03:59:59Z"),
  startsAtPrecision: "EXACT",
  endsAtPrecision: "EXACT",
  family: null,
  updatedAt: from,
  curation: null,
};
const correction = {
  active: true,
  revision: 1,
  name: "Corrected title",
  hidden: false,
  startsAt: new Date("2026-09-25T11:00:00Z"),
  endsAt: new Date("2026-10-15T03:59:59Z"),
  startsAtPrecision: "EXACT",
  endsAtPrecision: "EXACT",
  shiftRewardDates: true,
  updatedAt: from,
};

beforeEach(() => {
  vi.clearAllMocks();
  cacheEntries.clear();
  database.curatorChange.count.mockResolvedValue(0);
  database.event.findMany.mockResolvedValue([event]);
  database.banner.findMany.mockResolvedValue([]);
  database.rewardDefinition.findMany.mockResolvedValue([]);
});

describe("correction-aware public cache", () => {
  it("refreshes an official date overlay after publication without purging data caches", async () => {
    const input = { scheduleStartDay: "2026-10-03", index: 0 };
    expect((await getCachedTimelineWindow(input)).entries[0]?.status).toBe(
      "PROJECTED",
    );
    expireRevisionCache();
    database.curatorChange.count.mockResolvedValue(1);
    database.event.findMany.mockResolvedValue([
      {
        ...event,
        dateOverlay: {
          startsAt: new Date("2026-09-25T08:00:00Z"),
          endsAt: new Date("2026-10-16T03:59:00Z"),
          startsAtPrecision: "EXACT",
          endsAtPrecision: "EXACT",
          startStatus: "OFFICIAL",
          endStatus: "OFFICIAL",
          curationRevision: 0,
          curationStartsAt: null,
          curationEndsAt: null,
          curationStartPrecision: null,
          curationEndPrecision: null,
          sourceUrl: "https://webview.fate-go.us/2026/0917_sugoroku/",
          retrievedAt: from,
          updatedAt: from,
        },
      },
    ]);
    const updated = await getCachedTimelineWindow(input);
    expect(updated.entries[0]).toMatchObject({
      status: "OFFICIAL",
      startsAt: new Date("2026-09-25T08:00:00Z"),
      endsAt: new Date("2026-10-16T03:59:00Z"),
    });
    expect(updated.entries[0]).not.toHaveProperty("dateOverlay");
    expect(database.event.findMany).toHaveBeenCalledTimes(2);
  });

  it("caches curator revision on warm calls and slices all progressive windows from one 2-year snapshot", async () => {
    const first = await getCachedTimelineWindow({
      scheduleStartDay: "2026-10-03",
      index: 0,
    });
    const second = await getCachedTimelineWindow({
      scheduleStartDay: "2026-10-03",
      index: 1,
    });
    const third = await getCachedTimelineWindow({
      scheduleStartDay: "2026-10-03",
      index: 2,
    });

    // Event ends 2026-11-01, which falls inside window 1's 2-day boundary padding.
    expect(first.entries).toHaveLength(1);
    expect(second.entries).toHaveLength(1);
    expect(third.entries).toHaveLength(0);
    expect(database.event.findMany).toHaveBeenCalledTimes(1);
    expect(database.rewardDefinition.findMany).toHaveBeenCalledTimes(1);
    expect(database.curatorChange.count).toHaveBeenCalledTimes(1);
  });

  it("refreshes an existing date window when revision expires without data tag invalidation", async () => {
    const input = { scheduleStartDay: "2026-10-03", index: 0 };
    expect((await getCachedTimelineWindow(input)).entries[0]?.name).toBe(
      "Imported title",
    );
    await getCachedTimelineWindow(input);
    expect(database.event.findMany).toHaveBeenCalledTimes(1);
    expect(database.curatorChange.count).toHaveBeenCalledTimes(1);

    expireRevisionCache();
    database.event.findMany.mockResolvedValue([
      { ...event, curation: correction },
    ]);
    database.curatorChange.count.mockResolvedValue(1);
    const updated = await getCachedTimelineWindow(input);
    expect(updated.entries[0]).toMatchObject({
      name: "Corrected title",
      startsAt: correction.startsAt,
      endsAt: correction.endsAt,
    });
    expect(database.event.findMany).toHaveBeenCalledTimes(2);
    expect(database.curatorChange.count).toHaveBeenCalledTimes(2);
    expect(updated).not.toHaveProperty("curatorRevision");

    // A reset creates another audit entry, even though the override is inactive.
    expireRevisionCache();
    database.curatorChange.count.mockResolvedValue(2);
    database.event.findMany.mockResolvedValue([event]);
    expect((await getCachedTimelineWindow(input)).entries[0]?.name).toBe(
      "Imported title",
    );
  });

  it("also versions list and income caches", async () => {
    const input = { from, to };
    await getCachedTimelineList(input);
    await getCachedTimelineIncome(input);
    expireRevisionCache();
    database.curatorChange.count.mockResolvedValue(1);
    database.event.findMany.mockResolvedValue([
      { ...event, curation: correction },
    ]);
    expect((await getCachedTimelineList(input))[0]?.name).toBe(
      "Corrected title",
    );
    await getCachedTimelineIncome(input);
    expect(database.event.findMany).toHaveBeenCalledTimes(2);
    expect(database.rewardDefinition.findMany).toHaveBeenCalledTimes(2);
    expect(database.curatorChange.count).toHaveBeenCalledWith({
      where: {
        targetKind: { in: ["EVENT", "REWARD", "FAMILY", "BANNER"] },
        action: { not: "BIND_SOURCE_IDENTITY" },
      },
    });
  });

  it("does not silently serve stale data when the revision check fails", async () => {
    const input = { scheduleStartDay: "2026-10-03", index: 0 };
    await getCachedTimelineWindow(input);
    expireRevisionCache();
    database.curatorChange.count.mockRejectedValue(
      new Error("Revision unavailable"),
    );
    await expect(getCachedTimelineWindow(input)).rejects.toThrow(
      "Revision unavailable",
    );
  });

  it("refreshes cached family labels after a family audit entry", async () => {
    const input = { scheduleStartDay: "2026-10-03", index: 0 };
    const family = {
      id: "family",
      name: "Imported family",
      artworkUrl: null,
      artworkSourceUrl: null,
      artworkAlt: null,
      artworkReviewedAt: null,
      curation: null,
    };
    database.event.findMany.mockResolvedValue([{ ...event, family }]);
    expect(
      (await getCachedTimelineWindow(input)).entries[0]?.family?.name,
    ).toBe("Imported family");
    expireRevisionCache();
    database.curatorChange.count.mockResolvedValue(1);
    database.event.findMany.mockResolvedValue([
      {
        ...event,
        family: {
          ...family,
          curation: { active: true, name: "Global family" },
        },
      },
    ]);
    const refreshed = await getCachedTimelineWindow(input);
    expect(refreshed.entries[0]?.family?.name).toBe("Global family");
    expect(refreshed.entries[0]?.family).not.toHaveProperty("curation");
    expect(refreshed.entries[0]?.name).toBe("Imported title");
  });
});
