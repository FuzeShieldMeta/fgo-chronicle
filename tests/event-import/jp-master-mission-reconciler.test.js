import { describe, expect, it, vi } from "vitest";

import { reconcileProjectedMasterMissions } from "../../scripts/lib/jp-master-mission-reconciler.mjs";

function dataset() {
  const evidenceSourceKey = "atlas:JP:mm:20";
  const sourceKey = `${evidenceSourceKey}:mission:100:projection:NA`;
  return {
    schemaVersion: 1,
    generatedAt: "2026-09-06T01:00:00.000Z",
    review: {
      status: "NEEDS_REVIEW",
      reviewedAt: null,
      note: "Automated Atlas Master Mission projection",
    },
    sources: [
      {
        sourceKey: evidenceSourceKey,
        type: "ATLAS_ACADEMY",
        region: "JP",
        url: "https://api.atlasacademy.io/nice/JP/mm/20",
        retrievedAt: "2026-09-06T01:00:00.000Z",
        contentHash: "sha256:test",
      },
    ],
    families: [],
    events: [],
    rewardSources: [
      {
        sourceKey,
        eventSourceKey: null,
        externalEventSourceKey: null,
        evidenceSourceKey,
        name: "Clear the new chapter",
        type: "MASTER_MISSION",
        status: "PROJECTED",
        evidenceUrl: "https://api.atlasacademy.io/nice/JP/mm/20",
        lastVerifiedAt: "2026-09-06T01:00:00.000Z",
        rewards: [
          {
            sourceKey: `${sourceKey}:saint_quartz`,
            itemType: "SAINT_QUARTZ",
            amount: 3,
            expectedAt: "2027-09-17T10:39:59.000Z",
            nature: "CONDITIONAL",
            eligibility: "Clear the new chapter",
            defaultIncluded: true,
            reviewedAt: null,
          },
        ],
      },
    ],
    issues: [],
    stats: {
      fetchedSets: 1,
      rewardDefinitions: 1,
      omittedWeeklyMissions: 0,
      omittedUnsupportedMissions: 0,
    },
  };
}

/** @param {Array<Record<string, any>>} [existing] @param {Array<Record<string, any>>} [events] */
function database(existing = [], events = []) {
  const transaction = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([{ acquired: true }]),
    rewardSource: {
      upsert: vi.fn().mockResolvedValue({ id: "source-1" }),
    },
    rewardDefinition: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      upsert: vi.fn().mockResolvedValue({ id: "reward-1" }),
    },
    syncRun: {
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
  };
  const db = {
    rewardSource: { findMany: vi.fn().mockResolvedValue(existing) },
    event: { findMany: vi.fn().mockResolvedValue(events) },
    syncRun: {
      create: vi.fn().mockResolvedValue({ id: "sync-1" }),
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
    $transaction: vi.fn(async (callback) => callback(transaction)),
  };
  return { db, transaction };
}

describe("JP Master Mission reconciliation", () => {
  it("inserts standalone projected rewards", async () => {
    const { db, transaction } = database();

    await expect(
      reconcileProjectedMasterMissions(db, dataset()),
    ).resolves.toMatchObject({ inserted: 1, updated: 0 });
    expect(transaction.rewardSource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ eventId: null }),
      }),
    );
  });

  it("attaches a uniquely matched mission to its event", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const association = {
      rewardSourceKey: source.sourceKey,
      eventSourceKey: "fandom:event:campaign",
    };
    const { db, transaction } = database(
      [],
      [{ id: "event-1", sourceKey: association.eventSourceKey }],
    );

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [association],
      }),
    ).resolves.toMatchObject({
      associatedRewardSources: 1,
      missingAssociationTargets: 0,
    });
    expect(transaction.rewardSource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ eventId: "event-1" }),
      }),
    );
  });

  it("updates only the event link when mission content is unchanged", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      eventId: null,
      rewards: source.rewards,
    };
    const association = {
      rewardSourceKey: source.sourceKey,
      eventSourceKey: "fandom:event:campaign",
    };
    const { db, transaction } = database(
      [existing],
      [{ id: "event-1", sourceKey: association.eventSourceKey }],
    );

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [association],
      }),
    ).resolves.toMatchObject({
      updated: 1,
      contentUpdates: 0,
      associationUpdates: 1,
    });
    expect(transaction.rewardSource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ eventId: "event-1" }),
      }),
    );
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
  });

  it("leaves an existing event link unchanged on a repeat sync", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      eventId: "event-1",
      rewards: source.rewards,
    };
    const association = {
      rewardSourceKey: source.sourceKey,
      eventSourceKey: "fandom:event:campaign",
    };
    const { db, transaction } = database(
      [existing],
      [{ id: "event-1", sourceKey: association.eventSourceKey }],
    );

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [association],
      }),
    ).resolves.toMatchObject({
      updated: 0,
      associationUpdates: 0,
      unchanged: 1,
    });
    expect(transaction.rewardSource.upsert).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
  });

  it("keeps a mission standalone when its target event is unavailable", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db, transaction } = database();

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [
          {
            rewardSourceKey: source.sourceKey,
            eventSourceKey: "fandom:event:missing",
          },
        ],
      }),
    ).resolves.toMatchObject({
      associatedRewardSources: 0,
      missingAssociationTargets: 1,
    });
    expect(transaction.rewardSource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ eventId: null }),
      }),
    );
  });

  it("rejects conflicting event associations for one mission", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db } = database();

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [
          {
            rewardSourceKey: source.sourceKey,
            eventSourceKey: "fandom:event:first",
          },
          {
            rewardSourceKey: source.sourceKey,
            eventSourceKey: "fandom:event:second",
          },
        ],
      }),
    ).rejects.toThrow(
      `Master Mission ${source.sourceKey} has more than one event association.`,
    );
    expect(db.rewardSource.findMany).not.toHaveBeenCalled();
    expect(db.syncRun.create).not.toHaveBeenCalled();
  });

  it("does not write during a dry run", async () => {
    const { db } = database();

    await expect(
      reconcileProjectedMasterMissions(db, dataset(), { dryRun: true }),
    ).resolves.toMatchObject({ inserted: 1, dryRun: true });
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("reports an exceeded update limit during a dry run", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      name: "Old mission name",
      rewards: source.rewards,
    };
    const { db } = database([existing]);

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        dryRun: true,
        maxUpdates: 0,
      }),
    ).resolves.toMatchObject({
      updated: 1,
      updateLimit: 0,
      updateLimitExceeded: true,
      dryRun: true,
    });
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("blocks a real sync when the update limit is exceeded", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      name: "Old mission name",
      rewards: source.rewards,
    };
    const { db } = database([existing]);

    await expect(
      reconcileProjectedMasterMissions(db, input, { maxUpdates: 0 }),
    ).rejects.toThrow(
      "The Master Mission sync proposed 1 content update. The limit is 0.",
    );
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("blocks a real sync when the association limit is exceeded", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      eventId: null,
      rewards: source.rewards,
    };
    const association = {
      rewardSourceKey: source.sourceKey,
      eventSourceKey: "fandom:event:campaign",
    };
    const { db } = database(
      [existing],
      [{ id: "event-1", sourceKey: association.eventSourceKey }],
    );

    await expect(
      reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [association],
        maxAssociationUpdates: 0,
      }),
    ).rejects.toThrow(
      "The Master Mission sync proposed 1 event association update. The limit is 0.",
    );
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("preserves a reviewed reward when Atlas changes", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const existing = {
      ...source,
      id: "source-1",
      rewards: [
        {
          ...source.rewards[0],
          amount: 1,
          reviewedAt: new Date("2026-09-05T00:00:00.000Z"),
        },
      ],
    };
    const { db, transaction } = database([existing]);

    await reconcileProjectedMasterMissions(db, input);

    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
  });
});

describe("Master Mission source corrections", () => {
  it("removes an obsolete unreviewed reward and reaches an unchanged second run", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const oldReward = {
      ...source.rewards[0],
      sourceKey: `${source.sourceKey}:summon_ticket`,
      itemType: "SUMMON_TICKET",
      amount: 1,
    };
    const existing = {
      ...source,
      id: "source-1",
      eventId: null,
      rewards: [...source.rewards, oldReward],
    };
    const { db, transaction } = database([existing]);
    const report = await reconcileProjectedMasterMissions(db, input);
    expect(report).toMatchObject({
      contentUpdates: 1,
      obsoleteRewardDefinitions: 1,
    });
    expect(transaction.rewardDefinition.deleteMany).toHaveBeenCalledWith({
      where: {
        rewardSourceId: "source-1",
        sourceKey: { in: [oldReward.sourceKey] },
        reviewedAt: null,
        curation: { is: null },
        reviews: { none: {} },
        globalBaseline: { is: null },
      },
    });
    existing.rewards = source.rewards;
    expect(await reconcileProjectedMasterMissions(db, input)).toMatchObject({
      updated: 0,
      unchanged: 1,
    });
  });

  it.each(["CURATED", "OFFICIAL"])(
    "preserves removed rewards on a %s source",
    async (status) => {
      const input = dataset();
      const source = input.rewardSources[0];
      if (!source) throw new Error("The test dataset has no reward source.");
      const oldReward = {
        ...source.rewards[0],
        sourceKey: `${source.sourceKey}:summon_ticket`,
        itemType: "SUMMON_TICKET",
        amount: 1,
      };
      const { db, transaction } = database([
        {
          ...source,
          id: "source-1",
          status,
          rewards: [...source.rewards, oldReward],
        },
      ]);
      expect(await reconcileProjectedMasterMissions(db, input)).toMatchObject({
        updated: 0,
        protectedDifferences: 1,
        obsoleteRewardDefinitions: 0,
      });
      expect(transaction.rewardDefinition.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("reports a removed reviewed reward without repeatedly proposing an update", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const oldReward = {
      ...source.rewards[0],
      sourceKey: `${source.sourceKey}:summon_ticket`,
      itemType: "SUMMON_TICKET",
      amount: 1,
      reviewedAt: new Date(),
    };
    const { db, transaction } = database([
      { ...source, id: "source-1", rewards: [...source.rewards, oldReward] },
    ]);
    expect(await reconcileProjectedMasterMissions(db, input)).toMatchObject({
      updated: 0,
      protectedRewardDifferences: 1,
      obsoleteRewardDefinitions: 0,
    });
    expect(transaction.rewardDefinition.deleteMany).not.toHaveBeenCalled();
  });
  it.each(["correction", "review"])(
    "preserves rewards with %s history without repeated import changes",
    async (history) => {
      const input = dataset();
      const source = input.rewardSources[0];
      if (!source) throw new Error("The test dataset has no reward source.");
      const old = {
        ...source.rewards[0],
        sourceKey: `${source.sourceKey}:old`,
        curation:
          history === "correction" ? { active: true, revision: 1 } : null,
        reviews: history === "review" ? [{ id: "review" }] : [],
      };
      const { db, transaction } = database([
        { ...source, id: "source-1", rewards: [...source.rewards, old] },
      ]);
      for (let i = 0; i < 2; i++)
        expect(await reconcileProjectedMasterMissions(db, input)).toMatchObject(
          { updated: 0, obsoleteRewardDefinitions: 0 },
        );
      expect(transaction.rewardDefinition.deleteMany).not.toHaveBeenCalled();
    },
  );

  it("counts reward removal against the content limit and keeps dry runs read-only", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db } = database([
      {
        ...source,
        id: "source-1",
        rewards: [
          ...source.rewards,
          { ...source.rewards[0], sourceKey: "obsolete" },
        ],
      },
    ]);
    expect(
      await reconcileProjectedMasterMissions(db, input, {
        dryRun: true,
        maxUpdates: 0,
      }),
    ).toMatchObject({
      updateLimitExceeded: true,
      obsoleteRewardDefinitions: 1,
    });
    await expect(
      reconcileProjectedMasterMissions(db, input, { maxUpdates: 0 }),
    ).rejects.toThrow("limit is 0");
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("clears an explicitly ambiguous link without rewriting rewards", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db, transaction } = database([
      { ...source, id: "source-1", eventId: "old-event" },
    ]);
    expect(
      await reconcileProjectedMasterMissions(db, input, {
        ambiguousRewardSourceKeys: [source.sourceKey],
      }),
    ).toMatchObject({ associationUpdates: 1, contentUpdates: 0 });
    expect(transaction.rewardSource.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ eventId: null }),
      }),
    );
    expect(transaction.rewardDefinition.upsert).not.toHaveBeenCalled();
    expect(transaction.rewardDefinition.deleteMany).not.toHaveBeenCalled();
  });

  it("keeps an existing link when association evidence is unavailable", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db, transaction } = database([
      { ...source, id: "source-1", eventId: "old-event" },
    ]);
    expect(await reconcileProjectedMasterMissions(db, input)).toMatchObject({
      updated: 0,
    });
    expect(
      await reconcileProjectedMasterMissions(db, input, {
        eventAssociations: [
          { rewardSourceKey: source.sourceKey, eventSourceKey: "missing" },
        ],
      }),
    ).toMatchObject({ updated: 0, missingAssociationTargets: 1 });
    expect(transaction.rewardSource.upsert).not.toHaveBeenCalled();
  });

  it("counts link removals against the association limit", async () => {
    const input = dataset();
    const source = input.rewardSources[0];
    if (!source) throw new Error("The test dataset has no reward source.");
    const { db } = database([
      { ...source, id: "source-1", eventId: "old-event" },
    ]);
    const options = {
      ambiguousRewardSourceKeys: [source.sourceKey],
      maxAssociationUpdates: 0,
    };
    expect(
      await reconcileProjectedMasterMissions(db, input, {
        ...options,
        dryRun: true,
      }),
    ).toMatchObject({ associationLimitExceeded: true });
    await expect(
      reconcileProjectedMasterMissions(db, input, options),
    ).rejects.toThrow("limit is 0");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
