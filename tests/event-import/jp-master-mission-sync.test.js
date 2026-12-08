import { describe, expect, it } from "vitest";

import {
  buildProjectedMasterMissionDataset,
  parseAtlasMasterMissionExport,
} from "../../scripts/lib/jp-master-mission-sync.mjs";

const asOf = new Date("2026-09-06T00:00:00.000Z");

function mission(overrides = {}) {
  return {
    id: 100,
    type: "limited",
    name: "Clear the new chapter",
    detail: "Clear the new chapter",
    startedAt: 1_756_896_000,
    endedAt: 1_758_105_599,
    gifts: [{ id: 1, type: "item", objectId: 2, num: 3 }],
    conds: [],
    ...overrides,
  };
}

/** @param {Array<Record<string, any>>} missions */
function missionSet(missions) {
  return {
    id: 20,
    startedAt: 1_756_896_000,
    endedAt: 1_758_105_599,
    closedAt: 1_758_105_599,
    missions,
  };
}

/** @param {Array<Record<string, any>>} missions */
function build(missions) {
  return buildProjectedMasterMissionDataset([missionSet(missions)], {
    asOf,
    retrievedAt: "2026-09-06T01:00:00.000Z",
    contentHash: "sha256:test",
  });
}

describe("JP Master Mission projection", () => {
  it("publishes OC4 story metadata from its quest prerequisites, not its title", () => {
    const chapters = [
      [402, 4000217, "奏章Ⅰ 虚数羅針内界 ペーパームーン"],
      [403, 4000326, "奏章Ⅱ 不可逆廃棄孔 イド"],
      [404, 4000426, "奏章Ⅲ 新霊長後継戦 アーキタイプ・インセプション"],
      [405, 4000529, "奏章Ⅳ 人類裁決法廷 トリニティ・メタトロニオス"],
    ].map(([id, lastQuestId, originalLongName]) => ({
      id,
      lastQuestId,
      originalLongName,
      flags: ["mainScenario"],
    }));
    /** @param {string} missionProgressType @param {number[]} targetIds @param {number} [targetNum] */
    const quest = (missionProgressType, targetIds, targetNum = 1) => ({
      missionProgressType,
      condType: "questClear",
      targetIds,
      targetNum,
    });
    const dataset = buildProjectedMasterMissionDataset(
      [
        missionSet([
          mission({
            type: "extra",
            name: "An untranslated objective",
            conds: [
              quest("openCondition", [4000217]),
              quest("start", [4000326, 4000426], 2),
              quest("clear", [4000529]),
            ],
          }),
        ]),
      ],
      {
        asOf,
        retrievedAt: asOf.toISOString(),
        contentHash: "sha256:test",
        rawWars: chapters,
      },
    );
    expect(dataset.rewardSources[0]?.rewards[0]).toMatchObject({
      storyWarId: 405,
      storyReleaseAt: "2027-09-03T10:40:00.000Z",
      defaultIncluded: false,
      eligibility: "Clear the new chapter",
    });
  });
  it("publishes limited missions at their projected deadline and includes them by default", () => {
    const dataset = build([mission()]);

    expect(dataset.rewardSources).toHaveLength(1);
    expect(dataset.rewardSources[0]).toMatchObject({
      type: "MASTER_MISSION",
      status: "PROJECTED",
      eventSourceKey: null,
      rewards: [
        expect.objectContaining({
          itemType: "SAINT_QUARTZ",
          amount: 3,
          expectedAt: "2027-09-17T10:39:59.000Z",
          nature: "CONDITIONAL",
          defaultIncluded: true,
          reviewedAt: null,
        }),
      ],
    });
    expect(dataset.stats).toMatchObject({
      selectedLimitedMissions: 1,
      selectedPermanentMissions: 0,
      omittedWeeklyMissions: 0,
    });
  });

  it("dates permanent missions at release and excludes them by default", () => {
    const dataset = build([
      mission({
        id: 101,
        type: "extra",
        name: "Complete a Rank Up Quest",
        endedAt: 1_893_423_600,
      }),
    ]);

    expect(dataset.rewardSources[0]?.rewards[0]).toMatchObject({
      expectedAt: "2027-09-03T10:40:00.000Z",
      defaultIncluded: false,
    });
    expect(dataset.stats.selectedPermanentMissions).toBe(1);
  });

  it("leaves weekly missions to the recurring-income rules", () => {
    const dataset = build([
      mission({
        id: 102,
        type: "weekly",
        gifts: [{ id: 2, type: "item", objectId: 16, num: 3 }],
      }),
    ]);

    expect(dataset.rewardSources).toEqual([]);
    expect(dataset.stats.omittedWeeklyMissions).toBe(1);
    expect(dataset.issues).toEqual([]);
  });

  it("warns instead of silently importing a tracked reward under an unknown structure", () => {
    const raw = /** @type {Record<string, any>} */ (missionSet([]));
    raw.unrecognised = {
      gifts: [{ id: 9, type: "item", objectId: 4001, num: 1 }],
    };
    const dataset = buildProjectedMasterMissionDataset([raw], {
      asOf,
      retrievedAt: "2026-09-06T01:00:00.000Z",
      contentHash: "sha256:test",
    });

    expect(dataset.stats.unknownGiftLocations).toBe(1);
    expect(dataset.issues[0]).toMatchObject({ severity: "WARNING" });
  });

  it("rejects a malformed nested gift", () => {
    expect(() =>
      parseAtlasMasterMissionExport([
        missionSet([
          mission({ gifts: [{ id: 1, type: "item", objectId: 2 }] }),
        ]),
      ]),
    ).toThrow("num");
  });
});
