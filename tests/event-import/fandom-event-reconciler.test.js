import { describe, expect, it, vi } from "vitest";

import {
  reconcileProjectedFandomEvents,
  selectPublishableFandomDataset,
} from "../../scripts/lib/fandom-event-reconciler.mjs";

import { preferAtlasMasterMissions } from "../../scripts/lib/master-mission-precedence.mjs";
import { IMPORT_WRITE_LIMITS } from "../../src/shared/import-write-config.mjs";

const asOf = new Date("2026-09-06T00:00:00.000Z");

/** @param {string} sourceKey */
function source(sourceKey) {
  return {
    sourceKey,
    type: "WIKI",
    region: "JP",
    url: "https://fategrandorder.fandom.com/wiki/Test",
    retrievedAt: "2026-09-06T01:00:00.000Z",
    contentHash: "sha256:test",
  };
}

/** @param {string} sourceKey @param {string} evidenceSourceKey @param {string} [familySourceKey] */
function event(
  sourceKey,
  evidenceSourceKey,
  familySourceKey = `${sourceKey}:family`,
) {
  return {
    sourceKey,
    familySourceKey,
    evidenceSourceKey,
    name: "Trinity Metatronius Chapter Release",
    type: "QUEST_RELEASE",
    startsAt: "2027-04-30T11:00:00.000Z",
    startsAtPrecision: "DATE_ONLY",
    endsAt: "2027-04-30T11:00:00.000Z",
    endsAtPrecision: "DATE_ONLY",
    status: "PROJECTED",
    sourceUrl:
      "https://fategrandorder.fandom.com/wiki/Trinity_Metatronius_Chapter_Release",
    sourceRegion: "JP",
    sourceStartsAt: "2025-04-30T11:00:00.000Z",
    sourceEndsAt: "2025-04-30T11:00:00.000Z",
    projectionMethod: "TWO_CALENDAR_YEARS",
    lastSyncedAt: "2026-09-06T01:00:00.000Z",
    sourceContentHash: "sha256:test",
  };
}

/** @param {string} sourceKey */
function family(sourceKey) {
  return {
    sourceKey,
    name: "Trinity Metatronius Chapter Release",
    artworkUrl: null,
    artworkSourceUrl: "https://fategrandorder.fandom.com/wiki/Test",
    artworkAlt: "Trinity Metatronius campaign artwork",
    artworkReviewedAt: null,
  };
}

function dataset() {
  const evidenceSourceKey = "fandom:JP:page:665362";
  const eventSourceKey = `${evidenceSourceKey}:projection:NA`;
  const familySourceKey = `${eventSourceKey}:family`;
  const listEvidenceSourceKey = "fandom:JP:page:1";
  const listEventSourceKey =
    "fandom:JP:list-entry:missing-detail:2025-05-01:projection:NA";
  const rewardSourceKey = `${evidenceSourceKey}:limited-master-missions:1:projection:NA`;
  return {
    schemaVersion: 1,
    generatedAt: "2026-09-06T01:00:00.000Z",
    review: {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: "Automated extraction",
    },
    sources: [source(evidenceSourceKey), source(listEvidenceSourceKey)],
    families: [family(familySourceKey), family(`${listEventSourceKey}:family`)],
    events: [
      event(eventSourceKey, evidenceSourceKey, familySourceKey),
      {
        ...event(
          listEventSourceKey,
          listEvidenceSourceKey,
          `${listEventSourceKey}:family`,
        ),
        name: "Missing detail page",
      },
    ],
    rewardSources: [
      {
        sourceKey: rewardSourceKey,
        eventSourceKey,
        externalEventSourceKey: null,
        evidenceSourceKey,
        name: "Limited Master Missions: Clear Ordeal Call IV",
        type: "MASTER_MISSION",
        status: "PROJECTED",
        evidenceUrl: "https://fategrandorder.fandom.com/wiki/Test",
        lastVerifiedAt: null,
        rewards: [
          {
            sourceKey: `${rewardSourceKey}:saint_quartz`,
            itemType: "SAINT_QUARTZ",
            amount: 10,
            expectedAt: "2027-05-31T14:59:00.000Z",
            dateBasis: "UNKNOWN",
            nature: "CONDITIONAL",
            eligibility: "Clear Ordeal Call IV",
            defaultIncluded: true,
            reviewedAt: null,
          },
        ],
      },
    ],
    issues: [
      {
        sourceKey: `${evidenceSourceKey}:header-date-review`,
        severity: "WARNING",
        message: "The chapter release has no explicit end time.",
      },
      {
        sourceKey: `${listEventSourceKey}:missing-detail-page`,
        severity: "WARNING",
        message: "The detail page is unavailable.",
      },
    ],
  };
}

function database() {
  const transaction = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([{ acquired: true }]),
    eventFamily: {
      upsert: vi.fn().mockResolvedValue({ id: "family-1" }),
    },
    event: {
      upsert: vi.fn().mockResolvedValue({ id: "event-1" }),
      update: vi.fn().mockResolvedValue({ id: "event-1" }),
      delete: vi.fn().mockResolvedValue({ id: "event-1" }),
    },
    rewardSource: {
      upsert: vi.fn().mockResolvedValue({ id: "reward-source-1" }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    rewardDefinition: {
      upsert: vi.fn().mockResolvedValue({ id: "reward-1" }),
      update: vi.fn().mockResolvedValue({ id: "reward-1" }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    syncRun: {
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
  };
  const db = {
    event: { findMany: vi.fn().mockResolvedValue([]) },
    syncRun: {
      create: vi.fn().mockResolvedValue({ id: "sync-1" }),
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
    $transaction: vi.fn(async (callback) => callback(transaction)),
  };
  return { db, transaction };
}

describe("Fandom projected-event publication", () => {
  it("publishes a detail-backed chapter release while holding list-only entries", () => {
    const selected = selectPublishableFandomDataset(dataset());

    expect(selected.dataset.events.map(({ name }) => name)).toEqual([
      "Trinity Metatronius Chapter Release",
    ]);
    expect(selected.dataset.rewardSources).toHaveLength(1);
    expect(selected.heldEvents).toEqual([
      expect.objectContaining({
        name: "Missing detail page",
        reason: "MISSING_DETAIL_PAGE",
      }),
    ]);
  });

  it("writes unreviewed extracted rewards without approving the source dataset", async () => {
    const { db, transaction } = database();

    const report = await reconcileProjectedFandomEvents(db, dataset(), {
      asOf,
      maxUpdates: 25,
    });

    expect(report).toMatchObject({ inserted: 1, heldEvents: 1, dryRun: false });
    expect(transaction.event.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          name: "Trinity Metatronius Chapter Release",
        }),
      }),
    );
    expect(transaction.rewardDefinition.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ reviewedAt: null }),
      }),
    );
  });

  it("does not write during a dry run", async () => {
    const { db } = database();

    await expect(
      reconcileProjectedFandomEvents(db, dataset(), {
        asOf,
        maxUpdates: 25,
        dryRun: true,
      }),
    ).resolves.toMatchObject({ inserted: 1, dryRun: true });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.syncRun.create).not.toHaveBeenCalled();
  });

  it("adds a missing reward to a frozen future event without changing its schedule", async () => {
    const input = dataset();
    const candidate = input.events[0];
    if (!candidate) throw new Error("The test dataset has no event.");
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([
      {
        ...candidate,
        id: "existing-event",
        startsAt: new Date(candidate.startsAt),
        endsAt: new Date(candidate.endsAt),
        sourceStartsAt: new Date(candidate.sourceStartsAt),
        sourceEndsAt: new Date(candidate.sourceEndsAt),
        family: { ...input.families[0], artworkReviewedAt: null },
        rewardSources: [],
      },
    ]);

    await reconcileProjectedFandomEvents(db, input, { asOf, maxUpdates: 25 });

    expect(transaction.event.upsert).not.toHaveBeenCalled();
    expect(transaction.event.update).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ amount: 10 }),
        update: expect.objectContaining({ amount: 10 }),
      }),
    );
  });

  it.each(["UNKNOWN", "EVENT_END"])(
    "preserves reviewed values on a frozen event while importing %s metadata",
    async (dateBasis) => {
      const input = dataset();
      const candidate = input.events[0];
      const rewardSource = input.rewardSources[0];
      if (!candidate || !rewardSource) {
        throw new Error("The test dataset is incomplete.");
      }
      const reward = rewardSource.rewards[0];
      if (!reward) throw new Error("The test reward source is empty.");
      reward.dateBasis = dateBasis;
      const { db, transaction } = database();
      db.event.findMany.mockResolvedValue([
        {
          ...candidate,
          id: "existing-event",
          startsAt: new Date(candidate.startsAt),
          endsAt: new Date(candidate.endsAt),
          sourceStartsAt: new Date(candidate.sourceStartsAt),
          sourceEndsAt: new Date(candidate.sourceEndsAt),
          family: { ...input.families[0], artworkReviewedAt: null },
          rewardSources: [
            {
              ...rewardSource,
              rewards: [
                {
                  ...reward,
                  dateBasis: "UNKNOWN",
                  amount: 99,
                  reviewedAt: new Date("2026-09-01T00:00:00.000Z"),
                },
              ],
            },
          ],
        },
      ]);

      const report = await reconcileProjectedFandomEvents(db, input, {
        asOf,
        maxUpdates: 25,
      });
      expect(report.rewardChangeBreakdown).toEqual({
        dateBasisOnly: dateBasis === "EVENT_END" ? 1 : 0,
        rewardUpdates: 0,
        newRewards: 0,
        sourceUpdates: 0,
        removedRecords: 0,
      });
      expect(
        Object.values(report.rewardChangeBreakdown).reduce(
          (total, count) => total + count,
          0,
        ),
      ).toBe(report.rewardChanges);

      if (dateBasis === "EVENT_END") {
        expect(
          transaction.rewardDefinition.updateMany,
        ).toHaveBeenCalledExactlyOnceWith({
          where: {
            OR: [
              {
                sourceKey: reward.sourceKey,
                rewardSource: {
                  sourceKey: rewardSource.sourceKey,
                  status: { notIn: ["CURATED", "OFFICIAL"] },
                },
              },
            ],
            dateBasis: { not: "EVENT_END" },
          },
          data: { dateBasis: "EVENT_END" },
        });
      } else {
        expect(transaction.rewardDefinition.update).not.toHaveBeenCalled();
        expect(transaction.rewardSource.upsert).not.toHaveBeenCalled();
      }
      expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
    },
  );

  it("skips unchanged mutable rewards and batches metadata edits", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired) throw new Error("Missing fixture records.");
    candidate.sourceEndsAt = asOf.toISOString();
    const first = desired.rewards[0];
    if (!first) throw new Error("Missing fixture reward.");
    desired.rewards = Array.from({ length: 10 }, (_, index) => ({
      ...first,
      sourceKey: `${first.sourceKey}:${index}`,
      dateBasis: index === 9 ? "UNKNOWN" : "EVENT_END",
    }));
    const existing = {
      ...candidate,
      id: "event-1",
      rewardSources: [
        {
          ...desired,
          id: "reward-source-1",
          rewards: desired.rewards.map((reward) => ({
            ...reward,
            dateBasis: "UNKNOWN",
          })),
        },
      ],
    };
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([existing]);
    await reconcileProjectedFandomEvents(db, input, { asOf, maxUpdates: 25 });
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.update).not.toHaveBeenCalled();
    expect(transaction.rewardSource.upsert).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.updateMany).toHaveBeenCalledOnce();
    expect(
      transaction.rewardDefinition.updateMany.mock.calls[0]?.[0].where.OR,
    ).toHaveLength(9);
  });

  it("bounds metadata batches and keeps different date bases separate", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired || !desired.rewards[0])
      throw new Error("Missing fixture records.");
    const first = desired.rewards[0];
    desired.rewards = Array.from(
      { length: IMPORT_WRITE_LIMITS.rewardMetadataBatchSize + 2 },
      (_, index) => ({
        ...first,
        sourceKey: `${first.sourceKey}:${index}`,
        dateBasis: index === 0 ? "START_RELATIVE" : "EVENT_END",
      }),
    );
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([
      {
        ...candidate,
        id: "event-1",
        rewardSources: [
          {
            ...desired,
            id: "reward-source-1",
            rewards: desired.rewards.map((reward) => ({
              ...reward,
              dateBasis: "UNKNOWN",
            })),
          },
        ],
      },
    ]);
    await reconcileProjectedFandomEvents(db, input, {
      asOf,
      maxRewardChanges: desired.rewards.length,
    });
    expect(transaction.rewardDefinition.updateMany).toHaveBeenCalledTimes(3);
    expect(
      transaction.rewardDefinition.updateMany.mock.calls.map(([call]) => [
        call.data.dateBasis,
        call.where.OR.length,
      ]),
    ).toEqual([
      ["START_RELATIVE", 1],
      ["EVENT_END", IMPORT_WRITE_LIMITS.rewardMetadataBatchSize],
      ["EVENT_END", 1],
    ]);
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
  });

  it("keeps a content edit out of the metadata-only batch", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired || !desired.rewards[0])
      throw new Error("Missing fixture records.");
    candidate.sourceEndsAt = asOf.toISOString();
    desired.rewards[0].dateBasis = "EVENT_END";
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([
      {
        ...candidate,
        id: "event-1",
        rewardSources: [
          {
            ...desired,
            id: "reward-source-1",
            rewards: [
              { ...desired.rewards[0], amount: 99, dateBasis: "UNKNOWN" },
            ],
          },
        ],
      },
    ]);
    await reconcileProjectedFandomEvents(db, input, { asOf });
    expect(transaction.rewardDefinition.updateMany).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ amount: 10, dateBasis: "EVENT_END" }),
      }),
    );
  });

  it("keeps the original error and sanitises a failed batch audit", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired || !desired.rewards[0])
      throw new Error("Missing fixture records.");
    desired.rewards[0].dateBasis = "EVENT_END";
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([
      {
        ...candidate,
        id: "event-1",
        rewardSources: [
          {
            ...desired,
            id: "reward-source-1",
            rewards: [{ ...desired.rewards[0], dateBasis: "UNKNOWN" }],
          },
        ],
      },
    ]);
    const original = Object.assign(
      new Error("Transaction expired: private credential"),
      { code: "P2028" },
    );
    transaction.rewardDefinition.updateMany.mockRejectedValueOnce(original);
    db.syncRun.update.mockRejectedValueOnce(new Error("audit private"));
    const failure = await reconcileProjectedFandomEvents(db, input, {
      asOf,
    }).catch((error) => error);
    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure.errors[0]).toBe(original);
    expect(JSON.stringify(db.syncRun.update.mock.calls)).not.toContain(
      "private",
    );
    expect(transaction.syncRun.update).not.toHaveBeenCalled();
  });

  it("removes obsolete unreviewed importer rewards from a mutable event", async () => {
    const input = dataset();
    const candidate = input.events[0];
    if (!candidate) throw new Error("The test dataset has no event.");
    const existing = {
      ...candidate,
      id: "existing-event",
      startsAt: new Date(candidate.startsAt),
      endsAt: new Date(candidate.endsAt),
      sourceStartsAt: new Date(candidate.sourceStartsAt),
      sourceEndsAt: new Date(candidate.sourceEndsAt),
      family: { ...input.families[0], artworkReviewedAt: null },
      rewardSources: [
        {
          id: "obsolete-source",
          status: "PROJECTED",
          sourceKey: "fandom:JP:page:665362:old-row:projection:NA",
          rewards: [{ reviewedAt: null }],
        },
        {
          id: "reviewed-source",
          status: "PROJECTED",
          sourceKey: "fandom:JP:page:665362:reviewed-row:projection:NA",
          rewards: [{ reviewedAt: new Date("2026-09-01T00:00:00.000Z") }],
        },
      ],
    };
    const { db, transaction } = database();
    db.event.findMany.mockResolvedValue([existing]);

    const report = await reconcileProjectedFandomEvents(db, input, {
      asOf,
      maxUpdates: 25,
    });

    expect(report.obsoleteRewardSources).toBe(1);
    expect(transaction.rewardSource.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ["obsolete-source"] },
        rewards: { none: { globalBaseline: { isNot: null } } },
      },
    });
  });

  it("removes an unreviewed Fandom projection superseded by an Atlas event", async () => {
    const input = dataset();
    const candidate = input.events[0];
    if (!candidate) throw new Error("The test dataset has no event.");
    const oldEvent = {
      ...candidate,
      id: "old-fandom-event",
      startsAt: new Date(candidate.startsAt),
      endsAt: new Date(candidate.endsAt),
      sourceStartsAt: new Date(candidate.sourceStartsAt),
      sourceEndsAt: new Date(candidate.sourceEndsAt),
      rewardSources: [
        {
          id: "old-fandom-source",
          sourceKey: "fandom:JP:page:665362:old:projection:NA",
          status: "PROJECTED",
          rewards: [{ reviewedAt: null }],
        },
      ],
    };
    const { db, transaction } = database();
    db.event.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([oldEvent])
      .mockResolvedValueOnce([
        {
          id: "atlas-event",
          sourceKey: "atlas:JP:event:80540:projection:NA",
        },
      ]);

    const report = await reconcileProjectedFandomEvents(db, input, {
      asOf,
      maxUpdates: 25,
      supersededEvents: [
        {
          sourceEventKey: oldEvent.sourceKey,
          targetEventKey: "atlas:JP:event:80540:projection:NA",
          matchMethod: "DATE_RANGE",
          sourceName: oldEvent.name,
          targetName: "Atlas event",
        },
      ],
    });

    expect(report.supersededEvents).toBe(1);
    expect(report.protectedSupersededEvents).toBe(0);
    expect(transaction.rewardSource.deleteMany).toHaveBeenCalledWith({
      where: { eventId: "old-fandom-event" },
    });
    expect(transaction.event.delete).toHaveBeenCalledWith({
      where: { id: "old-fandom-event" },
    });
  });

  it.each([
    "reviewed",
    "event-curation",
    "reward-curation",
    "event-review",
    "reward-review",
  ])(
    "preserves a superseded Fandom projection with %s history",
    async (history) => {
      const input = dataset();
      const candidate = input.events[0];
      if (!candidate) throw new Error("The test dataset has no event.");
      const oldEvent = {
        ...candidate,
        id: "reviewed-fandom-event",
        startsAt: new Date(candidate.startsAt),
        endsAt: new Date(candidate.endsAt),
        sourceStartsAt: new Date(candidate.sourceStartsAt),
        sourceEndsAt: new Date(candidate.sourceEndsAt),
        curation:
          history === "event-curation" ? { active: false, revision: 2 } : null,
        reviews: history === "event-review" ? [{ id: "review" }] : [],
        rewardSources: [
          {
            id: "reviewed-source",
            status: "PROJECTED",
            rewards: [
              {
                reviewedAt:
                  history === "reviewed"
                    ? new Date("2026-09-01T00:00:00.000Z")
                    : null,
                curation:
                  history === "reward-curation"
                    ? { active: true, revision: 1 }
                    : null,
                reviews: history === "reward-review" ? [{ id: "review" }] : [],
              },
            ],
          },
        ],
      };
      const { db, transaction } = database();
      db.event.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([oldEvent])
        .mockResolvedValueOnce([
          {
            id: "atlas-event",
            sourceKey: "atlas:JP:event:80540:projection:NA",
          },
        ]);

      const report = await reconcileProjectedFandomEvents(db, input, {
        asOf,
        maxUpdates: 25,
        supersededEvents: [
          {
            sourceEventKey: oldEvent.sourceKey,
            targetEventKey: "atlas:JP:event:80540:projection:NA",
            matchMethod: "EXACT_NAME",
            sourceName: oldEvent.name,
            targetName: "Atlas event",
          },
        ],
      });

      expect(report.supersededEvents).toBe(0);
      expect(report.protectedSupersededEvents).toBe(1);
      expect(transaction.event.delete).not.toHaveBeenCalled();
    },
  );
});

describe("external supplement replacement", () => {
  it.each([false, true])(
    "reconciles the last suppressed supplement (dryRun=%s)",
    async (dryRun) => {
      const input = dataset();
      const targetKey = "atlas:JP:event:1:projection:NA";
      const oldSource = {
        ...input.rewardSources[0],
        id: "old-source",
        eventSourceKey: null,
        externalEventSourceKey: targetKey,
      };
      const fandom = {
        ...input,
        events: [],
        families: [],
        rewardSources: [oldSource],
      };
      const atlas = {
        rewardSources: [
          {
            ...oldSource,
            sourceKey: "atlas:JP:mm:1",
            sourceStartsAt: "2027-04-30T11:00:00.000Z",
          },
        ],
      };
      const result = preferAtlasMasterMissions(fandom, atlas, [
        { id: 1, startedAt: Date.parse("2025-04-30T11:00:00.000Z") / 1000 },
      ]);
      expect(result.dataset.rewardSources).toEqual([]);
      expect(result.externalEventSourceKeys).toEqual([targetKey]);
      const { db, transaction } = database();
      db.event.findMany.mockImplementation(async ({ where }) =>
        where.sourceKey.in?.includes(targetKey)
          ? [
              {
                id: "event-1",
                sourceKey: targetKey,
                rewardSources: [oldSource],
              },
            ]
          : [],
      );
      const report = await reconcileProjectedFandomEvents(db, result.dataset, {
        asOf,
        dryRun,
        externalEventSourceKeys: result.externalEventSourceKeys,
      });
      expect(report.obsoleteRewardSources).toBe(1);
      if (dryRun) {
        expect(db.$transaction).not.toHaveBeenCalled();
      } else {
        expect(transaction.rewardSource.deleteMany).toHaveBeenCalledWith({
          where: {
            id: { in: ["old-source"] },
            rewards: { none: { globalBaseline: { isNot: null } } },
          },
        });
      }
    },
  );

  it("preserves reviewed, official, and unrelated sources during empty-target cleanup", async () => {
    const input = dataset();
    const targetKey = "atlas:JP:event:1:projection:NA";
    const oldSource = input.rewardSources[0];
    if (!oldSource) throw new Error("The test dataset has no reward source.");
    const protectedSources = [
      {
        ...oldSource,
        id: "reviewed",
        rewards: [{ ...oldSource.rewards[0], reviewedAt: new Date() }],
      },
      { ...oldSource, id: "official", status: "OFFICIAL" },
      { ...oldSource, id: "curated", status: "CURATED" },
      { ...oldSource, id: "other", sourceKey: "curator:reward" },
    ];
    const { db, transaction } = database();
    db.event.findMany.mockImplementation(async ({ where }) =>
      where.sourceKey.in?.includes(targetKey)
        ? [
            {
              id: "event-1",
              sourceKey: targetKey,
              rewardSources: protectedSources,
            },
          ]
        : [],
    );
    expect(
      await reconcileProjectedFandomEvents(
        db,
        { ...input, events: [], families: [], rewardSources: [] },
        { asOf, externalEventSourceKeys: [targetKey] },
      ),
    ).toMatchObject({ obsoleteRewardSources: 0 });
    expect(transaction.rewardSource.deleteMany).not.toHaveBeenCalled();
  });
});

describe("reward publication guards", () => {
  it.each(["CURATED", "OFFICIAL"])(
    "preserves a %s source and its unreviewed rewards",
    async (status) => {
      const input = dataset();
      const candidate = input.events[0];
      const desired = input.rewardSources[0];
      if (!candidate || !desired) throw new Error("Missing fixture records.");
      candidate.sourceEndsAt = asOf.toISOString();
      const stored = {
        ...desired,
        id: "stored-source",
        status,
        name: "Curator label",
        rewards: desired.rewards.map((reward) => ({ ...reward, amount: 99 })),
      };
      const existing = {
        ...candidate,
        id: "existing-event",
        rewardSources: [stored],
      };
      const { db, transaction } = database();
      db.event.findMany.mockResolvedValue([existing]);
      await reconcileProjectedFandomEvents(db, input, { asOf });
      expect(transaction.rewardSource.upsert).not.toHaveBeenCalled();
      expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
    },
  );
  it("reports reward-only changes in a dry run and blocks excessive real writes", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired) throw new Error("Missing fixture records.");
    candidate.sourceEndsAt = asOf.toISOString();
    const stored = {
      ...desired,
      id: "stored-source",
      rewards: desired.rewards.map((reward) => ({ ...reward, amount: 99 })),
    };
    const existing = {
      ...candidate,
      id: "existing-event",
      rewardSources: [stored],
    };
    const { db } = database();
    db.event.findMany.mockResolvedValue([existing]);
    expect(
      await reconcileProjectedFandomEvents(db, input, {
        asOf,
        dryRun: true,
        maxRewardChanges: 0,
      }),
    ).toMatchObject({ updated: 0, rewardChangeLimitExceeded: true });
    await expect(
      reconcileProjectedFandomEvents(db, input, { asOf, maxRewardChanges: 0 }),
    ).rejects.toThrow("reward changes");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("counts obsolete reward cleanup even when event metadata is unchanged", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired) throw new Error("Missing fixture records.");
    const stored = {
      ...desired,
      id: "stored-source",
      sourceKey: "fandom:JP:page:1:obsolete",
      rewards: desired.rewards,
    };
    const existing = {
      ...candidate,
      id: "existing-event",
      rewardSources: [stored],
    };
    const { db } = database();
    db.event.findMany.mockResolvedValue([existing]);
    const report = await reconcileProjectedFandomEvents(db, input, {
      asOf,
      dryRun: true,
      maxRewardChanges: 0,
    });
    expect(report.obsoleteRewardSources).toBe(1);
    expect(report.rewardChangeLimitExceeded).toBe(true);
    await expect(
      reconcileProjectedFandomEvents(db, input, { asOf, maxRewardChanges: 0 }),
    ).rejects.toThrow("reward changes");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("reports exceeded event limits in a dry run", async () => {
    const input = dataset();
    const candidate = input.events[0];
    const desired = input.rewardSources[0];
    if (!candidate || !desired) throw new Error("Missing fixture records.");
    candidate.sourceEndsAt = asOf.toISOString();
    const stored = { ...desired, id: "stored-source" };
    const existing = {
      ...{ ...candidate, id: "existing-event", rewardSources: [stored] },
      name: "Old event name",
    };
    const { db } = database();
    db.event.findMany.mockResolvedValue([existing]);
    expect(
      await reconcileProjectedFandomEvents(db, input, {
        asOf,
        dryRun: true,
        maxUpdates: 0,
      }),
    ).toMatchObject({ updated: 1, updateLimitExceeded: true });
    await expect(
      reconcileProjectedFandomEvents(db, input, { asOf, maxUpdates: 0 }),
    ).rejects.toThrow("limit is 0");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
