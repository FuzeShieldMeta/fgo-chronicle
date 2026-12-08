import { describe, expect, it, vi } from "vitest";
import {
  buildStoryCatalogue,
  reconcileStoryCatalogue,
} from "../../scripts/lib/story-catalogue.mjs";
import { storyMissionRequirement } from "../../scripts/lib/story-mission-requirements.mjs";
const war = {
  id: 999,
  flags: ["mainScenario"],
  originalLongName: "New story",
  longName: "New story",
  lastQuestId: 9990010,
  priority: 999,
  spots: [
    {
      quests: [
        {
          id: 9990001,
          type: "main",
          warId: 999,
          chapterId: 999,
          chapterSubId: 1,
        },
        {
          id: 9990010,
          type: "main",
          warId: 999,
          chapterId: 999,
          chapterSubId: 10,
        },
      ],
    },
  ],
};
describe("automatic story discovery", () => {
  it("adds unknown stories and maps their section missions without label overrides", () => {
    expect(buildStoryCatalogue([war]).chapters[0]).toMatchObject({
      warId: 999,
      name: "New story",
      optional: false,
    });
    expect(
      storyMissionRequirement(
        {
          conds: [
            {
              missionProgressType: "clear",
              condType: "questClear",
              targetNum: 1,
              targetIds: [9990001],
            },
          ],
        },
        [war],
      ),
    ).toEqual({ warId: 999, name: "New story" });
  });
  it("ignores folders and shortcuts, and reports missing quest detail", () => {
    const result = buildStoryCatalogue([
      war,
      { ...war, id: 998, lastQuestId: 0 },
      { ...war, id: 997, flags: ["mainScenario", "areaBoardShortcut"] },
    ]);
    expect(result.chapters).toHaveLength(1);
    expect(buildStoryCatalogue([{ ...war, spots: [] }]).warnings).toHaveLength(
      1,
    );
  });
  it("rejects ambiguous canonical final quests", () => {
    expect(() => buildStoryCatalogue([war, { ...war, id: 998 }])).toThrow(
      "Ambiguous",
    );
  });
  it("publishes idempotently, keeps dry runs read-only and holds identity changes", async () => {
    const rows = /** @type {Array<Record<string, any>>} */ ([]);
    const db = {
      storyChapter: {
        findMany: async () => rows,
        upsert: vi.fn(async ({ create }) => {
          rows.push(create);
        }),
      },
    };
    const catalogue = buildStoryCatalogue([war]);
    expect(
      await reconcileStoryCatalogue(db, catalogue, { dryRun: true }),
    ).toMatchObject({ changes: 1 });
    expect(db.storyChapter.upsert).not.toHaveBeenCalled();
    await reconcileStoryCatalogue(db, catalogue, { dryRun: false });
    expect(
      await reconcileStoryCatalogue(db, catalogue, { dryRun: false }),
    ).toMatchObject({ changes: 0 });
    const changed = buildStoryCatalogue([
      { ...war, originalLongName: "Changed" },
    ]);
    expect(
      await reconcileStoryCatalogue(db, changed, { dryRun: true }),
    ).toMatchObject({ limitExceeded: true });
    await expect(
      reconcileStoryCatalogue(db, changed, { dryRun: false }),
    ).rejects.toThrow("need review");
  });
});
