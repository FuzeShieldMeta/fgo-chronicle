import { describe, expect, it, vi } from "vitest";

import { runJpEventSync } from "../../scripts/lib/jp-event-sync-runner.mjs";

const options = {
  dryRun: false,
  asOf: new Date("2026-08-31T00:00:00.000Z"),
  sourceFile: null,
  warSourceFile: null,
};

function atlasEvent(overrides = {}) {
  return {
    id: 1,
    type: "eventQuest",
    name: "Test event",
    startedAt: Date.parse("2025-08-20T09:00:00.000Z") / 1_000,
    endedAt: Date.parse("2025-09-03T03:59:59.000Z") / 1_000,
    warIds: [],
    rewards: [],
    missions: [],
    shop: [],
    lotteries: [],
    ...overrides,
  };
}

function fakeDb() {
  return {
    syncRun: {
      create: vi.fn().mockResolvedValue({ id: "sync-1" }),
      update: vi.fn().mockResolvedValue({ id: "sync-1" }),
    },
  };
}

function dependencies(overrides = {}) {
  return {
    env: {
      JP_EVENT_SYNC_MIN_EXPORT_RECORDS: "1",
      JP_EVENT_SYNC_MAX_UPDATES: "25",
      JP_WAR_SYNC_MIN_EXPORT_RECORDS: "1",
    },
    fetchFn: vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue(JSON.stringify([atlasEvent()])),
    }),
    warSourceBody: JSON.stringify([{ id: 100, eventId: 0, spots: [] }]),
    delayFn: async () => undefined,
    timeoutSignal: () => undefined,
    now: () => new Date("2026-08-31T01:00:00.000Z"),
    reconcileFn: vi.fn().mockResolvedValue({ inserted: 1 }),
    ...overrides,
  };
}

describe("JP event sync runner", () => {
  it("opens an audit run before Atlas retrieval and passes it to reconciliation", async () => {
    const db = fakeDb();
    const deps = dependencies();

    await expect(runJpEventSync(db, options, deps)).resolves.toEqual({
      inserted: 1,
    });
    expect(db.syncRun.create).toHaveBeenCalledWith({
      data: {
        source: "ATLAS_JP_EVENT_EXPORT",
        status: "RUNNING",
        dryRun: false,
      },
    });
    expect(deps.reconcileFn).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        events: [expect.objectContaining({ sourceKey: expect.any(String) })],
      }),
      expect.objectContaining({ syncRunId: "sync-1", dryRun: false }),
    );
  });

  it("records an exhausted Atlas outage without invoking reconciliation", async () => {
    const db = fakeDb();
    const deps = dependencies({
      fetchFn: vi.fn().mockRejectedValue(new Error("Atlas is unavailable")),
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toThrow(
      "Atlas is unavailable",
    );
    expect(deps.fetchFn).toHaveBeenCalledTimes(3);
    expect(deps.reconcileFn).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith({
      where: { id: "sync-1" },
      data: expect.objectContaining({
        status: "FAILED",
        errorMessage: "Atlas is unavailable",
        completedAt: expect.any(Date),
      }),
    });
  });

  it("records malformed source data as failed and does not retry parsing", async () => {
    const db = fakeDb();
    const deps = dependencies({
      fetchFn: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: vi.fn().mockResolvedValue("invalid json"),
      }),
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toThrow(
      "Atlas returned invalid JSON",
    );
    expect(deps.fetchFn).toHaveBeenCalledOnce();
    expect(deps.reconcileFn).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("records a valid export that contains no supported rolling-window events", async () => {
    const db = fakeDb();
    const deps = dependencies({
      fetchFn: vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: vi.fn().mockResolvedValue(
          JSON.stringify([
            atlasEvent({
              startedAt: Date.parse("2020-01-01T00:00:00.000Z") / 1_000,
              endedAt: Date.parse("2020-01-10T00:00:00.000Z") / 1_000,
            }),
          ]),
        ),
      }),
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toThrow(
      "rolling JP window contains no supported events",
    );
    expect(deps.reconcileFn).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("records invalid safety settings before contacting Atlas", async () => {
    const db = fakeDb();
    const deps = dependencies({
      env: {
        JP_EVENT_SYNC_MIN_EXPORT_RECORDS: "not-a-number",
        JP_EVENT_SYNC_MAX_UPDATES: "25",
        JP_WAR_SYNC_MIN_EXPORT_RECORDS: "1",
      },
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toThrow(
      "JP_EVENT_SYNC_MIN_EXPORT_RECORDS must be a positive integer",
    );
    expect(deps.fetchFn).not.toHaveBeenCalled();
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("keeps dry runs free of audit and publication writes", async () => {
    const db = fakeDb();
    const deps = dependencies();

    await runJpEventSync(db, { ...options, dryRun: true }, deps);

    expect(db.syncRun.create).not.toHaveBeenCalled();
    expect(db.syncRun.update).not.toHaveBeenCalled();
    expect(deps.reconcileFn).toHaveBeenCalledWith(
      db,
      expect.any(Object),
      expect.objectContaining({ syncRunId: null, dryRun: true }),
    );
  });

  it("records a reconciliation safety rejection", async () => {
    const db = fakeDb();
    const deps = dependencies({
      reconcileFn: vi
        .fn()
        .mockRejectedValue(new Error("The sync proposed too many updates.")),
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toThrow(
      "too many updates",
    );
    expect(db.syncRun.update).toHaveBeenCalledTimes(1);
    expect(db.syncRun.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          errorMessage: "The sync proposed too many updates.",
        }),
      }),
    );
  });

  it("reports both the source failure and an audit-write failure", async () => {
    const db = fakeDb();
    db.syncRun.update.mockRejectedValue(new Error("database unavailable"));
    const deps = dependencies({
      fetchFn: vi.fn().mockRejectedValue(new Error("Atlas unavailable")),
    });

    await expect(runJpEventSync(db, options, deps)).rejects.toMatchObject({
      name: "AggregateError",
      errors: [
        expect.objectContaining({ message: "Atlas unavailable" }),
        expect.objectContaining({ message: "database unavailable" }),
      ],
    });
  });
});
