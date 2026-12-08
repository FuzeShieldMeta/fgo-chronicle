import { describe, expect, it } from "vitest";

import { preferAtlasMasterMissions } from "../../scripts/lib/master-mission-precedence.mjs";

/** @param {string} sourceKey @param {number} amount */
function reward(sourceKey, amount) {
  return {
    sourceKey: `${sourceKey}:sq`,
    itemType: "SAINT_QUARTZ",
    amount,
    expectedAt: "2028-09-16T03:59:59.000Z",
    defaultIncluded: true,
  };
}

/** @param {string} sourceKey @param {number} amount @param {string | null} eventSourceKey */
function source(sourceKey, amount, eventSourceKey) {
  return {
    sourceKey,
    eventSourceKey,
    externalEventSourceKey: null,
    type: "MASTER_MISSION",
    rewards: [reward(sourceKey, amount)],
  };
}

describe("Master Mission source precedence", () => {
  it("uses the more complete Atlas cluster for the same campaign", () => {
    const fandom = {
      events: [
        {
          sourceKey: "fandom:event:35m",
          startsAt: "2028-09-02T09:00:00.000Z",
        },
      ],
      rewardSources: [
        source("fandom:mm:1", 4, "fandom:event:35m"),
        source("fandom:mm:2", 6, "fandom:event:35m"),
      ],
    };
    const atlas = {
      rewardSources: [
        {
          ...source("atlas:mm:1", 30, null),
          sourceStartsAt: "2028-09-02T09:00:00.000Z",
        },
      ],
    };

    const result = preferAtlasMasterMissions(fandom, atlas, []);

    expect(result.dataset.rewardSources).toEqual([]);
    expect(result.masterMissionAssociations).toEqual([
      {
        rewardSourceKey: "atlas:mm:1",
        eventSourceKey: "fandom:event:35m",
      },
    ]);
    expect(result.report).toEqual({
      suppressedFandomRewardSources: 2,
      suppressedFandomRewardDefinitions: 2,
      associatedAtlasRewardSources: 1,
      ambiguousAtlasRewardSources: 0,
    });
  });

  it("does not remove a mission from a different campaign on the same reward day", () => {
    const fandom = {
      events: [
        {
          sourceKey: "fandom:event:other",
          startsAt: "2028-09-03T09:00:00.000Z",
        },
      ],
      rewardSources: [source("fandom:mm:other", 10, "fandom:event:other")],
    };
    const atlas = {
      rewardSources: [
        {
          ...source("atlas:mm:1", 30, null),
          sourceStartsAt: "2028-09-02T09:00:00.000Z",
        },
      ],
    };

    expect(
      preferAtlasMasterMissions(fandom, atlas, []).dataset.rewardSources,
    ).toHaveLength(1);
  });

  it("does not guess when the same Atlas cluster matches two campaigns", () => {
    const fandom = {
      events: [
        {
          sourceKey: "fandom:event:first",
          startsAt: "2028-09-02T09:00:00.000Z",
        },
        {
          sourceKey: "fandom:event:second",
          startsAt: "2028-09-02T12:00:00.000Z",
        },
      ],
      rewardSources: [
        source("fandom:mm:first", 5, "fandom:event:first"),
        source("fandom:mm:second", 5, "fandom:event:second"),
      ],
    };
    const atlas = {
      rewardSources: [
        {
          ...source("atlas:mm:ambiguous", 10, null),
          sourceStartsAt: "2028-09-02T09:00:00.000Z",
        },
      ],
    };

    const result = preferAtlasMasterMissions(fandom, atlas, []);

    expect(result.dataset.rewardSources).toEqual([]);
    expect(result.masterMissionAssociations).toEqual([]);
    expect(result.ambiguousRewardSourceKeys).toEqual(["atlas:mm:ambiguous"]);
    expect(result.report).toMatchObject({
      associatedAtlasRewardSources: 0,
      ambiguousAtlasRewardSources: 1,
    });
  });
});
