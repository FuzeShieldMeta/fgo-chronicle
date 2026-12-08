import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createImportProgress,
  importFailureCategory,
  isImportTransactionConflict,
} from "~/server/services/import-progress";
import { IMPORT_EXECUTION_LIMITS } from "~/shared/global-reconciliation-config";
import { checkReconciliationLimits } from "../../scripts/lib/reward-reconciliation.mjs";

const entry = (line: unknown) =>
  JSON.parse(String(line)) as { state: string; runId: string };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("safe importer progress", () => {
  it("retains a transaction error when failure logging also fails", () => {
    const original = Object.assign(new Error("Transaction expired: private"), {
      code: "P2028",
    });
    const wrapped = new AggregateError(
      [original, new Error("audit private")],
      "Failure logging failed",
    );
    expect(importFailureCategory(wrapped)).toBe("TRANSACTION_EXPIRED");
  });
  it.each([
    [0, 412, "REWARD_CHANGE_LIMIT_EXCEEDED"],
    [26, 0, "EVENT_UPDATE_LIMIT_EXCEEDED"],
  ] as const)(
    "identifies a limit failure without printing raw messages",
    async (eventChanges, rewardChanges, category) => {
      vi.spyOn(console, "info").mockImplementation(() => undefined);
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      await expect(
        createImportProgress().stage("fandom_publication", async () => {
          checkReconciliationLimits({
            eventChanges,
            rewardChanges,
            maxUpdates: 25,
            maxRewardChanges: 250,
          });
        }),
      ).rejects.toThrow("The sync proposed");
      expect(JSON.stringify(warn.mock.calls)).toContain(category);
      expect(
        importFailureCategory({ code: category, message: "private" }),
      ).toBe("IMPORT_ERROR");
    },
  );
  it("recognises serialization failures from parameterised row locks", () => {
    expect(
      isImportTransactionConflict({ code: "P2010", meta: { code: "40001" } }),
    ).toBe(true);
    expect(
      importFailureCategory({ code: "P2010", meta: { code: "40P01" } }),
    ).toBe("TRANSACTION_CONFLICT");
    expect(
      isImportTransactionConflict({ code: "P2010", meta: { code: "42501" } }),
    ).toBe(false);
  });
  it("reports the active substage instead of duplicate parent heartbeats", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    let finish!: () => void;
    const progress = createImportProgress();
    const work = progress.stage("jp_fandom", () =>
      progress.stage(
        "fandom_download",
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    );
    await vi.advanceTimersByTimeAsync(IMPORT_EXECUTION_LIMITS.heartbeatMs);
    const running = log.mock.calls
      .map(
        ([line]) =>
          JSON.parse(String(line)) as { state: string; stage: string },
      )
      .filter((entry) => entry.state === "running");
    expect(running.map((entry) => entry.stage)).toEqual(["fandom_download"]);
    finish();
    await work;
  });
  it("classifies acquisition and expiry without exposing raw errors", async () => {
    expect(
      importFailureCategory(
        Object.assign(new Error("Unable to start a transaction"), {
          code: "P2028",
        }),
      ),
    ).toBe("TRANSACTION_ACQUISITION");
    const error = Object.assign(
      new Error(
        "Transaction already closed: expired postgresql://user:secret@host",
      ),
      { code: "P2028" },
    );
    expect(importFailureCategory(error)).toBe("TRANSACTION_EXPIRED");
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(
      createImportProgress().stage("official_family", () =>
        Promise.reject(error),
      ),
    ).rejects.toBe(error);
    expect(JSON.stringify(warn.mock.calls)).toContain("TRANSACTION_EXPIRED");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("postgresql");
  });
  it("emits heartbeats only while a stage is running", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    let finish!: () => void;
    const progress = createImportProgress();
    const pending = progress.stage(
      "jp_fandom",
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await vi.advanceTimersByTimeAsync(IMPORT_EXECUTION_LIMITS.heartbeatMs);
    expect(log.mock.calls.map(([line]) => entry(line).state)).toEqual([
      "started",
      "running",
    ]);
    finish();
    await pending;
    const count = log.mock.calls.length;
    await vi.advanceTimersByTimeAsync(IMPORT_EXECUTION_LIMITS.heartbeatMs * 2);
    expect(log).toHaveBeenCalledTimes(count);
    expect(
      log.mock.calls.every(([line]) => entry(line).runId === progress.runId),
    ).toBe(true);
  });
});
