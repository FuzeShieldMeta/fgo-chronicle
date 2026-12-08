import { describe, expect, it } from "vitest";

import {
  normalizeAtlasEvent,
  normalizeAtlasWarRewards,
} from "../../scripts/lib/atlas-event-adapter.mjs";

const eventOptions = {
  region: "JP",
  retrievedAt: "2026-09-06T00:00:00.000Z",
  contentHash: "sha256:event",
  family: { sourceKey: "atlas:JP:event:1:family", name: "Test event" },
};

/** @param {Array<Record<string, any>>} boxes @param {boolean} [limited] */
function eventWithLottery(boxes, limited = false) {
  return {
    id: 1,
    name: "Test lottery event",
    startedAt: 1_719_572_400,
    endedAt: 1_720_083_600,
    rewards: [],
    missions: [],
    shop: [],
    lotteries: [{ id: 11, limited, boxes }],
  };
}

describe("Atlas event-war reward extraction", () => {
  it("extracts tracked quest gifts and recognises Japanese challenge quests", () => {
    const result = normalizeAtlasWarRewards(
      {
        id: 9170,
        spots: [
          {
            quests: [
              {
                id: 94098701,
                name: "Section 1",
                originalName: "第1節",
                openedAt: 1_719_572_400,
                gifts: [{ type: "item", objectId: 2, num: 1 }],
              },
              {
                id: 94098901,
                name: "【高難易度】Welcome to Ahnenerbe!",
                originalName: "【高難易度】アーネンエルベへようこそ！",
                openedAt: 1_720_083_600,
                gifts: [{ type: "item", objectId: 6999, num: 1 }],
              },
            ],
          },
        ],
      },
      {
        region: "JP",
        retrievedAt: "2026-09-06T00:00:00.000Z",
        contentHash: "sha256:war",
        eventId: 80480,
        eventSourceKey: "atlas:JP:event:80480:projection:NA",
      },
    );

    expect(result.rewardSources).toEqual([
      expect.objectContaining({
        type: "QUEST_CLEAR",
        rewards: [
          expect.objectContaining({
            itemType: "SAINT_QUARTZ",
            amount: 1,
            nature: "CONDITIONAL",
            defaultIncluded: true,
          }),
        ],
      }),
      expect.objectContaining({
        type: "CHALLENGE_QUEST",
        rewards: [
          expect.objectContaining({
            itemType: "CRYSTALLIZED_LORE",
            amount: 1,
            nature: "CONDITIONAL",
            defaultIncluded: true,
          }),
        ],
      }),
    ]);
  });

  it("extracts phase-present rewards from event quests", () => {
    const result = normalizeAtlasWarRewards(
      {
        id: 8397,
        spots: [
          {
            quests: [
              {
                id: 94145802,
                name: "Section 2",
                type: "main",
                flags: [],
                openedAt: 1_751_533_200,
                gifts: [{ type: "item", objectId: 2, num: 1 }],
                presents: [
                  {
                    phase: 2,
                    condType: "none",
                    gifts: [{ type: "item", objectId: 4001, num: 1 }],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        region: "JP",
        retrievedAt: "2026-09-06T00:00:00.000Z",
        contentHash: "sha256:war",
        eventId: 80549,
        eventSourceKey: "atlas:JP:event:80549:projection:NA",
        eventStartsAt: 1_751_454_000,
        eventEndsAt: 1_752_465_599,
      },
    );

    expect(result.rewardSources).toContainEqual(
      expect.objectContaining({
        sourceKey: "atlas:80549:quest:94145802:present:2:0",
        type: "QUEST_CLEAR",
        rewards: [
          expect.objectContaining({
            itemType: "SUMMON_TICKET",
            amount: 1,
            expectedAt: "2025-07-03T09:00:00.000Z",
          }),
        ],
      }),
    );
    expect(result.audit).toEqual(
      expect.objectContaining({
        questPresentLocations: 1,
        unknownGiftLocations: 0,
      }),
    );
  });

  it("imports only selection quests released inside the event window", () => {
    const result = normalizeAtlasWarRewards(
      {
        id: 9000,
        spots: [],
        questSelections: [
          {
            quest: {
              id: 1,
              name: "Old Interlude",
              type: "friendship",
              openedAt: 1_600_000_000,
              gifts: [{ type: "item", objectId: 2, num: 2 }],
            },
          },
          {
            quest: {
              id: 2,
              name: "New Interlude",
              type: "friendship",
              openedAt: 1_720_000_100,
              gifts: [{ type: "item", objectId: 2, num: 2 }],
            },
          },
          {
            quest: {
              id: 3,
              name: "New Rank Up Quest",
              type: "rankup",
              openedAt: 1_720_000_200,
              gifts: [{ type: "item", objectId: 2, num: 2 }],
            },
          },
        ],
      },
      {
        region: "JP",
        retrievedAt: "2026-09-06T00:00:00.000Z",
        contentHash: "sha256:war",
        eventId: 1,
        eventSourceKey: "atlas:JP:event:1:projection:NA",
        eventStartsAt: 1_720_000_000,
        eventEndsAt: 1_720_001_000,
      },
    );

    expect(result.rewardSources).toHaveLength(2);
    expect(result.rewardSources.map(({ name }) => name)).toEqual([
      "New Interlude",
      "New Rank Up Quest",
    ]);
    expect(result.rewardSources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rewards: [expect.objectContaining({ defaultIncluded: false })],
        }),
      ]),
    );
    expect(result.audit.ignoredSelectionGiftLocations).toBe(1);
  });

  it("defaults a condition-controlled phase reward to excluded", () => {
    const result = normalizeAtlasWarRewards(
      {
        id: 8398,
        spots: [
          {
            quests: [
              {
                id: 5,
                name: "Conditional section",
                flags: [],
                openedAt: 1_720_000_000,
                gifts: [],
                presents: [
                  {
                    phase: 1,
                    condType: "questClear",
                    condId: 10,
                    condNum: 1,
                    gifts: [{ type: "item", objectId: 4001, num: 1 }],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        region: "JP",
        retrievedAt: "2026-09-06T00:00:00.000Z",
        contentHash: "sha256:war",
        eventId: 1,
        eventSourceKey: "atlas:JP:event:1:projection:NA",
      },
    );

    expect(result.rewardSources[0]?.rewards).toContainEqual(
      expect.objectContaining({
        defaultIncluded: false,
        eligibility: expect.stringContaining("questClear"),
      }),
    );
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("defaults to excluded"),
      }),
    );
  });

  it("warns about alternate and unknown tracked reward structures", () => {
    const result = normalizeAtlasWarRewards(
      {
        id: 9001,
        unknownRewards: [{ type: "item", objectId: 4001, num: 1 }],
        spots: [
          {
            quests: [
              {
                id: 4,
                name: "Rerun epilogue",
                flags: [],
                openedAt: 1_720_000_000,
                gifts: [
                  {
                    type: "item",
                    objectId: 7999,
                    num: 1,
                    giftAdds: [
                      {
                        priority: 1,
                        condType: "questClear",
                        replacementGifts: [
                          { type: "item", objectId: 6999, num: 1 },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        region: "JP",
        retrievedAt: "2026-09-06T00:00:00.000Z",
        contentHash: "sha256:war",
        eventId: 1,
        eventSourceKey: "atlas:JP:event:1:projection:NA",
      },
    );

    expect(result.rewardSources).toHaveLength(1);
    expect(result.rewardSources[0]?.rewards).toContainEqual(
      expect.objectContaining({ itemType: "HOLY_GRAIL", amount: 1 }),
    );
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          message: expect.stringContaining("alternate reward"),
        }),
        expect.objectContaining({
          message: expect.stringContaining("unsupported war structure"),
        }),
      ]),
    );
    expect(result.audit).toEqual(
      expect.objectContaining({
        replacementGiftLocations: 1,
        unknownGiftLocations: 1,
      }),
    );
  });

  it("imports fixed tracked rewards from finite lottery boxes", () => {
    const result = normalizeAtlasEvent(
      eventWithLottery([
        {
          boxIndex: 5,
          maxNum: 1,
          gifts: [{ type: "item", objectId: 6999, num: 1 }],
        },
        {
          boxIndex: 9,
          maxNum: 1,
          gifts: [{ type: "item", objectId: 7999, num: 1 }],
        },
        { boxIndex: 10, maxNum: 1, gifts: [] },
      ]),
      eventOptions,
    );

    expect(result.issues).toEqual([]);
    expect(result.rewardSources).toEqual([
      expect.objectContaining({
        name: "Lottery box 6",
        type: "LOTTERY",
        rewards: [
          expect.objectContaining({
            itemType: "CRYSTALLIZED_LORE",
            amount: 1,
            nature: "CONDITIONAL",
            defaultIncluded: true,
          }),
        ],
      }),
      expect.objectContaining({
        name: "Lottery box 10",
        type: "LOTTERY",
        rewards: [
          expect.objectContaining({ itemType: "HOLY_GRAIL", amount: 1 }),
        ],
      }),
    ]);
  });

  it("holds tracked rewards from an unlimited lottery's repeatable box", () => {
    const result = normalizeAtlasEvent(
      eventWithLottery([
        { boxIndex: 0, maxNum: 1, gifts: [] },
        {
          boxIndex: 1,
          maxNum: 1,
          gifts: [{ type: "item", objectId: 11, num: 3 }],
        },
      ]),
      eventOptions,
    );

    expect(result.rewardSources).toEqual([]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "WARNING",
        message: expect.stringContaining("repeatable lottery box"),
      }),
    );
  });

  it("does not guess a shop quantity when its limit is invalid", () => {
    const result = normalizeAtlasEvent(
      {
        ...eventWithLottery([]),
        shop: [
          {
            id: 21,
            name: "Limited ticket",
            purchaseType: "item",
            targetIds: [4001],
            setNum: 1,
            limitNum: 0,
            gifts: [],
          },
        ],
      },
      eventOptions,
    );

    expect(result.rewardSources).toEqual([]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("no safe finite exchange quantity"),
      }),
    );
  });

  it("reports tracked gifts in an unknown event structure", () => {
    const result = normalizeAtlasEvent(
      {
        ...eventWithLottery([]),
        unusualBonus: [{ type: "item", objectId: 2, num: 3 }],
      },
      eventOptions,
    );

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("unsupported event structure"),
      }),
    );
    expect(result.audit.unknownGiftLocations).toBe(1);
  });
});
