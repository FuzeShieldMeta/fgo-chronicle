import { describe, expect, it } from "vitest";

import { englishRewardLabel } from "~/app/timeline/_lib/reward-labels";
import {
  getScheduleBadges,
  getTimelineBarTone,
  isPaidScheduleTitle,
} from "~/app/timeline/_lib/schedule-badges";
import servants from "~/data/atlas-servant-names.json";
import chapters from "~/data/story-chapters.json";

describe("schedule-badges and tones", () => {
  it("detects paid titles, badges, and bar tones across events and banners", () => {
    expect(isPaidScheduleTitle("New Year 2027 Lucky Bag Summon")).toBe(true);
    expect(isPaidScheduleTitle("福袋召喚")).toBe(true);
    expect(isPaidScheduleTitle("Standard Pickup Summon")).toBe(false);

    expect(
      getScheduleBadges({
        kind: "BANNER",
        name: "GSSR Campaign",
        format: "STANDARD",
      }),
    ).toEqual(["Paid SQ"]);
    expect(
      getScheduleBadges({
        kind: "BANNER",
        name: "Regular Banner",
        format: "LUCKY_BAG",
      }),
    ).toEqual(["Paid SQ"]);
    expect(
      getScheduleBadges({
        kind: "EVENT",
        name: "Lotto + Raid",
        hasLottery: true,
        hasRaid: true,
        eventCategory: "STORY",
      }),
    ).toEqual(["Lotto", "Raid", "Story"]);

    expect(
      getTimelineBarTone({
        kind: "BANNER",
        name: "Destiny Order",
        format: "DESTINY_ORDER",
      }),
    ).toBe("paid");
    expect(
      getTimelineBarTone({
        kind: "BANNER",
        name: "Pickup",
        format: "STANDARD",
      }),
    ).toBe("standard");
    expect(
      getTimelineBarTone({
        kind: "EVENT",
        name: "Main Story",
        eventCategory: "STORY",
      }),
    ).toBe("story");
    expect(
      getTimelineBarTone({ kind: "EVENT", name: "Lotto", hasLottery: true }),
    ).toBe("lotto");
    expect(
      getTimelineBarTone({ kind: "EVENT", name: "Raid", hasRaid: true }),
    ).toBe("raid");
    expect(getTimelineBarTone({ kind: "EVENT", name: "Regular Event" })).toBe(
      "event",
    );
  });
});

describe("englishRewardLabel", () => {
  it("translates rank-up quests, story sections, story clears, nested Clear wrappers, and preserves unknown labels", () => {
    const [jpServant, enServant] = Object.entries(servants.names)[0]!;
    expect(englishRewardLabel(`強化クエスト ${jpServant}`)).toBe(
      `${enServant} — Rank Up Quest`,
    );
    expect(englishRewardLabel(`強化クエスト ${jpServant} 2`)).toBe(
      `${enServant} — Rank Up Quest 2`,
    );
    expect(englishRewardLabel("強化クエスト UnknownServantXYZ")).toBe(
      "強化クエスト UnknownServantXYZ",
    );

    const chapter = chapters[0]!;
    expect(
      englishRewardLabel(`『${chapter.originalName}』の「第3節」をクリアせよ`),
    ).toBe(`Clear section 3 of ${chapter.name}.`);
    expect(englishRewardLabel(`『${chapter.originalName}』をクリアせよ`)).toBe(
      `Clear ${chapter.name}.`,
    );
    expect(englishRewardLabel(`Clear 強化クエスト ${jpServant}.`)).toBe(
      `Complete ${enServant} — Rank Up Quest.`,
    );
    expect(englishRewardLabel("Clear Unmatched Label.")).toBe(
      "Clear Unmatched Label.",
    );
    expect(englishRewardLabel("Login Bonus Day 1")).toBe("Login Bonus Day 1");
  });
});
