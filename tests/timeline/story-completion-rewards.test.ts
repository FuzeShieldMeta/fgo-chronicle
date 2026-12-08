import { describe, expect, it } from "vitest";
import { createDefaultPlayerForecastProfile } from "~/app/timeline/_lib/player-forecast";
import {
  createRewardPreferences,
  resolveRewardInclusion,
  setRewardInclusion,
} from "~/app/timeline/_lib/reward-preferences";

const objective =
  "『奏章Ⅳ 人類裁決法廷 トリニティ・メタトロニオス』をクリアせよ";
const reward = {
  id: "oc4-clear-mission",
  nature: "CONDITIONAL",
  defaultIncluded: false,
  eligibility: objective,
  storyWarId: 405,
  storyReleaseAt: new Date("2027-08-03T09:00:00Z"),
};
const profile = (mainWarId: number | null) => ({
  ...createDefaultPlayerForecastProfile("2026-10-18"),
  storyProgress: { mainWarId, optionalWarIds: [] },
});
const resolve = (mainWarId: number | null, eligibility = objective) =>
  resolveRewardInclusion(
    { ...reward, eligibility },
    createRewardPreferences(),
    profile(mainWarId),
  );

describe("chapter completion mission inclusion", () => {
  it("includes the imported Japanese OC4 mission only once OC4 is complete", () => {
    expect(resolve(404).included).toBe(false);
    expect(resolve(405)).toMatchObject({
      included: true,
      inclusionResolved: true,
    });
    expect(resolve(406).included).toBe(true);
    expect(resolve(null).included).toBe(false);
  });

  it("also recognises the English full-chapter objective", () => {
    expect(resolve(405, "Clear Ordeal Call IV.").included).toBe(true);
    expect(resolve(404, "Clear Ordeal Call IV.").included).toBe(false);
  });

  it("does not infer completion from text without a structured story association", () => {
    for (const eligibility of [
      "『奏章Ⅳ 人類裁決法廷 トリニティ･メタトロニオス』の「第1歌」をクリアせよ",
      "『奏章Ⅳ 人類裁決法廷 トリニティ・メタトロニオス』を開始し、「第1歌」までの進行度を1進めよ",
      "Clear Canto 3 of Ordeal Call IV",
      "Complete Gareth Interlude 1. Requirement: Clear Fuyuki.",
    ]) {
      expect(
        resolveRewardInclusion(
          { ...reward, eligibility, storyWarId: null },
          createRewardPreferences(),
          profile(405),
        ).included,
      ).toBe(false);
    }
  });

  it("does not treat a prerequisite as completion of an optional reward", () => {
    expect(
      resolveRewardInclusion(
        {
          ...reward,
          storyWarId: null,
          eligibility: "Requirement: Clear Ordeal Call IV.",
        },
        createRewardPreferences(),
        profile(405),
      ).included,
    ).toBe(false);
  });

  it("preserves manual choices and restores automatic inclusion", () => {
    const excluded = setRewardInclusion(
      createRewardPreferences(),
      reward.id,
      false,
    );
    expect(
      resolveRewardInclusion(reward, excluded, profile(405)).included,
    ).toBe(false);
    expect(
      resolveRewardInclusion(
        reward,
        setRewardInclusion(excluded, reward.id, null),
        profile(405),
      ).included,
    ).toBe(true);
    const included = setRewardInclusion(
      createRewardPreferences(),
      reward.id,
      true,
    );
    expect(
      resolveRewardInclusion(reward, included, profile(404)).included,
    ).toBe(true);
  });

  it("keeps the default when no story progress has been saved", () => {
    expect(
      resolveRewardInclusion(
        reward,
        createRewardPreferences(),
        createDefaultPlayerForecastProfile("2026-10-18"),
      ).included,
    ).toBe(false);
  });
});
