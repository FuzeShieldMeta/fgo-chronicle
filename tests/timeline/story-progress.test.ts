import { describe, expect, it } from "vitest";
import { hasCompletedStory } from "~/app/timeline/_lib/story-progress";
import { englishRewardLabel } from "~/app/timeline/_lib/reward-labels";
import {
  createDefaultPlayerForecastProfile,
  parsePlayerForecastProfile,
} from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  resolveRewardInclusion,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";
import {
  buildIncomeLedger,
  type IncomeContribution,
} from "~/app/timeline/_lib/income-ledger";

const profile = {
  ...createDefaultPlayerForecastProfile("2027-04-08"),
  storyProgress: { mainWarId: 102, optionalWarIds: [] },
};
const reward = {
  id: "story",
  nature: "CONDITIONAL",
  defaultIncluded: false,
  storyWarId: 101,
  storyReleaseAt: new Date("2027-04-09T09:00:00Z"),
};
describe("story progress", () => {
  it("includes earlier main stories without completing optional stories", () => {
    expect(hasCompletedStory(101, profile.storyProgress)).toBe(true);
    expect(hasCompletedStory(201, profile.storyProgress)).toBe(false);
    expect(hasCompletedStory(103, profile.storyProgress)).toBe(false);
    expect(hasCompletedStory(999, profile.storyProgress)).toBeNull();
  });
  it("keeps unknown main progress separate from explicit no progress", () => {
    expect(
      hasCompletedStory(100, { mainWarId: null, optionalWarIds: [] }),
    ).toBeNull();
    expect(hasCompletedStory(100, { mainWarId: 0, optionalWarIds: [] })).toBe(
      false,
    );
  });
  it("accepts old profiles and future catalogue IDs", () => {
    expect(
      parsePlayerForecastProfile(
        createDefaultPlayerForecastProfile("2027-04-08"),
      ),
    ).not.toBeNull();
    expect(
      parsePlayerForecastProfile({
        ...profile,
        storyProgress: { mainWarId: 999, optionalWarIds: [] },
      }),
    ).not.toBeNull();
    expect(
      parsePlayerForecastProfile({
        ...profile,
        storyProgress: { mainWarId: 0, optionalWarIds: [] },
      })?.storyProgress?.mainWarId,
    ).toBeNull();
  });
  it("includes newly available rewards for completed stories", () => {
    expect(
      resolveRewardInclusion(reward, createRewardPreferences(), profile),
    ).toMatchObject({ included: true, inclusionResolved: true });
  });
  it("does not add previously available rewards on top of starting balances", () => {
    expect(
      resolveRewardInclusion(
        { ...reward, storyReleaseAt: new Date("2027-04-08T09:00:00Z") },
        createRewardPreferences(),
        profile,
      ),
    ).toMatchObject({ included: false, inclusionResolved: true });
  });
  it("manual decisions win over progress and starting-balance rules", () => {
    expect(
      resolveRewardInclusion(
        reward,
        setRewardInclusion(createRewardPreferences(), reward.id, false),
        profile,
      ).included,
    ).toBe(false);
    expect(
      resolveRewardInclusion(
        { ...reward, storyReleaseAt: new Date("2020-01-01") },
        setRewardInclusion(createRewardPreferences(), reward.id, true),
        profile,
      ).included,
    ).toBe(true);
  });
  it("does not infer an unmapped servant reward from story progress", () => {
    expect(
      resolveRewardInclusion(
        { ...reward, storyWarId: null },
        createRewardPreferences(),
        profile,
      ),
    ).toEqual({ included: false, inclusionResolved: false });
  });
  it("updates ledger income from the same story decision", () => {
    const contribution: IncomeContribution = {
      ...reward,
      nature: "CONDITIONAL",
      itemType: "HOLY_GRAIL",
      amount: 1,
      expectedAt: reward.storyReleaseAt,
      eligibility: "Clear Orleans.",
      reviewedAt: null,
      rewardSource: {
        id: "source",
        name: "Story reward",
        type: "MASTER_MISSION",
        status: "PROJECTED",
        evidenceUrl: "https://example.com",
        event: null,
      },
    };
    const cell = buildIncomeLedger(
      ["2027-04-08", "2027-04-09"],
      [contribution],
      profile,
      "UTC",
    ).get("2027-04-09:HOLY_GRAIL");
    expect(cell).toMatchObject({
      delta: 1,
      closingBalance: 1,
      hasUnresolvedConditional: false,
    });
  });
});
describe("English reward labels", () => {
  it("translates a Rank Up label using an unambiguous servant name", () => {
    expect(englishRewardLabel("強化クエスト ステンノ 3")).toBe(
      "Stheno — Rank Up Quest 3",
    );
    expect(englishRewardLabel("Clear 強化クエスト ステンノ 3.")).toBe(
      "Complete Stheno — Rank Up Quest 3.",
    );
  });
  it("translates whole-story missions and section labels without changing unknown text", () => {
    expect(
      englishRewardLabel("『第一特異点 邪竜百年戦争 オルレアン』をクリアせよ"),
    ).toBe("Clear Orleans.");
    expect(englishRewardLabel("強化クエスト 未知 3")).toBe(
      "強化クエスト 未知 3",
    );
    expect(
      englishRewardLabel(
        "『第一特異点 邪竜百年戦争 オルレアン』の「第1節」をクリアせよ",
      ),
    ).toBe("Clear section 1 of Orleans.");
  });
});

describe("mixed tile totals after progress changes", () => {
  it("excludes unresolved rewards and recalculates after completing their story", () => {
    const base: IncomeContribution = {
      id: "story-section",
      nature: "CONDITIONAL",
      defaultIncluded: false,
      storyWarId: 101,
      storyReleaseAt: new Date("2027-04-09T09:00:00Z"),
      itemType: "CRYSTALLIZED_LORE",
      amount: 1,
      expectedAt: new Date("2027-04-09T09:00:00Z"),
      eligibility: "Clear section 1 of Orleans.",
      reviewedAt: null,
      rewardSource: {
        id: "source",
        name: "Story section",
        type: "MASTER_MISSION",
        status: "PROJECTED",
        evidenceUrl: "https://example.com",
        event: null,
      },
    };
    const rewards = [
      base,
      {
        ...base,
        id: "event",
        storyWarId: null,
        defaultIncluded: true,
        amount: 3,
      },
    ];
    const days = ["2027-04-08", "2027-04-09"];
    const incomplete = {
      ...profile,
      storyProgress: { mainWarId: 0, optionalWarIds: [] },
    };
    const before = buildIncomeLedger(days, rewards, incomplete, "UTC").get(
      "2027-04-09:CRYSTALLIZED_LORE",
    );
    const after = buildIncomeLedger(days, rewards, profile, "UTC").get(
      "2027-04-09:CRYSTALLIZED_LORE",
    );
    expect(before).toMatchObject({
      delta: 3,
      closingBalance: 3,
      hasUnresolvedConditional: true,
    });
    expect(after).toMatchObject({
      delta: 4,
      closingBalance: 4,
      hasUnresolvedConditional: false,
    });
    const manual = setRewardInclusion(
      createRewardPreferences(),
      base.id,
      false,
    );
    const excluded = buildIncomeLedger(
      days,
      rewards,
      profile,
      "UTC",
      manual,
    ).get("2027-04-09:CRYSTALLIZED_LORE");
    const automatic = buildIncomeLedger(
      days,
      rewards,
      profile,
      "UTC",
      setRewardInclusion(manual, base.id, null),
    ).get("2027-04-09:CRYSTALLIZED_LORE");
    expect(excluded).toMatchObject({
      delta: 3,
      closingBalance: 3,
      hasUnresolvedConditional: false,
    });
    expect(automatic).toMatchObject({
      delta: 4,
      closingBalance: 4,
      hasUnresolvedConditional: false,
    });
  });
});

it("resumes automatic story decisions after clearing a manual override", () => {
  const manual = setRewardInclusion(
    createRewardPreferences(),
    reward.id,
    false,
  );
  const automatic = setRewardInclusion(manual, reward.id, null);
  expect(resolveRewardInclusion(reward, manual, profile).included).toBe(false);
  expect(resolveRewardInclusion(reward, automatic, profile).included).toBe(
    true,
  );
  expect(
    resolveRewardInclusion(reward, automatic, {
      ...profile,
      storyProgress: { mainWarId: 100, optionalWarIds: [] },
    }),
  ).toMatchObject({ included: false, inclusionResolved: false });
});
