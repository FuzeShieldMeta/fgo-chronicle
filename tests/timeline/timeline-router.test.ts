import { describe, expect, it, vi } from "vitest";

import { timelineRouter } from "~/server/api/routers/timeline";
import { bannerRouter } from "~/server/api/routers/banner";

function createDatabaseMock() {
  return {
    event: { findMany: vi.fn(), findUnique: vi.fn() },
    banner: { findMany: vi.fn(), findUnique: vi.fn() },
    rewardDefinition: { findMany: vi.fn() },
    servant: { findMany: vi.fn() },
  };
}

function createCaller(database: ReturnType<typeof createDatabaseMock>) {
  return timelineRouter.createCaller({
    db: database as never,
    headers: new Headers(),
    session: null,
  });
}

const shared = {
  startsAtPrecision: "EXACT" as const,
  endsAt: new Date("2026-09-20T03:59:59Z"),
  endsAtPrecision: "EXACT" as const,
  status: "OFFICIAL" as const,
  sourceUrl: "https://example.com/source",
  sourceRegion: "NA",
  updatedAt: new Date("2026-08-31T00:00:00Z"),
  family: null,
};

describe("timelineRouter.servants", () => {
  it("does not expose database error details", async () => {
    const database = createDatabaseMock();
    database.servant.findMany.mockRejectedValue(
      new Error("private database connection details"),
    );
    await expect(
      createCaller(database).servants({ ids: [1] }),
    ).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
      message: "Servant details could not load.",
    });
  });
  it("looks up public metadata directly by servant ID, independently of campaigns", async () => {
    const database = createDatabaseMock();
    database.servant.findMany.mockResolvedValue([
      {
        id: 1,
        name: "Target",
        rarity: 5,
        className: "Caster",
        faceId: 100100,
        thumbnailPath: null,
        atlasNaAvailable: true,
      },
    ]);
    const result = await createCaller(database).servants({ ids: [1, 1] });
    expect(database.servant.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: [1] } },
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
      orderBy: { id: "asc" },
    });
    expect(result[0]).toMatchObject({
      id: 1,
      className: "Caster",
      atlasNaAvailable: true,
    });
    expect(result[0]).not.toHaveProperty("faceId");
    expect(result[0]).not.toHaveProperty("thumbnailPath");
    expect(database.banner.findMany).not.toHaveBeenCalled();
  });
  it.each(
    [
      [],
      [0],
      [-1],
      [1.5],
      [Number.MAX_SAFE_INTEGER + 1],
      Array.from({ length: 101 }, (_, index) => index + 1),
    ].map((ids) => ({ ids })),
  )("rejects invalid or oversized servant lookup", async ({ ids }) => {
    const database = createDatabaseMock();
    await expect(
      createCaller(database).servants({ ids }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(database.servant.findMany).not.toHaveBeenCalled();
  });
});

describe("timelineRouter.rewardChoices", () => {
  const reward = {
    id: "reward",
    itemType: "SAINT_QUARTZ",
    amount: 3,
    expectedAt: null,
    nature: "CONDITIONAL",
    eligibility: null,
    defaultIncluded: false,
    reviewedAt: null,
    rewardSource: {
      id: "source",
      name: "Optional quest",
      type: "QUEST_CLEAR",
      status: "PROJECTED",
      evidenceUrl: "https://example.com",
      event: null,
    },
  };
  it("returns narrow public metadata for undated choices, deduplicating IDs", async () => {
    const database = createDatabaseMock();
    database.rewardDefinition.findMany.mockResolvedValue([reward]);
    const result = await createCaller(database).rewardChoices({
      ids: ["reward", "reward"],
    });
    expect(database.rewardDefinition.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        relationLoadStrategy: "join",
        where: { id: { in: ["reward"] } },
      }),
    );
    expect(result).toEqual([
      {
        id: "reward",
        name: "Optional quest",
        itemType: "SAINT_QUARTZ",
        amount: 3,
        expectedAt: null,
        expectedAtPrecision: "EXACT",
        event: null,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("curation");
    expect(JSON.stringify(result)).not.toContain("reviewedAt");
  });
  it("omits hidden events and uses effective public names and dates", async () => {
    const database = createDatabaseMock();
    const event = {
      ...shared,
      id: "event",
      name: "Imported",
      startsAt: new Date("2026-10-16T00:00:00Z"),
      curation: {
        active: true,
        hidden: true,
        ownedFields: ["hidden"],
        updatedAt: shared.updatedAt,
      },
    };
    database.rewardDefinition.findMany.mockResolvedValue([
      { ...reward, rewardSource: { ...reward.rewardSource, event } },
    ]);
    expect(
      await createCaller(database).rewardChoices({ ids: ["reward"] }),
    ).toEqual([]);
    database.rewardDefinition.findMany.mockResolvedValue([
      {
        ...reward,
        rewardSource: {
          ...reward.rewardSource,
          event: {
            ...event,
            curation: {
              ...event.curation,
              hidden: false,
              name: "Curated",
              ownedFields: ["name"],
            },
          },
        },
      },
    ]);
    expect(
      (await createCaller(database).rewardChoices({ ids: ["reward"] }))[0]
        ?.event,
    ).toEqual({
      key: "event:event",
      name: "Curated",
      startsAt: event.startsAt,
      startsAtPrecision: "EXACT",
    });
  });
  it.each(
    [
      [],
      Array.from({ length: 101 }, (_, i) => String(i)),
      ["x".repeat(201)],
      [""],
    ].map((ids) => ({ ids })),
  )("rejects invalid bounded lookup input", async ({ ids }) => {
    const database = createDatabaseMock();
    await expect(
      createCaller(database).rewardChoices({ ids }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(database.rewardDefinition.findMany).not.toHaveBeenCalled();
  });
});

describe("timelineRouter.list", () => {
  it("returns one ordered, discriminated public schedule", async () => {
    const database = createDatabaseMock();
    database.event.findMany.mockResolvedValue([
      {
        ...shared,
        id: "login",
        name: "Campaign login bonus",
        type: "LOGIN_BONUS",
        startsAt: new Date("2026-09-01T04:00:00Z"),
      },
      {
        ...shared,
        id: "event",
        name: "Main event",
        type: "MAIN_EVENT",
        startsAt: new Date("2026-09-01T04:00:00Z"),
      },
    ]);
    database.banner.findMany.mockResolvedValue([
      {
        ...shared,
        id: "banner",
        name: "Pickup summon",
        startsAt: new Date("2026-09-02T00:00:00Z"),
        startsAtPrecision: "DATE_ONLY",
        endsAtPrecision: "DATE_ONLY",
      },
    ]);

    const result = await createCaller(database).list({
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2026-09-30T23:59:59Z"),
    });

    expect(result.map(({ key, category }) => ({ key, category }))).toEqual([
      { key: "event:event", category: "EVENT" },
      { key: "event:login", category: "INCOME_SOURCE" },
      { key: "banner:banner", category: "SUMMONING_CAMPAIGN" },
    ]);
    expect(result[0]).toMatchObject({
      kind: "EVENT",
      confidence: null,
    });
    expect(result[2]).toMatchObject({
      kind: "BANNER",
      startsAtPrecision: "DATE_ONLY",
    });
  });

  it("queries intervals that overlap the requested range", async () => {
    const database = createDatabaseMock();
    database.event.findMany.mockResolvedValue([]);
    database.banner.findMany.mockResolvedValue([]);
    const from = new Date("2026-09-01T00:00:00Z");
    const to = new Date("2026-09-30T23:59:59Z");

    await createCaller(database).list({ from, to });

    const expectedWhere = {
      startsAt: { lte: to },
      OR: [
        { endsAt: { gte: from } },
        { endsAt: null, startsAt: { gte: from } },
      ],
    };
    expect(database.event.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            expectedWhere,
            { globalBaseline: { is: expectedWhere } },
            { dateOverlay: { is: expectedWhere } },
            {
              curation: {
                is: {
                  active: true,
                  ...expectedWhere,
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
          ],
        },
      }),
    );
    expect(database.banner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          hidden: false,
          OR: [expectedWhere, { dateOverlay: { is: expectedWhere } }],
        },
      }),
    );
  });

  it("applies status and source-region filters to both schedule types", async () => {
    const database = createDatabaseMock();
    database.event.findMany.mockResolvedValue([]);
    database.banner.findMany.mockResolvedValue([]);

    await createCaller(database).list({
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2028-09-01T00:00:00Z"),
      statuses: ["OFFICIAL", "CURATED"],
      sourceRegions: ["NA"],
    });

    for (const query of [database.event.findMany, database.banner.findMany]) {
      const firstArgument: unknown = query.mock.calls[0]?.[0];
      expect(firstArgument).toHaveProperty("where.AND.OR");
      const filters = (firstArgument as { where: { AND: { OR: unknown[] } } })
        .where.AND.OR;
      expect(filters).toContainEqual({ sourceRegion: { in: ["NA"] } });
    }
    expect(database.banner.findMany.mock.calls[0]?.[0]).not.toHaveProperty(
      "where.status",
    );
  });

  it("queries only income-source event types when that category is selected", async () => {
    const database = createDatabaseMock();
    database.event.findMany.mockResolvedValue([]);

    await createCaller(database).list({
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2028-09-01T00:00:00Z"),
      categories: ["INCOME_SOURCE"],
    });

    const eventQuery: unknown = database.event.findMany.mock.calls[0]?.[0];
    expect(eventQuery).toMatchObject({
      where: {
        type: {
          in: ["LOGIN_BONUS", "EVENT_SHOP", "LIMITED_MISSION", "MAINTENANCE"],
        },
      },
    });
    expect(database.banner.findMany).not.toHaveBeenCalled();
  });

  it("uses a Servant filter only for summoning campaigns", async () => {
    const database = createDatabaseMock();
    database.banner.findMany.mockResolvedValue([]);

    await createCaller(database).list({
      from: new Date("2026-09-01T00:00:00Z"),
      to: new Date("2028-09-01T00:00:00Z"),
      servantId: 2,
    });

    expect(database.event.findMany).not.toHaveBeenCalled();
    const bannerQuery: unknown = database.banner.findMany.mock.calls[0]?.[0];
    expect(bannerQuery).toMatchObject({
      where: { featured: { some: { servantId: 2 } } },
    });
  });

  it.each([
    {
      from: new Date("2026-09-02T00:00:00Z"),
      to: new Date("2026-09-01T00:00:00Z"),
    },
    {
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2030-01-02T00:00:00Z"),
    },
  ])("rejects an invalid range", async ({ from, to }) => {
    await expect(
      createCaller(createDatabaseMock()).list({ from, to }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("timelineRouter.income", () => {
  it("returns dated reward contributions inside the requested range", async () => {
    const database = createDatabaseMock();
    const expectedAt = new Date("2026-09-07T04:00:00Z");
    database.rewardDefinition.findMany.mockResolvedValue([
      {
        id: "reward",
        itemType: "SAINT_QUARTZ",
        amount: 10,
        expectedAt,
        nature: "CONDITIONAL",
        eligibility: "Log in on all seven days.",
        defaultIncluded: true,
        reviewedAt: null,
        rewardSource: {
          id: "source",
          name: "Seven-day login bonus",
          type: "LOGIN_BONUS",
          status: "PROJECTED",
          evidenceUrl: "https://example.com/login",
          event: { id: "event", name: "Campaign login bonus" },
        },
      },
    ]);

    const from = new Date("2026-09-01T00:00:00Z");
    const to = new Date("2026-09-30T23:59:59Z");
    const result = await createCaller(database).income({ from, to });

    const paddedFrom = new Date(from.getTime() - 60 * 24 * 60 * 60 * 1000);
    const paddedTo = new Date(to.getTime() + 60 * 24 * 60 * 60 * 1000);
    expect(database.rewardDefinition.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { expectedAt: { gte: from, lte: to } },
            { dateOverlay: { is: { expectedAt: { gte: from, lte: to } } } },
            { globalBaseline: { is: { expectedAt: { gte: from, lte: to } } } },
            {
              curation: {
                is: {
                  active: true,
                  expectedAt: { gte: from, lte: to },
                },
              },
            },
            {
              rewardSource: {
                event: {
                  curation: {
                    is: {
                      active: true,
                      shiftRewardDates: true,
                      startsAt: { lte: paddedTo },
                      OR: [
                        { endsAt: { gte: paddedFrom } },
                        { endsAt: null, startsAt: { gte: paddedFrom } },
                      ],
                    },
                  },
                },
              },
            },
          ],
        },
      }),
    );
    expect(result).toEqual([
      expect.objectContaining({
        id: "reward",
        itemType: "SAINT_QUARTZ",
        amount: 10,
        expectedAt,
      }),
    ]);
  });

  it("rejects an invalid income range", async () => {
    await expect(
      createCaller(createDatabaseMock()).income({
        from: new Date("2026-09-02T00:00:00Z"),
        to: new Date("2026-09-01T00:00:00Z"),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("timelineRouter.details", () => {
  it("returns featured Servants for a summoning campaign", async () => {
    const database = createDatabaseMock();
    database.banner.findUnique.mockResolvedValue({
      ...shared,
      id: "banner",
      name: "Pickup summon",
      startsAt: new Date("2026-09-02T00:00:00Z"),
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      featured: [
        {
          soloRateUp: false,
          servant: {
            id: 2,
            name: "Mash Kyrielight",
            className: "Shielder",
            rarity: 3,
          },
        },
      ],
      summonLineups: [
        {
          id: "lineup",
          sourceKey: "official:lineup",
          name: "Daily Pickup",
          startsAt: new Date("2026-09-02T04:00:00Z"),
          endsAt: new Date("2026-09-03T03:59:59Z"),
          evidenceUrl: "https://example.com/summon/rotation-1",
          sourceRegion: "NA",
          lastVerifiedAt: new Date("2026-09-01T00:00:00Z"),
          featured: [
            {
              soloRateUp: true,
              servant: {
                id: 2,
                name: "Mash Kyrielight",
                className: "Shielder",
                rarity: 3,
              },
            },
          ],
        },
      ],
    });

    const result = await createCaller(database).details({
      kind: "BANNER",
      id: "banner",
    });

    expect(result).toMatchObject({
      key: "banner:banner",
      kind: "BANNER",
      category: "SUMMONING_CAMPAIGN",
      confidence: null,
      sourceLastCheckedAt: null,
      featured: [
        {
          soloRateUp: false,
          servant: { id: 2, name: "Mash Kyrielight", rarity: 3 },
        },
      ],
      summonLineups: [
        {
          sourceKey: "official:lineup",
          featured: [
            {
              soloRateUp: true,
              servant: { id: 2, rarity: 3 },
            },
          ],
        },
      ],
    });
    expect(database.banner.findUnique).toHaveBeenCalledOnce();
  });

  it("returns rewards, evidence, and related family entries for an event", async () => {
    const database = createDatabaseMock();
    database.event.findUnique.mockResolvedValue({
      ...shared,
      id: "login",
      name: "Campaign login bonus",
      type: "LOGIN_BONUS",
      startsAt: new Date("2026-09-01T04:00:00Z"),
      rewardSources: [
        {
          id: "reward-source",
          name: "Seven-day login bonus",
          type: "LOGIN_BONUS",
          status: "OFFICIAL",
          evidenceUrl: "https://example.com/login-bonus",
          lastVerifiedAt: new Date("2026-08-31T00:00:00Z"),
          updatedAt: new Date("2026-08-31T00:00:00Z"),
          rewards: [
            {
              id: "reward",
              itemType: "SAINT_QUARTZ",
              amount: 10,
              expectedAt: new Date("2026-09-07T04:00:00Z"),
              nature: "CONDITIONAL",
              eligibility: "Log in on all seven days.",
              defaultIncluded: true,
            },
          ],
        },
      ],
      family: {
        id: "family",
        name: "Campaign family",
        artworkUrl: "https://example.com/art.webp",
        artworkSourceUrl: "https://example.com/art-source",
        artworkAlt: "Campaign artwork",
        artworkReviewedAt: new Date("2026-08-31T00:00:00Z"),
        events: [
          {
            ...shared,
            id: "main-event",
            name: "Main event",
            type: "MAIN_EVENT",
            startsAt: new Date("2026-09-08T04:00:00Z"),
          },
        ],
        banners: [],
      },
    });

    const result = await createCaller(database).details({
      kind: "EVENT",
      id: "login",
    });

    expect(result).toMatchObject({
      key: "event:login",
      kind: "EVENT",
      category: "INCOME_SOURCE",
      rewardDataStatus: "AVAILABLE",
      rewardSources: [
        {
          evidenceUrl: "https://example.com/login-bonus",
          rewards: [
            {
              itemType: "SAINT_QUARTZ",
              amount: 10,
              nature: "CONDITIONAL",
            },
          ],
        },
      ],
      family: { id: "family", artworkAlt: "Campaign artwork" },
      relatedEntries: [{ key: "event:main-event", category: "EVENT" }],
    });
  });

  it("does not treat missing reward data as a confirmed zero", async () => {
    const database = createDatabaseMock();
    database.event.findUnique.mockResolvedValue({
      ...shared,
      id: "event",
      name: "Main event",
      type: "MAIN_EVENT",
      startsAt: new Date("2026-09-01T04:00:00Z"),
      rewardSources: [],
    });

    await expect(
      createCaller(database).details({ kind: "EVENT", id: "event" }),
    ).resolves.toMatchObject({ rewardDataStatus: "UNKNOWN" });
  });

  it("omits rewards suppressed to zero via RewardCuration from details", async () => {
    const database = createDatabaseMock();
    database.event.findUnique.mockResolvedValue({
      ...shared,
      id: "anni",
      name: "11th Anniversary",
      type: "CAMPAIGN",
      startsAt: new Date("2028-07-04T04:00:00Z"),
      rewardSources: [
        {
          id: "dup-source",
          name: "Duplicate JP mission",
          type: "LIMITED_MISSION",
          status: "PROJECTED",
          evidenceUrl: "https://example.com/dup",
          lastVerifiedAt: null,
          updatedAt: new Date("2028-07-04T00:00:00Z"),
          rewards: [
            {
              id: "dup-reward",
              itemType: "SAINT_QUARTZ",
              amount: 10,
              expectedAt: new Date("2028-07-15T03:59:00Z"),
              nature: "CONDITIONAL",
              eligibility: "Duplicate",
              defaultIncluded: true,
              reviewedAt: null,
              curation: {
                active: true,
                ownedFields: ["amount", "expectedAt", "defaultIncluded"],
                itemType: "SAINT_QUARTZ",
                amount: 0,
                expectedAt: null,
                nature: "CONDITIONAL",
                eligibility: "Duplicate",
                defaultIncluded: false,
              },
            },
          ],
        },
        {
          id: "kept-source",
          name: "Login bonus",
          type: "LOGIN_BONUS",
          status: "PROJECTED",
          evidenceUrl: "https://example.com/login",
          lastVerifiedAt: null,
          updatedAt: new Date("2028-07-04T00:00:00Z"),
          rewards: [
            {
              id: "kept-reward",
              itemType: "SAINT_QUARTZ",
              amount: 30,
              expectedAt: new Date("2028-07-04T04:00:00Z"),
              nature: "DETERMINISTIC",
              eligibility: null,
              defaultIncluded: true,
              reviewedAt: null,
            },
          ],
        },
      ],
    });

    const result = await createCaller(database).details({
      kind: "EVENT",
      id: "anni",
    });

    expect(result).toMatchObject({
      rewardDataStatus: "AVAILABLE",
      rewardSources: [
        {
          id: "kept-source",
          rewards: [{ id: "kept-reward", amount: 30 }],
        },
      ],
    });
  });

  it("reports an unknown typed entry", async () => {
    const database = createDatabaseMock();
    database.event.findUnique.mockResolvedValue(null);

    await expect(
      createCaller(database).details({ kind: "EVENT", id: "missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(database.banner.findUnique).not.toHaveBeenCalled();
  });

  it("rejects hidden banners with NOT_FOUND on timeline.details and banner.byId", async () => {
    const database = createDatabaseMock();
    database.banner.findUnique.mockResolvedValue({
      ...shared,
      id: "hidden-banner",
      name: "Hidden Banner",
      startsAt: new Date("2026-09-10T04:00:00Z"),
      hidden: true,
      featured: [],
      summonLineups: [],
    });

    await expect(
      createCaller(database).details({ kind: "BANNER", id: "hidden-banner" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const bannerCaller = bannerRouter.createCaller({
      db: database as never,
      headers: new Headers(),
      session: null,
    });
    await expect(
      bannerCaller.byId({ id: "hidden-banner" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("shifts planLineups when a banner has a dateOverlay and expands publisher lineups when unoverlaid", async () => {
    const database = createDatabaseMock();
    database.event.findMany.mockResolvedValue([]);
    const shiftedStart = new Date("2026-09-15T04:00:00Z");
    const shiftedEnd = new Date("2026-09-22T03:59:00Z");
    const bannerRow = {
      ...shared,
      id: "overlay-banner",
      name: "Campaign Pickup",
      sourceUrl: "https://news.fate-go.jp/2026/overlay/",
      startsAt: new Date("2026-09-10T04:00:00Z"),
      endsAt: new Date("2026-09-17T03:59:00Z"),
      format: "STANDARD" as const,
      dateOverlay: {
        startsAt: shiftedStart,
        endsAt: shiftedEnd,
        startsAtPrecision: "EXACT" as const,
        endsAtPrecision: "EXACT" as const,
        startStatus: "OFFICIAL" as const,
        endStatus: "OFFICIAL" as const,
        sourceUrl: "https://example.com/overlay",
        retrievedAt: new Date("2026-09-01T00:00:00Z"),
        updatedAt: new Date("2026-09-01T00:00:00Z"),
      },
      featured: [],
      sourcePublication: {
        sourceKey: "publisher:JP:pickup:overlay",
        ownedFields: ["STARTS_AT", "ENDS_AT", "LINEUPS"],
        articleContentHash: "hash",
      },
      sourceIdentities: [
        {
          sourceKey: "publisher:JP:pickup:overlay",
          sourceUrl: "https://news.fate-go.jp/2026/overlay/",
          articleContentHash: "hash",
          campaignKey: "campaign:overlay",
          aggregate: false,
          campaign: { name: "Overlay Campaign" },
        },
      ],
      _count: { summonLineups: 1 },
      summonLineups: [
        {
          id: "lineup-1",
          sourceKey: "publisher:JP:pickup:overlay:window:1",
          name: "Lineup 1",
          groupTag: null,
          slotIndex: null,
          sortOrder: 0,
          startsAt: new Date("2026-09-10T04:00:00Z"),
          endsAt: new Date("2026-09-17T03:59:00Z"),
          featured: [],
        },
      ],
    };
    database.banner.findMany.mockResolvedValue([bannerRow]);

    const entries = await createCaller(database).list({
      from: new Date("2026-09-18T00:00:00Z"),
      to: new Date("2026-09-25T00:00:00Z"),
      categories: ["SUMMONING_CAMPAIGN"],
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      key: "banner:overlay-banner",
      startsAt: shiftedStart,
      endsAt: shiftedEnd,
      planLineups: [
        {
          sourceKey: "publisher:JP:pickup:overlay:window:1",
          startsAt: shiftedStart,
          endsAt: shiftedEnd,
          servantIds: [],
        },
      ],
    });
  });
});
