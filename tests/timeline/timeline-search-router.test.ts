import { beforeEach, describe, expect, it, vi } from "vitest";
const { database, cache } = vi.hoisted(() => ({
  database: {
    event: { findMany: vi.fn(), findUnique: vi.fn() },
    banner: { findMany: vi.fn(), findUnique: vi.fn() },
    servant: { findMany: vi.fn(), findUnique: vi.fn() },
    rewardDefinition: { findMany: vi.fn() },
    curatorChange: { count: vi.fn() },
  },
  cache: new Map<string, unknown>(),
}));
vi.mock("~/server/db", () => ({ db: database }));
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>, keys: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([keys, args]);
      if (!cache.has(key)) cache.set(key, await fn(...args));
      return cache.get(key);
    },
}));
import {
  decodeCachePayload,
  encodeCachePayload,
  timelineRouter,
} from "~/server/api/routers/timeline";
import { bannerRouter } from "~/server/api/routers/banner";
const today = new Date().toISOString().slice(0, 10);
const event = {
  id: "one",
  name: "Imported title",
  type: "MAIN_EVENT",
  status: "PROJECTED",
  startsAt: new Date(`${today}T12:00:00Z`),
  endsAt: null,
  startsAtPrecision: "EXACT",
  endsAtPrecision: null,
  family: null,
  updatedAt: new Date(),
  curation: null,
};
const lineupStartsAt = new Date(`${today}T15:00:00Z`);
const lineupEndsAt = new Date(`${today}T22:59:00Z`);
const caller = () =>
  timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
beforeEach(() => {
  vi.clearAllMocks();
  cache.clear();
  database.curatorChange.count.mockResolvedValue(0);
  database.event.findMany.mockResolvedValue([event]);
  database.servant.findMany.mockResolvedValue([
    { id: 2, name: "Gareth", className: "Lancer" },
  ]);
  database.banner.findMany.mockResolvedValue([
    {
      ...event,
      id: "banner",
      name: "Pickup summon",
      featured: [
        {
          servant: { id: 1, name: "Cú Chulainn", className: "Caster" },
        },
      ],
      summonLineups: [
        {
          id: "pickup",
          startsAt: lineupStartsAt,
          endsAt: lineupEndsAt,
          featured: [{ servantId: 1 }, { servantId: 2 }],
        },
      ],
    },
  ]);
});
describe("public timeline search", () => {
  it("resolves thumbnail URLs from catalogue fields in the existing joined query", async () => {
    const previousStorageUrl = process.env.IMAGE_STORAGE_URL;
    process.env.IMAGE_STORAGE_URL = "https://exampleproject.supabase.co";
    const thumbnailPath = `faces/1001000/${"a".repeat(64)}.webp`;
    try {
      database.banner.findMany.mockResolvedValue([
        {
          ...event,
          id: "banner",
          name: "Pickup summon",
          featured: [
            {
              servant: {
                id: 2,
                name: "Gareth",
                className: "Lancer",
                faceId: 1001000,
                thumbnailPath,
              },
            },
          ],
          summonLineups: [],
        },
      ]);
      const response = await caller().search({
        scheduleStartDay: today,
        query: "gareth",
      });
      expect(response.results[0]?.servants[0]).toEqual({
        id: 2,
        name: "Gareth",
        className: "Lancer",
        thumbnailUrl: `https://exampleproject.supabase.co/storage/v1/object/public/servant-thumbnails/${thumbnailPath}`,
      });
    } finally {
      if (previousStorageUrl === undefined)
        delete process.env.IMAGE_STORAGE_URL;
      else process.env.IMAGE_STORAGE_URL = previousStorageUrl;
    }
    expect(database.banner.findMany).toHaveBeenCalledTimes(1);
    expect(database.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          featured: expect.objectContaining({
            select: {
              servant: {
                select: {
                  id: true,
                  name: true,
                  className: true,
                  rarity: true,
                  faceId: true,
                  thumbnailPath: true,
                  atlasNaAvailable: true,
                  wikiUrl: true,
                },
              },
            },
          }) as unknown,
        }) as unknown,
      }),
    );
  });
  it("finds imported banner and lineup servants without exposing internal records", async () => {
    const response = await caller().search({
      scheduleStartDay: today,
      query: "gareth",
    });
    expect(response.results).toHaveLength(1);
    expect(response.results[0]?.servants).toHaveLength(2);
    expect(response.results[0]).toMatchObject({
      startsAt: lineupStartsAt,
      endsAt: lineupEndsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
    });
    expect(Object.keys(response.results[0]!).sort()).toEqual(
      [
        "key",
        "resultKey",
        "name",
        "kind",
        "startsAt",
        "endsAt",
        "startsAtPrecision",
        "endsAtPrecision",
        "status",
        "servants",
      ].sort(),
    );
    expect(database.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        relationLoadStrategy: "join",
        select: expect.objectContaining({
          summonLineups: expect.objectContaining({
            select: expect.objectContaining({
              featured: expect.objectContaining({
                select: { servantId: true },
              }) as unknown,
            }) as unknown,
          }) as unknown,
        }) as unknown,
      }),
    );
    for (const servant of response.results[0]!.servants) {
      expect(servant).toHaveProperty("thumbnailUrl");
      expect(servant).not.toHaveProperty("faceId");
      expect(servant).not.toHaveProperty("thumbnailPath");
    }
  });
  it("shares the full index across queries and refreshes curated changes", async () => {
    await caller().search({ scheduleStartDay: today, query: "imported" });
    await caller().search({ scheduleStartDay: today, query: "pickup" });
    expect(database.event.findMany).toHaveBeenCalledTimes(1);
    cache.delete(JSON.stringify([["curator-revision-v1"], []]));
    database.curatorChange.count.mockResolvedValue(1);
    database.event.findMany.mockResolvedValue([
      {
        ...event,
        curation: {
          active: true,
          name: "Global title",
          hidden: false,
          updatedAt: new Date(),
          ownedFields: ["name"],
        },
      },
    ]);
    const response = await caller().search({
      scheduleStartDay: today,
      query: "global title",
    });
    expect(response.results[0]?.name).toBe("Global title");
    expect(database.event.findMany).toHaveBeenCalledTimes(2);
  });
  it("excludes hidden events", async () => {
    database.event.findMany.mockResolvedValue([
      { ...event, curation: { active: true, hidden: true } },
    ]);
    expect(
      (await caller().search({ scheduleStartDay: today, query: "imported" }))
        .results,
    ).toEqual([]);
  });
  it("rejects invalid input with BAD_REQUEST before querying the index", async () => {
    await expect(
      caller().search({ scheduleStartDay: today, query: "a" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().search({ scheduleStartDay: "2000-01-01", query: "name" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().search({ scheduleStartDay: "2026-02-30", query: "name" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().search({ scheduleStartDay: today, query: "x".repeat(101) }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(database.event.findMany).not.toHaveBeenCalled();
  });

  it("caches public timeline.list calls and canonicalises reordered filter arrays", async () => {
    const from = new Date(`${today}T00:00:00Z`);
    const to = new Date(`${today}T23:59:59Z`);
    await caller().list({
      from,
      to,
      categories: ["SUMMONING_CAMPAIGN", "EVENT"],
      statuses: ["OFFICIAL", "PROJECTED"],
      sourceRegions: ["NA", "JP_PROJECTED"],
    });
    await caller().list({
      from,
      to,
      categories: ["EVENT", "SUMMONING_CAMPAIGN"],
      statuses: ["PROJECTED", "OFFICIAL"],
      sourceRegions: ["JP_PROJECTED", "NA"],
    });
    expect(database.event.findMany).toHaveBeenCalledTimes(1);
  });

  it("caches timeline.servants via shared catalogue, timeline.rewardChoices with reordered IDs, timeline.details, and banner.*", async () => {
    database.servant.findMany.mockResolvedValue([
      {
        id: 1,
        name: "Artoria",
        className: "Saber",
        rarity: 5,
        faceId: null,
        thumbnailPath: null,
        atlasNaAvailable: true,
      },
      {
        id: 2,
        name: "Gareth",
        className: "Lancer",
        rarity: 2,
        faceId: null,
        thumbnailPath: null,
        atlasNaAvailable: true,
      },
    ]);
    await caller().servants({ ids: [2, 1] });
    await caller().servants({ ids: [1] });
    expect(database.servant.findMany).toHaveBeenCalledTimes(1);

    database.rewardDefinition.findMany.mockResolvedValue([]);
    await caller().rewardChoices({ ids: ["r2", "r1"] });
    await caller().rewardChoices({ ids: ["r1", "r2"] });
    expect(database.rewardDefinition.findMany).toHaveBeenCalledTimes(1);

    database.banner.findUnique.mockResolvedValue({
      id: "hidden-banner",
      hidden: true,
      name: "Secret",
      startsAt: new Date(`${today}T00:00:00Z`),
      endsAt: null,
      startsAtPrecision: "EXACT",
      endsAtPrecision: null,
      status: "PROJECTED",
      sourceUrl: null,
      sourceRegion: "JP",
      updatedAt: new Date(),
      dateOverlay: null,
      family: null,
      featured: [],
      summonLineups: [],
    });
    await expect(
      caller().details({ kind: "BANNER", id: "hidden-banner" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller().details({ kind: "BANNER", id: "hidden-banner" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(database.banner.findUnique).toHaveBeenCalledTimes(1);

    const bCaller = bannerRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    const found = await bCaller.searchServants({ query: "art", limit: 5 });
    expect(found).toEqual([{ id: 1, name: "Artoria", className: "Saber" }]);
    // Reused the already-cached servant catalogue with zero extra DB calls.
    expect(database.servant.findMany).toHaveBeenCalledTimes(1);
  });

  it("round-trips Dates via encodeCachePayload/decodeCachePayload and compresses a ~3 MB fixture under 500 KB", () => {
    const startsAt = new Date("2027-01-04T04:00:00.000Z");
    const endsAt = new Date("2027-01-18T03:59:00.000Z");
    const fixture = Array.from({ length: 1_200 }, (_, index) => ({
      key: `banner:fixture-${index}`,
      name: `Foreigner Weekly Summoning Campaign ${index}: Aozaki Aoko / Mysterious Heroine XX`,
      kind: "BANNER" as const,
      startsAt,
      endsAt,
      startsAtPrecision: "EXACT" as const,
      endsAtPrecision: "EXACT" as const,
      status: "PROJECTED" as const,
      servants: Array.from({ length: 12 }, (_, servantIndex) => ({
        id: servantIndex + 1,
        name: `Featured Servant ${servantIndex + 1}`,
        className: "Foreigner",
        rarity: 5,
        atlasNaAvailable: true,
        thumbnailUrl: `https://static.atlasacademy.io/JP/Faces/f_${1001000 + servantIndex}.png`,
      })),
    }));

    const rawBytes = Buffer.byteLength(JSON.stringify(fixture), "utf8");
    expect(rawBytes).toBeGreaterThan(2_500_000);

    const encoded = encodeCachePayload(fixture);
    const compressedBytes = Buffer.byteLength(encoded, "utf8");
    expect(compressedBytes).toBeLessThan(500_000);

    const decoded = decodeCachePayload<typeof fixture>(encoded);
    expect(decoded).toHaveLength(fixture.length);
    expect(decoded[0]?.startsAt).toBeInstanceOf(Date);
    expect(decoded[0]?.startsAt.toISOString()).toBe(startsAt.toISOString());
    expect(decoded[0]?.endsAt?.toISOString()).toBe(endsAt.toISOString());
    expect(decoded[0]?.name).toBe(fixture[0]?.name);
  });
});
