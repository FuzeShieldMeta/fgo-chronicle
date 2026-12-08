import { describe, expect, it } from "vitest";
import {
  countImportIssues,
  summariseEventSchedule,
  safeSyncFailure,
} from "../../scripts/lib/event-schedule-monitoring.mjs";
import { checkReconciliationLimits } from "../../scripts/lib/reward-reconciliation.mjs";

describe("schedule monitoring", () => {
  it("separates informational issues without adding unsupported audit-table fields", () => {
    expect(
      countImportIssues([
        { severity: "WARNING" },
        { severity: "ERROR" },
        { severity: "INFO" },
      ]),
    ).toEqual({ warnings: 2, informationalIssues: 1 });
    const report = summariseEventSchedule({
      atlas: { warnings: 19, unresolvedPlayableWarAssociations: 2 },
      fandom: { publication: { warnings: 34, informationalIssues: 45 } },
    });
    expect(report.totals.warningCount).toBe(53);
    expect(report.informational).toEqual({
      atlas: 0,
      masterMissions: 0,
      fandom: 45,
      total: 45,
    });
    expect(report.totals).not.toHaveProperty("informationalCount");
    expect(report.warnings.unresolvedPlayableWars).toBe(2);
  });
  it("reports the original code through nested failure logging errors", () => {
    const original = Object.assign(new Error("private credential"), {
      code: "P2028",
    });
    const wrapped = new AggregateError([
      new AggregateError([original, new Error("private audit")]),
      new Error("private outer audit"),
    ]);
    expect(safeSyncFailure(wrapped)).toBe("Database operation failed (P2028).");
    const cyclic = new AggregateError([]);
    cyclic.errors.push(cyclic);
    expect(safeSyncFailure(cyclic)).not.toContain("private");
  });
  it("whitelists reward breakdown counters", () => {
    const summary = summariseEventSchedule({
      fandom: {
        publication: {
          rewardChangeBreakdown: {
            dateBasisOnly: 451,
            rewardUpdates: 0,
            secret: "private",
          },
        },
      },
    });
    expect(summary.fandom.publication.rewardChangeBreakdown).toEqual({
      dateBasisOnly: 451,
      rewardUpdates: 0,
      newRewards: 0,
      sourceUpdates: 0,
      removedRecords: 0,
    });
    expect(JSON.stringify(summary)).not.toContain("private");
    expect(() =>
      summariseEventSchedule({
        fandom: { publication: { rewardChangeBreakdown: { newRewards: -1 } } },
      }),
    ).toThrow("Invalid synchronisation count");
  });
  it("includes reward change limits without confusing them with event updates", () => {
    const summary = summariseEventSchedule({
      fandom: {
        publication: {
          updated: 0,
          rewardChanges: 412,
          rewardChangeLimit: 250,
          rewardChangeLimitExceeded: true,
        },
      },
    });
    expect(summary.fandom.publication).toMatchObject({
      updated: 0,
      rewardChanges: 412,
      maxRewardChanges: 250,
      rewardChangeLimitExceeded: true,
    });
  });
  it.each(["true", 1, null, {}])(
    "rejects an invalid limit flag %s",
    (value) => {
      expect(() =>
        summariseEventSchedule({
          fandom: { publication: { rewardChangeLimitExceeded: value } },
        }),
      ).toThrow("Invalid synchronisation flag");
    },
  );
  it("reports controlled limit counts without trusting arbitrary error text", () => {
    let failure;
    try {
      checkReconciliationLimits({
        eventChanges: 0,
        rewardChanges: 412,
        maxUpdates: 25,
        maxRewardChanges: 250,
      });
    } catch (error) {
      failure = error;
    }
    if (!(failure instanceof Error)) throw new Error("Expected a limit error.");
    failure.message = "private credential-bearing query";
    expect(safeSyncFailure(failure)).toBe(
      "The sync proposed 412 reward changes. The limit is 250. Inspect a dry run before you raise the limit.",
    );
    expect(
      safeSyncFailure({
        code: "REWARD_CHANGE_LIMIT_EXCEEDED",
        message: "private",
        proposed: 412,
        limit: 250,
      }),
    ).not.toContain("412");
    Object.assign(failure, { proposed: "private" });
    expect(safeSyncFailure(failure)).not.toContain("private");
  });
  it("reports event-update limits with a controlled numeric description", () => {
    let failure;
    try {
      checkReconciliationLimits({
        eventChanges: 26,
        rewardChanges: 0,
        maxUpdates: 25,
        maxRewardChanges: 250,
      });
    } catch (error) {
      failure = error;
    }
    expect(safeSyncFailure(failure)).toBe(
      "The sync proposed 26 updates. The limit is 25. Inspect a dry run before you raise the limit.",
    );
  });
  it("maps counters without counting Atlas fetches or mission associations twice", () => {
    const summary = summariseEventSchedule({
      atlas: {
        fetched: 100,
        selected: 10,
        inserted: 1,
        updated: 2,
        warnings: 3,
        rewardDefinitions: 20,
        unresolvedPlayableWarAssociations: 2,
      },
      masterMissions: {
        fetchedSets: 4,
        selectedLimitedMissions: 5,
        selectedPermanentMissions: 6,
        inserted: 7,
        updated: 8,
        associationUpdates: 8,
        warnings: 1,
        rewardDefinitions: 9,
      },
      fandom: {
        atlasFetched: 100,
        fandomListEntries: 30,
        unresolved: [{}],
        upcoming: [{ status: "MISSING_SOURCE_EVENT" }],
        publication: {
          selected: 11,
          inserted: 12,
          updated: 13,
          warnings: 2,
          rewardDefinitions: 14,
        },
      },
    });
    expect(summary.totals).toMatchObject({
      fetchedCount: 134,
      selectedCount: 32,
      insertedCount: 20,
      updatedCount: 23,
      rewardCount: 43,
      warningCount: 8,
    });
  });
  it("removes text and unknown report fields", () => {
    const summary = summariseEventSchedule({
      atlas: { source: "private" },
      masterMissions: { query: "private" },
      fandom: {
        unresolved: [{ name: "private" }],
        publication: { secret: "private" },
      },
    });
    expect(JSON.stringify(summary)).not.toContain("private");
    expect(summary.totals.warningCount).toBe(1);
  });
  it.each([-1, NaN, Infinity, 1.5, "1", 2147483648])(
    "rejects an invalid counter %s",
    (value) => {
      expect(() =>
        summariseEventSchedule({ atlas: { selected: value } }),
      ).toThrow("Invalid synchronisation count");
    },
  );
  it("uses fixed error descriptions instead of raw names, messages or arbitrary codes", () => {
    expect(
      safeSyncFailure(
        Object.assign(new Error("private"), {
          name: "private",
          code: "private",
        }),
      ),
    ).not.toContain("private");
    expect(safeSyncFailure({ code: "P2028", message: "private" })).toBe(
      "Database operation failed (P2028).",
    );
    expect(safeSyncFailure(new SyntaxError("private"))).toBe(
      "Source data could not be parsed.",
    );
  });
});
