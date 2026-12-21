import { describe, expect, it, vi } from "vitest";

import { reconcileProjectedJpEvents } from "../../scripts/lib/jp-event-reconciler.mjs";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";

const asOf = new Date("2026-08-31T00:00:00.000Z");

function dataset() {
  return buildProjectedEventDataset(
    [
      {
        id: 1,
        type: "eventQuest",
        name: "Test event",
        originalName: null,
        startedAt: Date.parse("2026-08-20T09:00:00.000Z") / 1_000,
        endedAt: Date.parse("2026-09-03T03:59:59.000Z") / 1_000,
        warIds: [],
        rewards: [
          {
            groupId: 0,
            point: 100,
            gifts: [{ type: "item", objectId: 2, num: 1 }],
          },
        ],
        missions: [],
        shop: [],
        lotteries: [],
      },
    ],
    {
      asOf,
      contentHash: "sha256:test",
      retrievedAt: "2026-08-31T01:00:00.000Z",
    },
  );
}

/**
 * @param {Array<Record<string, any>>} [existingEvents]
 * @param {Record<string, any>} [transactionOverrides]
 */
function database(existingEvents = [], transactionOverrides = {}) {
  const transaction = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([{ acquired: true }]),
    eventFamily: {
      upsert: vi.fn().mockResolvedValue({ id: "family-1" }),
    },
    event: {
      upsert: vi.fn().mockResolvedValue({ id: "event-1" }),
      update: vi.fn().mockResolvedValue({ id: "event-1" }),
    },
    rewardSource: {
      upsert: vi.fn().mockResolvedValue({ id: "reward-source-1" }),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    rewardDefinition: {
      update: vi.fn().mockResolvedValue({ id: "reward-1" }),
      upsert: vi.fn().mockResolvedValue({ id: "reward-1" }),
    },
    syncRun: {
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
    ...transactionOverrides,
  };
  const db = {
    event: { findMany: vi.fn().mockResolvedValue(existingEvents) },
    syncRun: {
      create: vi.fn().mockResolvedValue({ id: "sync-1" }),
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
    $transaction: vi.fn(async (callback) => callback(transaction)),
  };
  return { db, transaction };
}

/**
 * @param {Record<string, any>} inputDataset
 * @param {Record<string, any>} [overrides]
 */
function existingEvent(inputDataset, overrides = {}) {
  const event = inputDataset.events[0];
  const reward = inputDataset.rewardSources[0].rewards[0];
  return {
    ...event,
    id: "event-1",
    startsAt: new Date(event.startsAt),
    endsAt: new Date(event.endsAt),
    sourceStartsAt: new Date(event.sourceStartsAt),
    sourceEndsAt: new Date(event.sourceEndsAt),
    family: {
      id: "family-1",
      sourceKey: event.familySourceKey,
      artworkReviewedAt: null,
    },
    rewardSources: [
      {
        id: "reward-source-1",
        sourceKey: inputDataset.rewardSources[0].sourceKey,
        rewards: [
          {
            sourceKey: reward.sourceKey,
            reviewedAt: new Date("2026-08-30T00:00:00.000Z"),
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("JP event reconciliation failure safety", () => {
  it("does not begin a transaction or audit write during a dry run", async () => {
    const input = dataset();
    const { db } = database();

    await expect(
      reconcileProjectedJpEvents(db, input, { asOf, dryRun: true }),
    ).resolves.toMatchObject({ dryRun: true, inserted: 1 });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.syncRun.update).not.toHaveBeenCalled();
    expect(db.event.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          sourceKey: { startsWith: "atlas:JP:event:" },
        }),
      }),
    );
  });

  it("rejects a sync when the advisory lock is unavailable", async () => {
    const input = dataset();
    const { db, transaction } = database();
    transaction.$queryRawUnsafe.mockResolvedValue([{ acquired: false }]);

    await expect(
      reconcileProjectedJpEvents(db, input, {
        asOf,
        syncRunId: "sync-1",
      }),
    ).rejects.toThrow("Another JP event synchronisation is running");
    expect(transaction.event.upsert).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("rejects more mutable updates than the configured safety limit", async () => {
    const input = dataset();
    const existing = existingEvent(input, { name: "Old event name" });
    const { db } = database([existing]);

    await expect(
      reconcileProjectedJpEvents(db, input, {
        asOf,
        maxUpdates: 0,
        syncRunId: "sync-1",
      }),
    ).rejects.toThrow("proposed 1 updates. The limit is 0");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("does not overwrite a reward after it has been reviewed", async () => {
    const input = dataset();
    const existing = existingEvent(input);
    const { db, transaction } = database([existing]);

    await reconcileProjectedJpEvents(db, input, {
      asOf,
      syncRunId: "sync-1",
    });

    expect(transaction.rewardSource.upsert).toHaveBeenCalledOnce();
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.update).toHaveBeenCalledWith({
      where: { sourceKey: input.rewardSources[0]?.rewards[0]?.sourceKey },
      data: { dateBasis: "EVENT_END" },
    });
    expect(transaction.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SUCCEEDED" }),
      }),
    );
  });

  it("removes an obsolete unreviewed Atlas reward source from a mutable event", async () => {
    const input = dataset();
    const existing = existingEvent(input, {
      rewardSources: [
        {
          id: "obsolete-source",
          sourceKey: "atlas:1:quest:old:projection:NA",
          rewards: [{ reviewedAt: null }],
        },
      ],
    });
    const { db, transaction } = database([existing]);

    const report = await reconcileProjectedJpEvents(db, input, {
      asOf,
      syncRunId: "sync-1",
    });

    expect(report.obsoleteRewardSources).toBe(1);
    expect(transaction.rewardSource.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ["obsolete-source"] },
        rewards: { none: { globalBaseline: { isNot: null } } },
      },
    });
  });

  it("preserves a projected manual supplement without an active curation", async () => {
    const input = dataset();
    const existing = existingEvent(input, {
      rewardSources: [
        {
          id: "manual-anniversary-gift",
          sourceKey:
            "curator:JP:announcement:anniversary:broadcast-gift:projection:NA",
          status: "PROJECTED",
          rewards: [{ reviewedAt: null, curation: null, reviews: [] }],
        },
      ],
    });
    const { db, transaction } = database([existing]);
    const report = await reconcileProjectedJpEvents(db, input, {
      asOf,
      syncRunId: "sync-1",
    });
    expect(report.obsoleteRewardSources).toBe(0);
    expect(transaction.rewardSource.deleteMany).not.toHaveBeenCalled();
  });

  it.each(["reviewed", "curation", "snapshot"])(
    "preserves an obsolete Atlas source with %s history",
    async (history) => {
      const input = dataset();
      const existing = existingEvent(input, {
        rewardSources: [
          {
            id: "reviewed-source",
            sourceKey: "atlas:1:quest:old:projection:NA",
            rewards: [
              {
                reviewedAt:
                  history === "reviewed"
                    ? new Date("2026-08-30T00:00:00.000Z")
                    : null,
                curation:
                  history === "curation"
                    ? { active: false, revision: 2 }
                    : null,
                reviews: history === "snapshot" ? [{ id: "review" }] : [],
              },
            ],
          },
        ],
      });
      const { db, transaction } = database([existing]);

      const report = await reconcileProjectedJpEvents(db, input, {
        asOf,
        syncRunId: "sync-1",
      });

      expect(report.obsoleteRewardSources).toBe(0);
      expect(transaction.rewardSource.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("marks the run failed when a transactional publication write fails", async () => {
    const input = dataset();
    const { db, transaction } = database();
    transaction.rewardDefinition.upsert.mockRejectedValue(
      new Error("reward write failed"),
    );

    await expect(
      reconcileProjectedJpEvents(db, input, {
        asOf,
        syncRunId: "sync-1",
      }),
    ).rejects.toThrow("reward write failed");
    expect(transaction.syncRun.update).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errorMessage:
            "Event schedule synchronisation failed. Inspect the run stage and source availability.",
        }),
      }),
    );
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
      const existing = existingEvent(input, { rewardSources: [stored] });
      const { db, transaction } = database([existing]);

      await reconcileProjectedJpEvents(db, input, { asOf });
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
    const existing = existingEvent(input, { rewardSources: [stored] });
    const { db } = database([existing]);

    expect(
      await reconcileProjectedJpEvents(db, input, {
        asOf,
        dryRun: true,
        maxRewardChanges: 0,
      }),
    ).toMatchObject({ updated: 0, rewardChangeLimitExceeded: true });
    await expect(
      reconcileProjectedJpEvents(db, input, { asOf, maxRewardChanges: 0 }),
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
      sourceKey: "atlas:1:obsolete",
      rewards: desired.rewards,
    };
    const existing = existingEvent(input, { rewardSources: [stored] });
    const { db } = database([existing]);

    const report = await reconcileProjectedJpEvents(db, input, {
      asOf,
      dryRun: true,
      maxRewardChanges: 0,
    });
    expect(report.obsoleteRewardSources).toBe(1);
    expect(report.rewardChangeLimitExceeded).toBe(true);
    await expect(
      reconcileProjectedJpEvents(db, input, { asOf, maxRewardChanges: 0 }),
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
      ...existingEvent(input, { rewardSources: [stored] }),
      name: "Old event name",
    };
    const { db } = database([existing]);

    expect(
      await reconcileProjectedJpEvents(db, input, {
        asOf,
        dryRun: true,
        maxUpdates: 0,
      }),
    ).toMatchObject({ updated: 1, updateLimitExceeded: true });
    await expect(
      reconcileProjectedJpEvents(db, input, { asOf, maxUpdates: 0 }),
    ).rejects.toThrow("limit is 0");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
