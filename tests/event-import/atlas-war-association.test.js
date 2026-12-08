import { describe, expect, it } from "vitest";

import {
  associateFandomWarRewards,
  embeddedPermanentQuestReleases,
} from "../../scripts/lib/atlas-war-association.mjs";

/** @param {number} id @param {number} openedAt @param {number} giftId @param {number} [amount] */
function quest(id, openedAt, giftId, amount = 1) {
  return {
    id,
    name: `Quest ${id}`,
    openedAt,
    gifts: [{ id: giftId, type: "item", objectId: 2, num: amount }],
  };
}

function result(overrides = {}) {
  return {
    event: {
      sourceKey: "fandom:JP:page:665362:projection:NA",
      evidenceSourceKey: "fandom:JP:page:665362",
      name: "Trinity Metatronius Chapter Release",
      type: "QUEST_RELEASE",
      sourceStartsAt: "2025-04-30T11:00:00.000Z",
      startsAt: "2027-04-30T11:00:00.000Z",
      endsAt: "2027-04-30T11:00:00.000Z",
    },
    rewardSources: [],
    ...overrides,
  };
}

describe("Fandom-to-Atlas war association", () => {
  it("associates a chapter release with the unique war opening several quests", () => {
    const openedAt = Date.parse("2025-04-30T11:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      { pageId: 665362, wikitext: "" },
      result(),
      [
        {
          id: 106,
          eventId: 0,
          spots: [{ quests: [quest(1, openedAt, 1)] }],
        },
        {
          id: 405,
          eventId: 0,
          spots: [
            {
              quests: [
                quest(4000501, openedAt, 100),
                quest(4000502, openedAt, 101),
                quest(4000503, openedAt, 102),
              ],
            },
          ],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.sources).toContainEqual(
      expect.objectContaining({ sourceKey: "atlas:JP:war:405" }),
    );
    expect(association.rewardSources).toHaveLength(3);
    expect(association.rewardSources[0]?.rewards[0]).toMatchObject({
      expectedAt: "2027-04-30T11:00:00.000Z",
      defaultIncluded: true,
      reviewedAt: null,
    });
  });

  it("deduplicates alternate story branches that point to the same Atlas gift", () => {
    const openedAt = Date.parse("2025-04-30T11:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      { pageId: 665362, wikitext: "" },
      result(),
      [
        {
          id: 405,
          eventId: 0,
          spots: [
            {
              quests: [
                quest(4000501, openedAt, 100),
                quest(4000502, openedAt, 101),
                {
                  ...quest(4000571, openedAt, 101),
                  name: "Quest 4000502",
                  flags: ["branch"],
                },
                quest(4000503, openedAt, 102),
              ],
            },
          ],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(3);
  });

  it("associates only the announced Rank Up release window and excludes its permanent rewards by default", () => {
    const start = Date.parse("2025-03-26T09:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      {
        pageId: 664235,
        wikitext: "1 special quest will appear daily for a total of 7 days.",
      },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:664235:projection:NA",
          name: "Servant Strengthening Quests Part XVIII",
          type: "CAMPAIGN",
          sourceStartsAt: "2025-03-26T09:00:00.000Z",
          startsAt: "2027-03-26T09:00:00.000Z",
        },
        rewardSources: [
          {
            sourceKey: "fandom:duplicate",
            type: "QUEST_CLEAR",
            rewards: [{ itemType: "SAINT_QUARTZ", amount: 2 }],
          },
        ],
      }),
      [
        {
          id: 1001,
          name: "強化クエスト",
          originalName: "強化クエスト",
          eventId: 0,
          spots: [
            {
              quests: [
                quest(1, start, 1, 2),
                quest(2, start + 6 * 86_400, 2, 2),
                quest(3, start + 8 * 86_400, 3, 2),
              ],
            },
          ],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(2);
    expect(association.rewardSources.flatMap(({ rewards }) => rewards)).toEqual(
      [
        expect.objectContaining({ defaultIncluded: false, amount: 2 }),
        expect.objectContaining({ defaultIncluded: false, amount: 2 }),
      ],
    );
    expect(association.replacedRewardSourceKeys).toEqual(["fandom:duplicate"]);
  });

  it("keeps all wiki quest rewards when Atlas does not cover their combined total", () => {
    const start = Date.parse("2025-03-26T09:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      {
        pageId: 664235,
        wikitext: "1 special quest will appear daily for a total of 7 days.",
      },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:664235:projection:NA",
          name: "Servant Strengthening Quests Part XVIII",
          type: "CAMPAIGN",
          sourceStartsAt: "2025-03-26T09:00:00.000Z",
          startsAt: "2027-03-26T09:00:00.000Z",
        },
        rewardSources: [
          {
            sourceKey: "fandom:quest:one",
            type: "QUEST_CLEAR",
            rewards: [{ itemType: "SAINT_QUARTZ", amount: 2 }],
          },
          {
            sourceKey: "fandom:quest:two",
            type: "QUEST_CLEAR",
            rewards: [{ itemType: "SAINT_QUARTZ", amount: 2 }],
          },
        ],
      }),
      [
        {
          id: 1001,
          name: "強化クエスト",
          originalName: "強化クエスト",
          eventId: 0,
          spots: [{ quests: [quest(1, start, 1, 2)] }],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(1);
    expect(association.replacedRewardSourceKeys).toEqual([]);
  });

  it("uses the verified Rank Up hub for a future campaign without knowing its event identity", () => {
    const start = Date.parse("2026-06-01T09:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      { pageId: 900001, wikitext: "A new quest will appear for 1 day." },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:900001:projection:NA",
          name: "Servant Rank Up Quests Part XXV",
          type: "CAMPAIGN",
          sourceStartsAt: "2026-06-01T09:00:00.000Z",
          startsAt: "2028-06-01T09:00:00.000Z",
          endsAt: "2028-06-01T09:00:00.000Z",
        },
      }),
      [
        {
          id: 1001,
          name: "強化クエスト",
          originalName: "強化クエスト",
          eventId: 0,
          spots: [{ quests: [quest(90000101, start, 1, 2)] }],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(1);
    expect(association.rewardSources[0]).toMatchObject({
      sourceKey: expect.stringContaining("atlas:JP:war:1001"),
    });
    expect(association.issues).toEqual([]);
  });

  it("uses the verified Interlude hub for a future campaign", () => {
    const start = Date.parse("2026-07-02T09:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      { pageId: 900002, wikitext: "" },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:900002:projection:NA",
          name: "Interlude Campaign Part XXX",
          type: "CAMPAIGN",
          sourceStartsAt: "2026-07-02T09:00:00.000Z",
          startsAt: "2028-07-02T09:00:00.000Z",
          endsAt: "2028-07-02T09:00:00.000Z",
        },
      }),
      [
        {
          id: 1003,
          name: "幕間の物語",
          originalName: "幕間の物語",
          eventId: 0,
          spots: [{ quests: [quest(90000201, start, 2, 2)] }],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(1);
    expect(association.rewardSources[0]?.rewards[0]).toMatchObject({
      defaultIncluded: false,
    });
    expect(association.issues).toEqual([]);
  });

  it("associates a Rank Up quest embedded in a broader campaign by its published time", () => {
    const release = Date.parse("2026-10-26T09:00:00.000Z") / 1_000;
    const association = associateFandomWarRewards(
      {
        pageId: 900004,
        wikitext: `
== Main campaigns ==
=== Other benefits ===
== Servant Strengthening Quests ==
=== Example Servant ===
''Added on October 26 18:00 JST''
`,
      },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:900004:projection:NA",
          name: "Future Download Celebration",
          type: "CAMPAIGN",
          sourceStartsAt: "2026-10-04T09:00:00.000Z",
          sourceEndsAt: "2026-11-30T14:59:00.000Z",
          startsAt: "2028-10-04T09:00:00.000Z",
          endsAt: "2028-11-30T14:59:00.000Z",
        },
      }),
      [
        {
          id: 1001,
          name: "強化クエスト",
          originalName: "強化クエスト",
          eventId: 0,
          spots: [
            {
              quests: [
                quest(90000401, release, 1, 2),
                quest(90000402, release + 60, 2, 2),
                quest(90000403, release - 86_400, 3, 2),
              ],
            },
          ],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toHaveLength(1);
    expect(association.rewardSources[0]).toMatchObject({
      sourceKey: expect.stringContaining("atlas:JP:war:1001:quest:90000401"),
      rewards: [
        expect.objectContaining({
          amount: 2,
          defaultIncluded: false,
          expectedAt: "2028-10-26T09:00:00.000Z",
        }),
      ],
    });
    expect(association.issues).toEqual([]);
  });

  it("uses one JST day when an embedded release omits its time", () => {
    const releases = embeddedPermanentQuestReleases(
      `
== New Interludes ==
=== Example Servant ===
* Added on May 20, 2026.
`,
      Date.parse("2026-05-10T09:00:00.000Z") / 1_000,
      Date.parse("2026-06-03T03:59:00.000Z") / 1_000,
    );

    expect(releases).toEqual([
      {
        kind: "INTERLUDE",
        sectionName: "New Interludes",
        windows: [
          {
            startsAt: Date.parse("2026-05-19T15:00:00.000Z") / 1_000,
            endsBefore: Date.parse("2026-05-20T15:00:00.000Z") / 1_000,
          },
        ],
      },
    ]);
  });

  it("holds shared-hub rewards when an Atlas identifier changes meaning", () => {
    const association = associateFandomWarRewards(
      { pageId: 900003, wikitext: "" },
      result({
        event: {
          ...result().event,
          sourceKey: "fandom:JP:page:900003:projection:NA",
          name: "Servant Strengthening Quests Part XXVI",
          type: "CAMPAIGN",
        },
      }),
      [
        {
          id: 1001,
          name: "Unexpected replacement war",
          originalName: "Unexpected replacement war",
          eventId: 0,
          spots: [],
        },
      ],
      {
        retrievedAt: "2026-09-06T00:00:00.000Z",
        warContentHash: "sha256:war",
      },
    );

    expect(association.rewardSources).toEqual([]);
    expect(association.issues).toEqual([
      expect.objectContaining({
        severity: "WARNING",
        message: expect.stringContaining("no longer identifies"),
      }),
    ]);
  });
});
