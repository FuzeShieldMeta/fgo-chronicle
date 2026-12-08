import { describe, expect, it } from "vitest";

import { buildPlannerChangeMarkers } from "~/app/timeline/_lib/planner-change-markers";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";
import type { IncomeLedgerCell } from "~/app/timeline/_lib/income-ledger";

describe("buildPlannerChangeMarkers", () => {
  it("marks days, entries, and resource cells across ledger overrides, summon sessions, and undated/deferred rewardDetails", () => {
    const ledgerCell = {
      key: "2027-07-04:SAINT_QUARTZ",
      day: "2027-07-04",
      contributions: [
        {
          id: "override-in-ledger",
          rewardSource: { event: { id: "ev-1" } },
        },
        {
          id: "unmodified-in-ledger",
          rewardSource: { event: null },
        },
      ],
    } as unknown as IncomeLedgerCell;

    const session = createSummonSession(
      {
        day: "2027-07-04",
        status: "PLANNED",
        banner: { id: "bn-1", name: "Anniv", lineupKey: "l-1" },
        target: {
          servantId: 1,
          name: "Target",
          startingNp: 0,
          rate: 0.008,
          rateKind: "STANDARD_PRESET",
          rateEvidenceUrl: null,
          guaranteedEligible: true,
        },
        spending: {
          multis: 1,
          quartzSingles: 0,
          tickets: 2,
          fragmentsConverted: 7,
        },
        startingGuaranteedCount: 0,
        startingBonusCount: 0,
        result: null,
      },
      { id: "sess-1", now: "2027-01-01T00:00:00Z" },
    );

    const result = buildPlannerChangeMarkers({
      ledgerCells: new Map([[ledgerCell.key, ledgerCell]]),
      preferences: {
        version: 1,
        includedByRewardId: {
          "override-in-ledger": false,
          "override-deferred": true,
          "override-undated": true,
        },
      },
      sessions: [session],
      timeZone: "UTC",
      rewardDetails: [
        // Already resolved in ledgerCells -> skipped
        {
          id: "override-in-ledger",
          name: "Already resolved",
          amount: 10,
          itemType: "SAINT_QUARTZ",
          expectedAt: new Date("2027-07-04T00:00:00Z"),
          expectedAtPrecision: "DATE_ONLY",
          event: {
            key: "event:ev-1",
            name: "Ev 1",
            startsAt: new Date("2027-07-04T00:00:00Z"),
            startsAtPrecision: "DATE_ONLY",
          },
        },
        // Not in preferences -> skipped
        {
          id: "unrelated-detail",
          name: "Unrelated",
          amount: 1,
          itemType: "SAINT_QUARTZ",
          expectedAt: new Date("2027-07-05T00:00:00Z"),
          expectedAtPrecision: "DATE_ONLY",
          event: null,
        },
        // Deferred dated reward with event
        {
          id: "override-deferred",
          name: "Deferred",
          amount: 3,
          itemType: "SUMMON_TICKET",
          expectedAt: new Date("2027-07-10T04:00:00Z"),
          expectedAtPrecision: "EXACT",
          event: {
            key: "event:ev-2",
            name: "Ev 2",
            startsAt: new Date("2027-07-10T04:00:00Z"),
            startsAtPrecision: "EXACT",
          },
        },
        // Undated reward without event
        {
          id: "override-undated",
          name: "Undated",
          amount: 1,
          itemType: "HOLY_GRAIL",
          expectedAt: null,
          expectedAtPrecision: "DATE_ONLY",
          event: null,
        },
      ],
    });

    expect(result.days.get("2027-07-04")).toEqual({
      reward: true,
      summon: true,
    });
    expect(result.days.get("2027-07-10")).toEqual({
      reward: true,
      summon: false,
    });
    expect(result.entries.get("event:ev-1")).toEqual({
      reward: true,
      summon: false,
    });
    expect(result.entries.get("event:ev-2")).toEqual({
      reward: true,
      summon: false,
    });
    expect(result.entries.get("banner:bn-1")).toEqual({
      reward: false,
      summon: true,
    });
    expect(result.cells.get("2027-07-04:SAINT_QUARTZ")).toEqual({
      reward: true,
      summon: true,
    });
    expect(result.cells.get("2027-07-04:SUMMON_TICKET")).toEqual({
      reward: false,
      summon: true,
    });
    expect(result.cells.get("2027-07-04:SAINT_QUARTZ_FRAGMENT")).toEqual({
      reward: false,
      summon: true,
    });
    expect(result.cells.get("2027-07-10:SUMMON_TICKET")).toEqual({
      reward: true,
      summon: false,
    });
  });
});
