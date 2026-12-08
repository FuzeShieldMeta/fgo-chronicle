import { describe, expect, it } from "vitest";
import { storyMissionRequirement } from "../../scripts/lib/story-mission-requirements.mjs";
const war = {
  id: 101,
  flags: ["mainScenario"],
  lastQuestId: 1000115,
  originalLongName: "第一特異点\n邪竜百年戦争 オルレアン",
  spots: [
    {
      quests: [
        {
          id: 1000101,
          type: "main",
          warId: 101,
          chapterId: 1,
          chapterSubId: 1,
        },
        {
          id: 1000115,
          type: "main",
          warId: 101,
          chapterId: 1,
          chapterSubId: 15,
        },
        {
          id: 93000101,
          type: "free",
          warId: 101,
          chapterId: 1,
          chapterSubId: 1,
        },
      ],
    },
  ],
};
const clear = {
  missionProgressType: "clear",
  condType: "questClear",
  targetNum: 1,
  targetIds: [1000115],
};
describe("story mission requirements", () => {
  it("maps a verified final quest with supported opening conditions", () => {
    expect(
      storyMissionRequirement(
        {
          conds: [
            {
              ...clear,
              missionProgressType: "openCondition",
              targetIds: [1000101],
            },
            clear,
          ],
        },
        [war],
      ),
    ).toEqual({ warId: 101, name: "Orleans" });
  });
  it("holds free-quest, composite and unknown conditions for manual decisions", () => {
    for (const conds of [
      [{ ...clear, targetIds: [93000101] }],
      [clear, clear],
      [{ ...clear, condType: "questClearNum" }],
      [clear, { ...clear, missionProgressType: "start", targetIds: [999] }],
      [null],
    ])
      expect(storyMissionRequirement({ conds }, [war])).toBeNull();
  });
  it("encapsulates a section mission under the completed story", () => {
    expect(
      storyMissionRequirement({ conds: [{ ...clear, targetIds: [1000101] }] }, [
        war,
      ]),
    ).toEqual({ warId: 101, name: "Orleans" });
  });
  it("rejects a changed source story identity", () => {
    expect(
      storyMissionRequirement({ conds: [clear] }, [
        { ...war, originalLongName: "Other" },
      ]),
    ).toBeNull();
    expect(storyMissionRequirement({ conds: [clear] }, [])).toBeNull();
  });
  it("accepts all-of prerequisites from verified earlier main chapters", () => {
    const earlier = {
      ...war,
      id: 102,
      lastQuestId: 1000215,
      originalLongName: "第二特異点\n永続狂気帝国 セプテム",
    };
    const target = {
      ...war,
      id: 405,
      lastQuestId: 4000529,
      originalLongName: "奏章Ⅳ 人類裁決法廷 トリニティ・メタトロニオス",
    };
    const conds = [
      {
        ...clear,
        missionProgressType: "start",
        targetIds: [1000115, 1000215],
        targetNum: 2,
      },
      { ...clear, targetIds: [4000529] },
    ];
    expect(
      storyMissionRequirement({ conds }, [war, earlier, target])?.warId,
    ).toBe(405);
    expect(
      storyMissionRequirement(
        { conds: [{ ...conds[0], targetNum: 1 }, conds[1]] },
        [war, earlier, target],
      ),
    ).toBeNull();
    expect(
      storyMissionRequirement(
        { conds: [{ ...conds[0], targetIds: [1000115, 999] }, conds[1]] },
        [war, earlier, target],
      ),
    ).toBeNull();
    expect(
      storyMissionRequirement(
        { conds: [{ ...conds[0], targetIds: [1000115, 1000115] }, conds[1]] },
        [war, earlier, target],
      ),
    ).toBeNull();
  });
  it("accepts a verified chapter-start condition alongside its main quest", () => {
    const start = {
      ...clear,
      condType: "missionConditionDetail",
      targetIds: [10549],
      details: [
        {
          id: 10549,
          missionCondType: 32,
          logicType: 1,
          targetIds: [101],
          addTargetIds: [],
          targetQuestIndividualities: [],
          targetEventIds: [],
          conditionLinkType: "masterMissionStart",
        },
      ],
    };
    expect(
      storyMissionRequirement({ conds: [clear, start] }, [war])?.warId,
    ).toBe(101);
    for (const change of [
      { targetIds: [102] },
      { missionCondType: 28 },
      { logicType: 2 },
      { addTargetIds: [1] },
      { targetQuestIndividualities: [1] },
      { targetEventIds: [1] },
      { conditionLinkType: "other" },
    ]) {
      const unsafe = {
        ...start,
        details: [{ ...start.details[0], ...change }],
      };
      expect(
        storyMissionRequirement({ conds: [clear, unsafe] }, [war]),
      ).toBeNull();
    }
  });
});
