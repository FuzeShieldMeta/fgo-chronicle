import { describe, expect, it, vi } from "vitest";

import { runEventSchedulePipeline } from "../../scripts/lib/event-schedule-pipeline.mjs";

const options = {
  dryRun: false,
  asOf: new Date("2026-09-05T00:00:00.000Z"),
  sourceFile: null,
  warSourceFile: null,
  masterMissionSourceFile: null,
  outputPath: "/tmp/fgo-event-schedule-test.json",
};

function emptyDataset() {
  return {
    schemaVersion: 1,
    generatedAt: "2026-09-05T00:00:00.000Z",
    review: { status: "NEEDS_REVIEW", reviewedAt: null, note: null },
    sources: [
      {
        sourceKey: "test:evidence",
        type: "WIKI",
        region: "JP",
        url: "https://example.com",
        retrievedAt: "2026-09-05T00:00:00.000Z",
        contentHash: "sha256:test",
      },
    ],
    families: [],
    events: [],
    rewardSources: [],
    issues: [],
  };
}
function database() {
  const db = {
    storyChapter: { findMany: vi.fn(async () => []), upsert: vi.fn() },
    syncRun: {
      create: vi.fn(async () => ({ id: "pipeline-run" })),
      update: vi.fn(async () => ({})),
    },
    $queryRawUnsafe: vi.fn(async () => [{ acquired: true }]),
    $transaction: vi.fn(async (callback) => callback(db)),
  };
  return db;
}

/** @param {string[]} order */
function dependencies(order) {
  return {
    env: {
      JP_EVENT_SYNC_MIN_EXPORT_RECORDS: "1",
      JP_WAR_SYNC_MIN_EXPORT_RECORDS: "1",
      JP_MASTER_MISSION_SYNC_MIN_EXPORT_RECORDS: "1",
      FANDOM_EVENT_SYNC_MAX_UPDATES: "25",
      EVENT_SCHEDULE_TRANSACTION_TIMEOUT_MS: "240000",
    },
    loadSourceFn: vi.fn(async () => {
      order.push("load-atlas");
      return "atlas body";
    }),
    loadWarSourceFn: vi.fn(async () => {
      order.push("load-atlas-wars");
      return "atlas war body";
    }),
    loadMasterMissionSourceFn: vi.fn(async () => {
      order.push("load-master-missions");
      return "master mission body";
    }),
    runAtlasSyncFn: vi.fn(async (_db, _options, values) => {
      order.push("publish-atlas");
      expect(values.sourceBody).toBe("atlas body");
      expect(values.warSourceBody).toBe("atlas war body");
      return { inserted: 2 };
    }),
    parseAtlasFn: vi.fn(() => [
      {
        id: 1,
        name: "Test event",
        type: "eventQuest",
        startedAt: 1756684800,
        endedAt: 1756857600,
        warIds: [],
        rewards: [],
        missions: [],
        shop: [],
        lotteries: [],
      },
    ]),
    parseAtlasWarFn: vi.fn(() => [{ id: 100 }]),
    parseAtlasMasterMissionFn: vi.fn(() => [{ id: 20, missions: [] }]),
    buildMasterMissionsFn: vi.fn(emptyDataset),
    applyMasterMissionPrecedenceFn: vi.fn((dataset) => ({
      dataset,
      externalEventSourceKeys: ["atlas:event:empty"],
      ambiguousRewardSourceKeys: ["atlas:mm:ambiguous"],
      masterMissionAssociations: [
        {
          rewardSourceKey: "atlas:mm:1",
          eventSourceKey: "fandom:event:1",
        },
      ],
      report: {
        suppressedFandomRewardSources: 0,
        suppressedFandomRewardDefinitions: 0,
        associatedAtlasRewardSources: 1,
        ambiguousAtlasRewardSources: 0,
      },
    })),
    reconcileMasterMissionsFn: vi.fn(async () => {
      order.push("publish-master-missions");
      return { inserted: 4 };
    }),
    buildCoverageFn: vi.fn(async () => {
      order.push("audit-fandom");
      return {
        dataset: emptyDataset(),
        report: { reviewCandidates: 3 },
      };
    }),
    reconcileFandomFn: vi.fn(async () => {
      order.push("publish-fandom");
      return { inserted: 3, heldEvents: 1 };
    }),
    writeDatasetFn: vi.fn(async () => {
      order.push("write-review-file");
    }),
  };
}

describe("event schedule pipeline", () => {
  it("validates every source before publishing and writing the review dataset", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    const result = await runEventSchedulePipeline(database(), options, values);

    expect(order).toEqual([
      "load-atlas",
      "load-atlas-wars",
      "load-master-missions",
      "audit-fandom",
      "publish-atlas",
      "publish-fandom",
      "publish-master-missions",
      "write-review-file",
    ]);
    expect(result).toMatchObject({
      atlas: { inserted: 2 },
      masterMissions: { inserted: 4 },
      fandom: {
        reviewCandidates: 3,
        publication: { inserted: 3, heldEvents: 1 },
      },
      coverageWritten: true,
    });
    expect(values.reconcileFandomFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        externalEventSourceKeys: ["atlas:event:empty"],
      }),
    );
    expect(values.reconcileMasterMissionsFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        ambiguousRewardSourceKeys: ["atlas:mm:ambiguous"],
        eventAssociations: [
          {
            rewardSourceKey: "atlas:mm:1",
            eventSourceKey: "fandom:event:1",
          },
        ],
      }),
    );
  });

  it("performs both checks without writing during a dry run", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    const result = await runEventSchedulePipeline(
      database(),
      { ...options, dryRun: true, outputPath: null },
      values,
    );

    expect(order).toEqual([
      "load-atlas",
      "load-atlas-wars",
      "load-master-missions",
      "audit-fandom",
      "publish-atlas",
      "publish-fandom",
      "publish-master-missions",
    ]);
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
    expect(result.coverageWritten).toBe(false);
  });

  it("does not publish Fandom when Atlas publication fails", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    values.runAtlasSyncFn.mockRejectedValueOnce(new Error("Atlas unavailable"));

    await expect(
      runEventSchedulePipeline(database(), options, values),
    ).rejects.toThrow("Atlas unavailable");
    expect(values.buildCoverageFn).toHaveBeenCalledOnce();
    expect(values.reconcileFandomFn).not.toHaveBeenCalled();
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
  });

  it("does not publish anything when the Master Mission export fails validation", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    values.parseAtlasMasterMissionFn.mockImplementationOnce(() => {
      throw new Error("Master Mission export is incomplete");
    });

    await expect(
      runEventSchedulePipeline(database(), options, values),
    ).rejects.toThrow("Master Mission export is incomplete");
    expect(values.runAtlasSyncFn).not.toHaveBeenCalled();
    expect(values.reconcileMasterMissionsFn).not.toHaveBeenCalled();
    expect(values.reconcileFandomFn).not.toHaveBeenCalled();
  });

  it("does not write the review file when Master Mission publication fails", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    values.reconcileMasterMissionsFn.mockRejectedValueOnce(
      new Error("Master Mission publication failed"),
    );

    await expect(
      runEventSchedulePipeline(database(), options, values),
    ).rejects.toThrow("Master Mission publication failed");
    expect(values.reconcileFandomFn).toHaveBeenCalledOnce();
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
  });

  it("keeps the prior review file when Fandom publication fails", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    values.reconcileFandomFn.mockRejectedValueOnce(
      new Error("Fandom publication failed"),
    );

    await expect(
      runEventSchedulePipeline(database(), options, values),
    ).rejects.toThrow("Fandom publication failed");
    expect(values.reconcileMasterMissionsFn).not.toHaveBeenCalled();
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
  });

  it("keeps the prior review file when the Fandom audit fails", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);
    values.buildCoverageFn.mockRejectedValueOnce(
      new Error("Fandom unavailable"),
    );

    await expect(
      runEventSchedulePipeline(database(), options, values),
    ).rejects.toThrow("Fandom unavailable");
    expect(values.runAtlasSyncFn).not.toHaveBeenCalled();
    expect(values.reconcileFandomFn).not.toHaveBeenCalled();
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
  });

  it("supports a scheduled database sync without a review-file output path", async () => {
    const order = /** @type {string[]} */ ([]);
    const values = dependencies(order);

    const result = await runEventSchedulePipeline(
      database(),
      { ...options, outputPath: null },
      values,
    );

    expect(values.runAtlasSyncFn).toHaveBeenCalledOnce();
    expect(values.reconcileFandomFn).toHaveBeenCalledOnce();
    expect(values.writeDatasetFn).not.toHaveBeenCalled();
    expect(result.coverageWritten).toBe(false);
  });
});

describe("publication transaction", () => {
  it("does not lose the publication error when the outer audit also fails", async () => {
    const db = database();
    const values = dependencies([]);
    const original = Object.assign(new Error("Transaction expired: private"), {
      code: "P2028",
    });
    values.reconcileFandomFn.mockRejectedValueOnce(
      new AggregateError([original, new Error("inner audit private")]),
    );
    db.syncRun.update.mockRejectedValueOnce(new Error("outer audit private"));
    const failure = await runEventSchedulePipeline(
      db,
      { ...options, outputPath: null },
      values,
    ).catch((error) => error);
    expect(failure).toBeInstanceOf(AggregateError);
    expect(failure.errors[0].errors[0]).toBe(original);
    expect(JSON.stringify(db.syncRun.update.mock.calls)).not.toContain(
      "private",
    );
    expect(values.reconcileMasterMissionsFn).not.toHaveBeenCalled();
  });
  it("persists the combined counters in the publication transaction", async () => {
    const db = database();
    const values = dependencies([]);
    await runEventSchedulePipeline(
      db,
      { ...options, outputPath: null },
      values,
    );
    expect(db.syncRun.update).toHaveBeenCalledWith({
      where: { id: "pipeline-run" },
      data: expect.objectContaining({
        status: "SUCCEEDED",
        insertedCount: 9,
        warningCount: 0,
        rewardCount: 0,
      }),
    });
    expect(db.syncRun.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ startedAt: expect.any(Date) }),
    });
  });
  it("records a failed pipeline run when a later publisher fails", async () => {
    const db = database();
    const values = dependencies([]);
    values.reconcileMasterMissionsFn.mockRejectedValueOnce(
      new Error("mission failure"),
    );
    await expect(
      runEventSchedulePipeline(db, { ...options, outputPath: null }, values),
    ).rejects.toThrow("mission failure");
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });
  it("does not persist credentials from publication failures", async () => {
    const db = database();
    const values = dependencies([]);
    values.reconcileMasterMissionsFn.mockRejectedValueOnce(
      new Error("postgresql://user:private-password@host"),
    );
    await expect(
      runEventSchedulePipeline(db, { ...options, outputPath: null }, values),
    ).rejects.toThrow("private-password");
    expect(JSON.stringify(db.syncRun.update.mock.calls)).not.toContain(
      "private-password",
    );
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errorMessage: expect.any(String),
        }),
      }),
    );
  });
  it("passes the configured transaction timeout to Prisma", async () => {
    const db = database();
    const values = dependencies([]);
    values.env.EVENT_SCHEDULE_TRANSACTION_TIMEOUT_MS = "900000";
    await runEventSchedulePipeline(
      db,
      { ...options, outputPath: null },
      values,
    );
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      maxWait: 10_000,
      timeout: 900_000,
    });
  });
  it.each([
    "FANDOM_EVENT_SYNC_MAX_UPDATES",
    "JP_MASTER_MISSION_SYNC_MAX_UPDATES",
    "JP_EVENT_SYNC_MAX_REWARD_CHANGES",
    "FANDOM_EVENT_SYNC_MAX_REWARD_CHANGES",
    "EVENT_SCHEDULE_TRANSACTION_TIMEOUT_MS",
  ])("rejects invalid %s before writes", async (name) => {
    const db = database();
    const values = dependencies([]);
    Object.assign(values.env, { [name]: "invalid" });
    await expect(runEventSchedulePipeline(db, options, values)).rejects.toThrow(
      "integer",
    );
    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(values.runAtlasSyncFn).not.toHaveBeenCalled();
  });
  it("validates the generated mission dataset before writes", async () => {
    const db = database();
    const values = dependencies([]);
    values.buildMasterMissionsFn.mockReturnValueOnce({
      ...emptyDataset(),
      schemaVersion: 99,
    });
    await expect(
      runEventSchedulePipeline(db, options, values),
    ).rejects.toThrow();
    expect(db.syncRun.create).not.toHaveBeenCalled();
  });
});
