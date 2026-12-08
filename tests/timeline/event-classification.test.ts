import { describe, expect, it } from "vitest";
import {
  getScheduleBadges,
  getTimelineBarTone,
} from "~/app/timeline/_lib/schedule-badges";
import { timelineLayout } from "~/app/timeline/_lib/timeline-layout-config";
import {
  classifyEventCategory,
  extractAtlasWarId,
  isCampaignSupportTitle,
  isCanonicalMainStoryWarId,
} from "~/shared/event-classification";

describe("event-classification cascade", () => {
  it("classifies Trinity Metatronius Chapter Release as STORY via Atlas War QUEST_CLEAR rewards", () => {
    const result = classifyEventCategory({
      sourceKey: "fandom:JP:page:99999",
      name: "Trinity Metatronius Chapter Release",
      rewardSources: [
        {
          type: "QUEST_CLEAR",
          sourceKey: "atlas:JP:war:405:quest:4000501:projection:NA",
          evidenceUrl: "https://api.atlasacademy.io/nice/JP/war/405",
          rewards: [{ storyWarId: null }],
        },
      ],
    });

    expect(result).toEqual({ category: "STORY", storyWarId: 405 });
    expect(
      getScheduleBadges({
        kind: "EVENT",
        name: "Trinity Metatronius Chapter Release",
        eventCategory: result.category,
      }),
    ).toEqual(["Story"]);
    expect(
      getTimelineBarTone({
        kind: "EVENT",
        name: "Trinity Metatronius Chapter Release",
        eventCategory: result.category,
      }),
    ).toBe("story");
  });

  it("classifies Arc 2 Retrospective and Clear Support campaigns as EVENT, never STORY", () => {
    const retrospective = classifyEventCategory({
      name: "Final Order Project: Arc 2 Retrospective - Ordeal Call I / II / III Edition",
      rewardSources: [
        {
          type: "LIMITED_MISSION",
          sourceKey: "mission:oc-retrospective",
          rewards: [{ storyWarId: 404 }],
        },
      ],
    });
    expect(retrospective).toEqual({ category: "EVENT", storyWarId: null });

    const clearSupport = classifyEventCategory({
      name: "Lostbelt No.7 Clear Support Campaign",
      rewardSources: [
        {
          type: "LIMITED_MISSION",
          sourceKey: "mission:lb7-support",
          rewards: [{ storyWarId: 311 }],
        },
      ],
    });
    expect(clearSupport).toEqual({ category: "EVENT", storyWarId: null });
    expect(
      getScheduleBadges({
        kind: "EVENT",
        name: "Final Order Project: Arc 2 Retrospective - Ordeal Call I / II / III Edition",
        eventCategory: retrospective.category,
      }),
    ).toEqual([]);
    expect(
      getTimelineBarTone({
        kind: "EVENT",
        name: "Lostbelt No.7 Clear Support Campaign",
        eventCategory: clearSupport.category,
      }),
    ).toBe("event");
  });

  it("matches English and Japanese campaign support negative guard patterns", () => {
    for (const title of [
      "Arc 2 Retrospective",
      "Lostbelt No.7 Clear Support Campaign",
      "Ordeal Call IV Pre-Release Campaign",
      "Main Story Countdown Campaign",
      "Recollection Quest Campaign",
      "Final Dash Campaign",
      "Road to 7: Lostbelt No.6",
      "奏章振り返りキャンペーン",
      "クリア応援キャンペーン",
      "開幕直前キャンペーン",
      "カウントダウンキャンペーン",
      "リコレクションクエスト",
      "応援キャンペーン",
    ]) {
      expect(isCampaignSupportTitle(title)).toBe(true);
    }
  });

  it("honours reviewed manifest overrides above automatic signals", () => {
    const forcedStory = classifyEventCategory({
      sourceKey: "atlas:JP:event:80499",
      name: "BB Presents☆Celebrity Summer Experience! (OC III)",
      hasRaid: true,
      overrides: [
        {
          sourceKey: "atlas:JP:event:80499",
          category: "STORY",
          storyWarId: 404,
        },
      ],
    });
    expect(forcedStory).toEqual({ category: "STORY", storyWarId: 404 });

    const forcedEvent = classifyEventCategory({
      sourceKey: "atlas:JP:war:405",
      name: "Special Story Side Notice",
      overrides: [
        {
          sourceKey: "atlas:JP:war:405",
          category: "EVENT",
        },
      ],
    });
    expect(forcedEvent).toEqual({ category: "EVENT", storyWarId: null });
  });

  it("uses StoryChapter war IDs from the shared catalogue, including future chapters", () => {
    const direct = classifyEventCategory({
      sourceKey: "atlas:JP:war:600",
      name: "Part 3 Chapter",
      knownStoryWarIds: new Set([405, 600]),
    });
    expect(direct).toEqual({ category: "STORY", storyWarId: 600 });

    const unknown = classifyEventCategory({
      sourceKey: "atlas:JP:war:9170",
      name: "Seasonal Event",
      knownStoryWarIds: new Set([405, 600]),
    });
    expect(unknown).toEqual({ category: "EVENT", storyWarId: null });
  });

  it("preserves existing Atlas LOTTO and RAID markers", () => {
    expect(
      classifyEventCategory({ name: "Christmas Lottery", hasLottery: true }),
    ).toEqual({ category: "LOTTO", storyWarId: null });
    expect(
      classifyEventCategory({ name: "GUDAGUDA Raid", hasRaid: true }),
    ).toEqual({ category: "RAID", storyWarId: null });
  });

  it("suppresses inline badges on 1-day bars (< 64px inner width) while keeping 2-day bars", () => {
    const oneDayRailWidth =
      timelineLayout.dayWidth - timelineLayout.railHorizontalInset * 2;
    const oneDayInnerWidth =
      oneDayRailWidth - timelineLayout.railLabelHorizontalInset * 2;
    expect(oneDayInnerWidth).toBeLessThan(
      timelineLayout.minimumInlineBadgeInnerWidth,
    );

    const twoDayRailWidth =
      timelineLayout.dayWidth * 2 - timelineLayout.railHorizontalInset * 2;
    const twoDayInnerWidth =
      twoDayRailWidth - timelineLayout.railLabelHorizontalInset * 2;
    expect(twoDayInnerWidth).toBeGreaterThanOrEqual(
      timelineLayout.minimumInlineBadgeInnerWidth,
    );
  });
});

describe("event-classification helper and override branches", () => {
  it("extracts Atlas war IDs safely and rejects invalid or zero IDs", () => {
    expect(extractAtlasWarId(null)).toBeNull();
    expect(extractAtlasWarId("")).toBeNull();
    expect(extractAtlasWarId("atlas:JP:war:0")).toBeNull();
    expect(
      extractAtlasWarId("https://apps.atlasacademy.io/db/JP/war/405/"),
    ).toBe(405);
    expect(extractAtlasWarId("https://example.test/other")).toBeNull();
    expect(isCanonicalMainStoryWarId(null)).toBe(false);
    expect(isCanonicalMainStoryWarId(0)).toBe(false);
  });

  it("matches manifest overrides by sourceKey, case-insensitive name, and storyWarId-only", () => {
    const known = new Set([405, 406]);
    expect(
      classifyEventCategory({
        sourceKey: "custom:key",
        name: "Anything",
        knownStoryWarIds: known,
        overrides: [{ sourceKey: "custom:key", category: "LOTTO" }],
      }),
    ).toEqual({ category: "LOTTO", storyWarId: null });

    expect(
      classifyEventCategory({
        name: "  Special Raid  ",
        knownStoryWarIds: known,
        overrides: [{ name: "special raid", category: "RAID" }],
      }),
    ).toEqual({ category: "RAID", storyWarId: null });

    expect(
      classifyEventCategory({
        name: "Story Override",
        knownStoryWarIds: known,
        overrides: [{ name: "story override", storyWarId: 405 }],
      }),
    ).toEqual({ category: "STORY", storyWarId: 405 });

    expect(
      classifyEventCategory({
        name: "Quest Clear Evidence URL",
        knownStoryWarIds: known,
        overrides: [],
        rewardSources: [
          { type: "LOGIN_BONUS", sourceKey: "atlas:JP:war:405" },
          {
            type: "QUEST_CLEAR",
            evidenceUrl: "https://apps.atlasacademy.io/db/JP/war/406/",
          },
        ],
      }),
    ).toEqual({ category: "STORY", storyWarId: 406 });

    expect(
      classifyEventCategory({
        name: "Quest Clear Reward War ID",
        knownStoryWarIds: known,
        overrides: [],
        rewardSources: [
          { type: "QUEST_CLEAR", rewards: [{ storyWarId: 405 }] },
        ],
      }),
    ).toEqual({ category: "STORY", storyWarId: 405 });

    expect(
      classifyEventCategory({
        name: "Direct Raid",
        hasRaid: true,
        knownStoryWarIds: known,
        overrides: [],
      }),
    ).toEqual({ category: "RAID", storyWarId: null });
    expect(isCampaignSupportTitle("Final Dash Campaign")).toBe(true);
  });
});
