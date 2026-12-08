import { describe, expect, it, vi } from "vitest";

import {
  buildFandomCoverage,
  FANDOM_UPCOMING_TITLE,
  fandomYearTitle,
  uniqueEntries,
} from "../../scripts/lib/fandom-coverage.mjs";

/** @param {number} pageId @param {string} title @param {string} wikitext */
function page(pageId, title, wikitext) {
  return {
    pageId,
    title,
    revisionId: pageId + 1000,
    revisionTimestamp: "2026-09-05T00:00:00.000Z",
    wikitext,
    contentHash: `sha256:${pageId}`,
    url: `https://fategrandorder.fandom.com/wiki/${title.replaceAll(" ", "_")}`,
    aliases: /** @type {string[]} */ ([]),
  };
}

describe("Fandom coverage pipeline", () => {
  it("merges overlapping phases that link to the same event page", () => {
    expect(
      uniqueEntries([
        {
          pageTitle: "Fate/strange Fake Collaboration Event",
          name: "Fate/strange Fake Collaboration Event",
          type: "MAIN_EVENT",
          startsAt: "2026-05-01T00:00:00.000Z",
          endsAt: "2026-05-16T00:00:00.000Z",
        },
        {
          pageTitle: "Fate/strange Fake Collaboration Event",
          name: "Fate/strange Fake Collaboration Event",
          type: "MAIN_EVENT",
          startsAt: "2026-04-25T00:00:00.000Z",
          endsAt: "2026-05-16T00:00:00.000Z",
        },
      ]),
    ).toEqual([
      expect.objectContaining({
        startsAt: "2026-04-25T00:00:00.000Z",
        endsAt: "2026-05-16T00:00:00.000Z",
      }),
    ]);
  });

  const pages = new Map([
    [fandomYearTitle(2024), page(1, fandomYearTitle(2024), "")],
    [
      fandomYearTitle(2025),
      page(
        2,
        fandomYearTitle(2025),
        `{{PastEvent|event=Wings of Lacrimation|start=June 4|end=June 25}}
{{PastEvent|event=Wings of Lacrimation Pre-Release Campaign|start=May 28|end=June 11}}
{{PastEvent|event=Ordeal Call 4 Pre-Release Campaign|start=March 30|end=May 14}}
{{PastEvent|event=Trinity Metatronius Chapter Release|start=April 30}}
{{PastEvent|event=Cosmos in the Lostbelt - Final Chapter Preface|start=December 1}}
{{PastEvent|event=Final Order Project: Lostbelt No.7 Clear Support Campaign|start=October 24|end=October 31}}
{{PastEvent|event=Final Order Project: Ordeal Call III Clear Support Campaign|start=December 1|end=December 8}}`,
      ),
    ],
    [fandomYearTitle(2026), page(3, fandomYearTitle(2026), "")],
    [
      FANDOM_UPCOMING_TITLE,
      page(
        4,
        FANDOM_UPCOMING_TITLE,
        `{{EtaEventNA|event=Wings of Lacrimation|eta=May 2027}}
{{EtaEventNA|event=Trinity Metatronius Chapter Release|eta=April 2027}}
{{EtaEventNA|event=Final Chapter Preface (Arc 2)|eta=December 2027}}
{{EtaEventNA|event=Arc 2 Final Chapter Release|eta=December 2027}}
{{EtaEventNA|event=Ordeal Call III Permanent Release|eta=January 2027}}`,
      ),
    ],
    [
      "Wings of Lacrimation Pre-Release Campaign",
      page(
        5,
        "Wings of Lacrimation Pre-Release Campaign",
        "{{EventHeaderJP|type=campaign|start=May 28, 2025 18:00|end=June 11, 2025 12:59}}",
      ),
    ],
    [
      "Wings of Lacrimation",
      page(
        8,
        "Wings of Lacrimation",
        `{{EventHeaderJP|type=event|start=June 4, 2025 20:00|end=June 25, 2025 12:59}}
== Login Bonus ==
*'''Duration:''' May 28, 2025 18:00 ~ June 4, 2025 3:59 JST
{| class="wikitable"
!Day
!Reward
|-
|May 28, 2025 18:00 ~ May 29, 2025 3:59 JST
|{{Summon Ticket|1}}
|}`,
      ),
    ],
    [
      "Ordeal Call 4 Pre-Release Campaign",
      page(
        6,
        "Ordeal Call 4 Pre-Release Campaign",
        `{{EventHeaderJP|type=campaign|start=March 30, 2025 18:00|end=May 14, 2025 12:59}}
[[Trinity Metatronius|Ordeal Call 4]]
== Limited-Time Master Missions ==
*'''Mission Duration:''' March 30, 2025 18:00 ~ May 14, 2025 12:59 JST
{| class="wikitable"
!Mission
!Reward
|-
|Clear Paper Moon
|{{Saint Quartz|10}}
|}`,
      ),
    ],
    [
      "Trinity Metatronius Chapter Release",
      page(
        7,
        "Trinity Metatronius Chapter Release",
        "{{EventHeaderJP|type=mainstory|start=April 30, 2025 20:00}}",
      ),
    ],
    [
      "Lostbelt No.7 Clear Support Campaign",
      page(
        12,
        "Lostbelt No.7 Clear Support Campaign",
        "{{EventHeaderJP|type=campaign|start=October 24, 2025 18:00|end=October 31, 2025 12:59}}",
      ),
    ],
    [
      "Final Chapter Preface (Arc 2)",
      {
        ...page(
          9,
          "Final Chapter Preface (Arc 2)",
          "Release Date (JP): December 1, 2025 20:00 JST",
        ),
        aliases: ["Cosmos in the Lostbelt - Final Chapter Preface"],
      },
    ],
    [
      "Arc 2 Final Chapter Release",
      page(
        10,
        "Arc 2 Final Chapter Release",
        "{{EventHeaderJP|type=mainstory|start=December 20, 2025 18:00}}",
      ),
    ],
    [
      "Ordeal Call III Permanent Release",
      page(
        11,
        "Ordeal Call III Permanent Release",
        "{{EventHeaderJP|type=mainstory|start=January 18, 2025 18:00}}",
      ),
    ],
  ]);
  const fetchRevisions = vi.fn(async (/** @type {string[]} */ titles) =>
    titles.flatMap((title) => {
      const found = pages.get(title);
      return found ? [found] : [];
    }),
  );

  it("keeps Atlas events primary and emits missing companions for review", async () => {
    const result = await buildFandomCoverage(
      [
        {
          id: 80540,
          type: "eventQuest",
          name: "Wings of Lacrimation",
          startedAt: Date.parse("2025-06-04T11:00:00.000Z") / 1000,
          endedAt: Date.parse("2025-06-25T03:59:59.000Z") / 1000,
          warIds: [],
          rewards: [],
          missions: [],
          shop: [],
          lotteries: [],
        },
      ],
      {
        asOf: new Date("2026-09-05T00:00:00.000Z"),
        rawWars: [
          {
            id: 405,
            eventId: 0,
            spots: [
              {
                quests: [1, 2, 3].map((id) => ({
                  id: 4_000_500 + id,
                  name: `Story section ${id}`,
                  openedAt: Date.parse("2025-04-30T11:00:00.000Z") / 1_000,
                  gifts: [{ id, type: "item", objectId: 2, num: 1 }],
                })),
              },
            ],
          },
        ],
        warContentHash: "sha256:war",
        now: () => new Date("2026-09-05T00:00:00.000Z"),
        fetchRevisions,
        fetchCategoryMembers: vi.fn().mockResolvedValue([]),
      },
    );

    expect(result.report.matchedAtlas).toBe(1);
    expect(result.dataset.events.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        "Wings of Lacrimation Pre-Release Campaign",
        "Ordeal Call 4 Pre-Release Campaign",
        "Trinity Metatronius Chapter Release",
      ]),
    );
    expect(
      result.report.upcomingCompanions
        .find(({ name }) => name === "Trinity Metatronius Chapter Release")
        ?.companions.map(({ name }) => name),
    ).toContain("Ordeal Call 4 Pre-Release Campaign");
    expect(result.report.resolvedAliases).toContainEqual({
      sourceName: "Cosmos in the Lostbelt - Final Chapter Preface",
      sourcePageTitle: "Cosmos in the Lostbelt - Final Chapter Preface",
      resolvedName: "Final Chapter Preface (Arc 2)",
      resolvedPageTitle: "Final Chapter Preface (Arc 2)",
    });
    expect(
      result.report.upcoming.find(
        ({ name }) => name === "Final Chapter Preface (Arc 2)",
      )?.status,
    ).toBe("COVERED");
    expect(result.report.resolvedAliases).toContainEqual({
      sourceName: "Final Order Project: Lostbelt No.7 Clear Support Campaign",
      sourcePageTitle:
        "Final Order Project: Lostbelt No.7 Clear Support Campaign",
      resolvedName: "Lostbelt No.7 Clear Support Campaign",
      resolvedPageTitle: "Lostbelt No.7 Clear Support Campaign",
    });
    expect(result.dataset.events).toContainEqual(
      expect.objectContaining({
        name: "Final Order Project: Lostbelt No.7 Clear Support Campaign",
        type: "CAMPAIGN",
        startsAt: "2027-10-24T04:00:00.000Z",
        endsAt: "2027-10-31T03:59:00.000Z",
      }),
    );
    expect(result.dataset.issues).not.toContainEqual(
      expect.objectContaining({
        severity: "WARNING",
        message: expect.stringContaining(
          "Final Order Project: Lostbelt No.7 Clear Support Campaign has no available detail page",
        ),
      }),
    );
    expect(result.report.resolvedAliases).not.toContainEqual(
      expect.objectContaining({
        sourceName:
          "Final Order Project: Ordeal Call III Clear Support Campaign",
      }),
    );
    expect(
      result.dataset.rewardSources
        .flatMap(({ rewards }) => rewards)
        .find(({ itemType }) => itemType === "SAINT_QUARTZ"),
    ).toMatchObject({ amount: 10, nature: "CONDITIONAL" });
    expect(result.dataset.rewardSources).toContainEqual(
      expect.objectContaining({
        eventSourceKey: "fandom:JP:page:7:projection:NA",
        type: "QUEST_CLEAR",
        evidenceSourceKey: "atlas:JP:war:405",
      }),
    );
  });

  it("links supplemental rewards to an existing Atlas event without duplicating its schedule", async () => {
    const result = await buildFandomCoverage(
      [
        {
          id: 80540,
          type: "eventQuest",
          name: "Wings of Lacrimation",
          startedAt: Date.parse("2025-06-04T11:00:00.000Z") / 1000,
          endedAt: Date.parse("2025-06-25T03:59:59.000Z") / 1000,
          warIds: [],
          rewards: [],
          missions: [],
          shop: [],
          lotteries: [],
        },
      ],
      {
        asOf: new Date("2026-09-05T00:00:00.000Z"),
        fetchRevisions,
        fetchCategoryMembers: async () => [],
      },
    );
    expect(
      result.dataset.events.some(({ name }) => name === "Wings of Lacrimation"),
    ).toBe(false);
    expect(
      result.dataset.rewardSources.find(
        ({ externalEventSourceKey }) => externalEventSourceKey,
      ),
    ).toMatchObject({
      type: "LOGIN_BONUS",
      eventSourceKey: null,
      externalEventSourceKey: "atlas:JP:event:80540:projection:NA",
    });
  });

  it("does not count republished story clears twice when a limited chapter later becomes permanent", async () => {
    const opening = Date.parse("2025-02-01T09:00:00.000Z") / 1_000;
    const testPages = new Map([
      [
        fandomYearTitle(2024),
        page(
          101,
          fandomYearTitle(2024),
          "{{PastEvent|event=Example Chronicle Chapter Release|start=August 28|end=October 31}}",
        ),
      ],
      [
        fandomYearTitle(2025),
        page(
          102,
          fandomYearTitle(2025),
          "{{PastEvent|event=Example Chronicle Permanent Release|start=February 1}}",
        ),
      ],
      [fandomYearTitle(2026), page(103, fandomYearTitle(2026), "")],
      [FANDOM_UPCOMING_TITLE, page(104, FANDOM_UPCOMING_TITLE, "")],
      [
        "Example Chronicle Chapter Release",
        page(
          105,
          "Example Chronicle Chapter Release",
          "{{EventHeaderJP|type=mainstory|start=August 28, 2024 18:00|displayend=October 31, 2024 12:59}}\n{{Main|Example Chronicle}}",
        ),
      ],
      [
        "Example Chronicle Permanent Release",
        page(
          106,
          "Example Chronicle Permanent Release",
          "{{EventHeaderJP|type=mainstory|start=February 1, 2025 18:00}}\n{{Main|Example Chronicle}}",
        ),
      ],
      [
        "Main Quest: Example Chronicle",
        page(
          107,
          "Main Quest: Example Chronicle",
          "[[Main Quest: Example Chronicle/Part 1]]",
        ),
      ],
      [
        "Main Quest: Example Chronicle/Part 1",
        page(
          108,
          "Main Quest: Example Chronicle/Part 1",
          "==Section 1==\n|reward = {{Saint Quartz|1}}",
        ),
      ],
    ]);
    const fetchTestRevisions = vi.fn(async (/** @type {string[]} */ titles) =>
      titles.flatMap((title) => {
        const found = testPages.get(title);
        return found ? [found] : [];
      }),
    );
    /** @param {number} id @param {"main" | "free"} type */
    const storyQuest = (id, type) => ({
      id,
      name: `${type} quest ${id}`,
      type,
      openedAt: opening,
      gifts: [{ id, type: "item", objectId: 2, num: 1 }],
    });

    const result = await buildFandomCoverage(
      [
        {
          id: 90001,
          type: "eventQuest",
          name: "Translated chapter name",
          startedAt: Date.parse("2024-08-28T09:00:00.000Z") / 1_000,
          endedAt: Date.parse("2024-10-31T03:59:00.000Z") / 1_000,
          warIds: [],
          rewards: [],
          missions: [],
          shop: [],
          lotteries: [],
        },
      ],
      {
        asOf: new Date("2026-09-05T00:00:00.000Z"),
        rawWars: [
          {
            id: 499,
            eventId: 0,
            spots: [
              {
                quests: [
                  storyQuest(4_990_001, "main"),
                  storyQuest(4_990_002, "main"),
                  storyQuest(4_990_003, "main"),
                  storyQuest(93_049_901, "free"),
                ],
              },
            ],
          },
        ],
        warContentHash: "sha256:war",
        now: () => new Date("2026-09-05T00:00:00.000Z"),
        fetchRevisions: fetchTestRevisions,
        fetchCategoryMembers: vi.fn().mockResolvedValue([]),
      },
    );

    expect(result.supersededEvents).toContainEqual(
      expect.objectContaining({
        sourceName: "Example Chronicle Chapter Release",
        targetEventKey: "atlas:JP:event:90001:projection:NA",
      }),
    );
    const permanentRewards = result.dataset.rewardSources
      .filter(
        ({ eventSourceKey }) =>
          eventSourceKey === "fandom:JP:page:106:projection:NA",
      )
      .flatMap(({ name, rewards }) =>
        rewards.map((reward) => ({ name, ...reward })),
      );
    expect(permanentRewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "main quest 4990001",
          defaultIncluded: false,
        }),
        expect.objectContaining({
          name: "free quest 93049901",
          defaultIncluded: true,
        }),
      ]),
    );
  });

  it("consolidates several redirect aliases into one canonical campaign", async () => {
    const canonical = {
      ...page(
        120,
        "Future Chapters Clear Support Campaign",
        `== Limited Master Missions ==
{| class="wikitable"
!Mission
!Reward
|-
|Clear one qualifying quest
|{{Saint Quartz|1}}
|}`,
      ),
      aliases: [
        "Future Chapter 1 Clear Support Campaign",
        "Future Chapter 2 Clear Support Campaign",
      ],
    };
    const listPages = new Map([
      [fandomYearTitle(2024), page(121, fandomYearTitle(2024), "")],
      [
        fandomYearTitle(2025),
        page(
          122,
          fandomYearTitle(2025),
          `{{PastEvent|event=Future Chapter 2 Clear Support Campaign|start=January 8|end=January 31}}
{{PastEvent|event=Future Chapter 1 Clear Support Campaign|start=January 1|end=January 31}}`,
        ),
      ],
      [fandomYearTitle(2026), page(123, fandomYearTitle(2026), "")],
      [FANDOM_UPCOMING_TITLE, page(124, FANDOM_UPCOMING_TITLE, "")],
    ]);
    const fetchRedirectedRevisions = vi.fn(
      async (/** @type {string[]} */ titles) => {
        const results = titles.flatMap((title) => {
          const listPage = listPages.get(title);
          return listPage ? [listPage] : [];
        });
        if (titles.some((title) => canonical.aliases.includes(title))) {
          results.push(canonical);
        }
        return results;
      },
    );

    const result = await buildFandomCoverage([], {
      asOf: new Date("2026-09-05T00:00:00.000Z"),
      now: () => new Date("2026-09-05T00:00:00.000Z"),
      fetchRevisions: fetchRedirectedRevisions,
      fetchCategoryMembers: vi.fn().mockResolvedValue([]),
    });

    expect(result.report.unresolved).toEqual([]);
    expect(result.dataset.events).toContainEqual(
      expect.objectContaining({
        name: "Future Chapters Clear Support Campaign",
        sourceStartsAt: "2025-01-01T00:00:00.000Z",
        sourceEndsAt: "2025-01-31T00:00:00.000Z",
      }),
    );
    expect(
      result.dataset.events.filter(
        ({ evidenceSourceKey }) => evidenceSourceKey === "fandom:JP:page:120",
      ),
    ).toHaveLength(1);
    expect(
      result.dataset.rewardSources.filter(
        ({ evidenceSourceKey }) => evidenceSourceKey === "fandom:JP:page:120",
      ),
    ).toHaveLength(1);
  });

  it("fails closed when a required event-list page is absent", async () => {
    await expect(
      buildFandomCoverage([], {
        asOf: new Date("2026-09-05T00:00:00.000Z"),
        fetchRevisions: async () => [],
        fetchCategoryMembers: async () => [],
      }),
    ).rejects.toThrow("did not return required list pages");
  });
});
