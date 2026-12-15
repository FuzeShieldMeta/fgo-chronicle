import { describe, expect, it } from "vitest";
import {
  classifyExcludedReward,
  filterExcludedRewardGroups,
  formatExcludedEligibility,
  formatExcludedGroupBadge,
  groupExcludedRewards,
  sortExcludedRewardGroups,
} from "~/app/timeline/_lib/excluded-rewards";
import type { IncomeLedgerCell } from "~/app/timeline/_lib/income-ledger";
import {
  createRewardPreferences,
  setRewardInclusions,
} from "~/app/timeline/_lib/reward-preferences";

describe("classifyExcludedReward", () => {
  it("classifies default-excluded rewards purely from generic metadata and eligibility copy", () => {
    expect(
      classifyExcludedReward({
        sourceType: "QUEST_CLEAR",
        sourceName: "Rank Up Quest: Altria Pendragon",
        eligibility: "Clear Rank Up Quest: Altria Pendragon.",
      }),
    ).toBe("SERVANT_OWNERSHIP");

    expect(
      classifyExcludedReward({
        sourceType: "QUEST_CLEAR",
        sourceName: "Edmond Dantès: Interlude 1",
        eligibility:
          "Complete Edmond Dantès Interlude 1. Temporarily playable during this campaign without owning the Servant (already claimed if cleared previously).",
      }),
    ).toBe("TEMPORARY_INTERLUDE");

    expect(
      classifyExcludedReward({
        sourceType: "QUEST_CLEAR",
        sourceName: "Mad Roland ~Naked Death Dubai~",
        eligibility:
          "Clear Mad Roland ~Naked Death Dubai~. Already claimed if you completed the limited-time Ordeal Call III event run.",
      }),
    ).toBe("PRIOR_LIMITED_RUN");

    expect(
      classifyExcludedReward({
        sourceType: "MASTER_MISSION",
        sourceName: "Unlock 9 Berserker-class Grand Score Signs",
        eligibility: "Unlock 9 Berserker-class Grand Score Signs",
      }),
    ).toBe("GRAND_DUEL_PROGRESSION");

    expect(
      classifyExcludedReward({
        sourceType: "MASTER_MISSION",
        sourceName: "Reach Bond Lv. 10 with 15 Servants",
        eligibility: "Reach Bond Lv. 10 with 15 Servants",
      }),
    ).toBe("ACCOUNT_MILESTONES");
  });
});

describe("groupExcludedRewards and setRewardInclusions", () => {
  it("groups, ranks by total SQ descending, and tracks overrides and pending counts", () => {
    const cells = new Map<string, IncomeLedgerCell>([
      [
        "2027-07-04:SAINT_QUARTZ",
        {
          key: "2027-07-04:SAINT_QUARTZ",
          day: "2027-07-04",
          itemType: "SAINT_QUARTZ",
          delta: 0,
          incomeDelta: 0,
          sessionDelta: 0,
          sessionChanges: [],
          closingBalance: 300,
          hasUnresolvedConditional: true,
          contributions: [
            {
              id: "r-bond",
              amount: 10,
              itemType: "SAINT_QUARTZ",
              expectedAt: new Date("2027-07-04T00:00:00Z"),
              nature: "CONDITIONAL",
              eligibility: "Reach Bond Lv. 10 with 15 Servants",
              defaultIncluded: false,
              reviewedAt: null,
              included: false,
              inclusionResolved: false,
              rewardSource: {
                id: "rs-bond",
                name: "Reach Bond Lv. 10 with 15 Servants",
                type: "MASTER_MISSION",
                status: "PROJECTED",
                evidenceUrl: "https://example.com/bond",
                event: null,
              },
            },
            {
              id: "r-rankup",
              amount: 2,
              itemType: "SAINT_QUARTZ",
              expectedAt: new Date("2027-07-04T00:00:00Z"),
              nature: "CONDITIONAL",
              eligibility: "Clear Rank Up Quest: Kama.",
              defaultIncluded: false,
              reviewedAt: null,
              included: true,
              inclusionResolved: true,
              rewardSource: {
                id: "rs-rankup",
                name: "Rank Up Quest: Kama",
                type: "QUEST_CLEAR",
                status: "PROJECTED",
                evidenceUrl: "https://example.com/kama",
                event: { id: "ev-1", name: "Ordeal Call I Clear Support" },
              },
            },
            {
              id: "r-included",
              amount: 30,
              itemType: "SAINT_QUARTZ",
              expectedAt: new Date("2027-07-04T00:00:00Z"),
              nature: "DETERMINISTIC",
              eligibility: null,
              defaultIncluded: true,
              reviewedAt: null,
              included: true,
              inclusionResolved: true,
              rewardSource: {
                id: "rs-login",
                name: "Anniversary Login Bonus",
                type: "LOGIN_BONUS",
                status: "PROJECTED",
                evidenceUrl: "https://example.com/login",
                event: null,
              },
            },
          ],
        },
      ],
    ]);

    const prefs = setRewardInclusions(createRewardPreferences(), [
      { rewardId: "r-rankup", included: true },
    ]);
    const groups = groupExcludedRewards(cells, prefs);

    expect(groups).toHaveLength(2);
    // Ranked by total SQ descending: Account Milestones (10 SQ) before Servant Ownership (2 SQ)
    expect(groups[0]!.id).toBe("ACCOUNT_MILESTONES");
    expect(groups[0]!.totalSq).toBe(10);
    expect(groups[0]!.pendingCount).toBe(1);
    expect(groups[0]!.includedCount).toBe(0);

    expect(groups[1]!.id).toBe("SERVANT_OWNERSHIP");
    expect(groups[1]!.totalSq).toBe(2);
    expect(groups[1]!.pendingCount).toBe(0);
    expect(groups[1]!.includedCount).toBe(1);
    expect(groups[1]!.overrideCount).toBe(1);

    const cleared = setRewardInclusions(prefs, [
      { rewardId: "r-rankup", included: null },
    ]);
    expect(cleared.includedByRewardId).toEqual({});

    expect(filterExcludedRewardGroups(groups, "pending")).toHaveLength(1);
    expect(filterExcludedRewardGroups(groups, "included")).toHaveLength(1);
    expect(sortExcludedRewardGroups(groups, "soonest")).toHaveLength(2);
    expect(formatExcludedGroupBadge(groups[0]!)).toBe("10 SQ");
    expect(
      formatExcludedEligibility(
        "Rank Up Quest: Kama",
        "Clear Rank Up Quest: Kama.",
      ),
    ).toBeNull();
    expect(
      formatExcludedEligibility(
        "Mad Roland ~Naked Death Dubai~",
        "Clear Mad Roland ~Naked Death Dubai~. Already claimed if you completed the limited-time Ordeal Call III event run.",
      ),
    ).toBe(
      "Already claimed if you completed the limited-time Ordeal Call III event run.",
    );
  });
});
