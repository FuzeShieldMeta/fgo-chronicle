import { describe, expect, it } from "vitest";

import {
  addCalendarYears,
  buildProjectedEventDataset,
  classifyAtlasScheduleEvent,
  isMutableSourceEvent,
  planEventReconciliation,
  selectRollingJpEvents,
} from "../../scripts/lib/jp-event-sync.mjs";

const asOf = new Date("2026-08-31T00:00:00.000Z");

function rawEvent(overrides = {}) {
  return {
    id: 80480,
    type: "eventQuest",
    name: "The Dancing Dragon Castle!",
    originalName: "踊るドラゴン・キャッスル！",
    startedAt: Date.parse("2024-06-28T11:00:00.000Z") / 1000,
    endedAt: Date.parse("2024-07-19T03:59:59.000Z") / 1000,
    warIds: [],
    rewards: [
      {
        groupId: 0,
        point: 100,
        gifts: [{ type: "item", objectId: 2, num: 1 }],
      },
    ],
    missions: [],
    shop: [],
    lotteries: [],
    ...overrides,
  };
}

describe("rolling JP event synchronisation", () => {
  it("adds calendar years and clamps leap day to February", () => {
    expect(
      addCalendarYears(new Date("2024-02-29T09:00:00.000Z"), 2).toISOString(),
    ).toBe("2026-02-28T09:00:00.000Z");
  });

  it("selects supported source intervals that overlap the rolling window", () => {
    const selected = selectRollingJpEvents(
      [
        rawEvent({
          id: 1,
          startedAt: Date.parse("2024-08-20T00:00:00.000Z") / 1000,
          endedAt: Date.parse("2024-09-02T00:00:00.000Z") / 1000,
        }),
        rawEvent({
          id: 2,
          startedAt: Date.parse("2024-08-01T00:00:00.000Z") / 1000,
          endedAt: Date.parse("2024-08-20T00:00:00.000Z") / 1000,
        }),
        rawEvent({
          id: 3,
          startedAt: Date.parse("2026-09-01T00:00:00.000Z") / 1000,
          endedAt: Date.parse("2026-09-10T00:00:00.000Z") / 1000,
        }),
        rawEvent({ id: 4, type: "questCampaign" }),
        rawEvent({
          id: 5,
          name: "Old permanent quest",
          startedAt: Date.parse("2020-01-01T00:00:00.000Z") / 1000,
          endedAt: Date.parse("2029-12-31T15:00:00.000Z") / 1000,
        }),
      ],
      asOf,
    );

    expect(selected.map(({ id }) => id)).toEqual([1]);
  });

  it("classifies player-facing Atlas records without exposing internal campaigns", () => {
    expect(
      classifyAtlasScheduleEvent(
        rawEvent({ type: "fortuneCampaign", name: "New Year Login Bonus" }),
      ),
    ).toBe("LOGIN_BONUS");
    expect(
      classifyAtlasScheduleEvent(
        rawEvent({ name: "Event Pre-Release Campaign" }),
      ),
    ).toBe("PRE_RELEASE_CAMPAIGN");
    expect(
      classifyAtlasScheduleEvent(rawEvent({ name: "Craft Essence Shop" })),
    ).toBe("EVENT_SHOP");
    expect(
      classifyAtlasScheduleEvent(
        rawEvent({
          name: "Future exchange marker",
          startedAt: 100,
          endedAt: 100,
          rewards: [],
          shop: [{ id: 1 }],
        }),
      ),
    ).toBe("EVENT_SHOP");
    expect(
      classifyAtlasScheduleEvent(rawEvent({ type: "questCampaign" })),
    ).toBeNull();
    expect(
      classifyAtlasScheduleEvent(
        rawEvent({ name: "期間限定で攻撃威力アップ！" }),
      ),
    ).toBeNull();
    expect(
      classifyAtlasScheduleEvent(
        rawEvent({
          name: "期間限定でフレンドポイント召喚の無料10回召喚を3回に増加！",
        }),
      ),
    ).toBeNull();
  });

  it("projects dates and reward dates while marking rewards unreviewed", () => {
    const source = rawEvent({
      startedAt: Date.parse("2025-08-20T09:00:00.000Z") / 1000,
      endedAt: Date.parse("2025-09-03T03:59:59.000Z") / 1000,
    });
    const result = buildProjectedEventDataset([source], {
      asOf,
      contentHash: "sha256:test",
      retrievedAt: "2026-08-31T00:00:00.000Z",
    });

    expect(result.events[0]).toMatchObject({
      sourceKey: "atlas:JP:event:80480:projection:NA",
      sourceRegion: "JP",
      status: "PROJECTED",
      startsAt: "2027-08-20T04:00:00.000Z",
      startsAtPrecision: "EXACT",
      endsAt: "2027-09-03T03:59:59.000Z",
      endsAtPrecision: "EXACT",
      sourceStartsAt: "2025-08-20T09:00:00.000Z",
      sourceEndsAt: "2025-09-03T03:59:59.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
    });
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      itemType: "SAINT_QUARTZ",
      amount: 1,
      expectedAt: "2027-09-03T03:59:59.000Z",
      reviewedAt: null,
    });
  });

  it("joins every referenced event war and projects its quest-clear rewards", () => {
    const source = rawEvent({
      warIds: [9170],
      rewards: [],
      startedAt: Date.parse("2025-06-28T11:00:00.000Z") / 1000,
      endedAt: Date.parse("2025-07-19T03:59:59.000Z") / 1000,
    });
    const result = buildProjectedEventDataset([source], {
      asOf,
      contentHash: "sha256:event",
      warContentHash: "sha256:war",
      retrievedAt: "2026-08-31T00:00:00.000Z",
      rawWars: [
        {
          id: 9170,
          eventId: 80480,
          spots: [
            {
              quests: [
                {
                  id: 94098701,
                  name: "Section 1",
                  openedAt: Date.parse("2025-06-28T11:00:00.000Z") / 1000,
                  gifts: [{ type: "item", objectId: 2, num: 1 }],
                },
                {
                  id: 94000001,
                  name: "Unrelated old section",
                  openedAt: Date.parse("2020-01-01T09:00:00.000Z") / 1000,
                  flags: [],
                  gifts: [{ type: "item", objectId: 7999, num: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(result.sources).toContainEqual(
      expect.objectContaining({
        sourceKey: "atlas:JP:war:9170",
        contentHash: "sha256:war",
      }),
    );
    expect(result.rewardSources).toContainEqual(
      expect.objectContaining({
        sourceKey: "atlas:80480:quest:94098701:projection:NA",
        eventSourceKey: "atlas:JP:event:80480:projection:NA",
        type: "QUEST_CLEAR",
        rewards: [
          expect.objectContaining({
            itemType: "SAINT_QUARTZ",
            amount: 1,
            expectedAt: "2027-06-28T04:00:00.000Z",
            reviewedAt: null,
          }),
        ],
      }),
    );
    expect(
      result.rewardSources.some(({ name }) => name === "Unrelated old section"),
    ).toBe(false);
    expect(result.stats).toMatchObject({
      eventsWithWarsChecked: 1,
      playableEventsSelected: 1,
      playableEventsWithWarsChecked: 1,
      playableEventsWithoutSafeWar: 0,
      eventWarAssociationsChecked: 1,
      uniqueWarsChecked: 1,
      warsWithTrackedRewards: 1,
      warRewardDefinitions: 1,
      missingReferencedWars: 0,
      ignoredSpotGiftLocations: 1,
    });
  });

  it("reports a referenced war that is absent instead of treating it as zero rewards", () => {
    const result = buildProjectedEventDataset(
      [
        rawEvent({
          warIds: [9170],
          rewards: [],
          startedAt: Date.parse("2025-06-28T11:00:00.000Z") / 1000,
          endedAt: Date.parse("2025-07-19T03:59:59.000Z") / 1000,
        }),
      ],
      {
        asOf,
        contentHash: "sha256:event",
        warContentHash: "sha256:war",
        retrievedAt: "2026-08-31T00:00:00.000Z",
        rawWars: [],
      },
    );

    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "WARNING",
        message: expect.stringContaining("referenced war 9170"),
      }),
    );
    expect(result.stats.missingReferencedWars).toBe(1);
  });

  it("infers a unique unlinked war and imports only quests inside the event", () => {
    const start = Date.parse("2025-06-28T11:00:00.000Z") / 1000;
    const source = rawEvent({
      warIds: [],
      rewards: [],
      startedAt: start,
      endedAt: start + 14 * 86_400,
    });
    const result = buildProjectedEventDataset([source], {
      asOf,
      contentHash: "sha256:event",
      warContentHash: "sha256:war",
      retrievedAt: "2026-08-31T00:00:00.000Z",
      rawWars: [
        {
          id: 8396,
          eventId: 0,
          spots: [
            {
              quests: [
                {
                  id: 1,
                  name: "Opening quest",
                  openedAt: start,
                  flags: [],
                  gifts: [{ type: "item", objectId: 6999, num: 1 }],
                },
                {
                  id: 2,
                  name: "Unrelated later quest",
                  openedAt: start + 30 * 86_400,
                  flags: [],
                  gifts: [{ type: "item", objectId: 7999, num: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(result.rewardSources).toContainEqual(
      expect.objectContaining({
        name: "Opening quest",
        rewards: [expect.objectContaining({ itemType: "CRYSTALLIZED_LORE" })],
      }),
    );
    expect(
      result.rewardSources.some(({ name }) => name === "Unrelated later quest"),
    ).toBe(false);
    expect(result.stats).toMatchObject({
      inferredWarAssociations: 1,
      unresolvedPlayableWarAssociations: 0,
      ambiguousPlayableWarAssociations: 0,
    });
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("linked to Atlas war 8396"),
      }),
    );
  });

  it("filters a shared hub to quests opening exactly with the event", () => {
    const start = Date.parse("2025-06-28T11:00:00.000Z") / 1000;
    const source = rawEvent({ warIds: [], rewards: [], startedAt: start });
    const result = buildProjectedEventDataset([source], {
      asOf,
      contentHash: "sha256:event",
      warContentHash: "sha256:war",
      retrievedAt: "2026-08-31T00:00:00.000Z",
      rawWars: [
        {
          id: 9999,
          eventId: 0,
          spots: [
            {
              quests: [
                {
                  id: 1,
                  name: "Matching trial",
                  openedAt: start,
                  flags: [],
                  gifts: [{ type: "item", objectId: 4001, num: 1 }],
                },
                {
                  id: 2,
                  name: "Old trial",
                  openedAt: start - 400 * 86_400,
                  flags: [],
                  gifts: [{ type: "item", objectId: 4001, num: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(result.rewardSources.map(({ name }) => name)).toEqual([
      "Matching trial",
    ]);
  });

  it("lets a finite event claim an opening instead of its permanent wrapper", () => {
    const start = Date.parse("2025-06-28T11:00:00.000Z") / 1000;
    const finite = rawEvent({
      id: 1,
      name: "Finite release",
      originalName: "Finite release",
      rewards: [],
      startedAt: start,
      endedAt: start + 14 * 86_400,
    });
    const permanent = rawEvent({
      id: 2,
      name: "Permanent wrapper",
      originalName: "Permanent wrapper",
      rewards: [],
      startedAt: start,
      endedAt: start + 800 * 86_400,
    });
    const result = buildProjectedEventDataset([finite, permanent], {
      asOf,
      contentHash: "sha256:event",
      warContentHash: "sha256:war",
      retrievedAt: "2026-08-31T00:00:00.000Z",
      rawWars: [
        {
          id: 8396,
          eventId: 0,
          spots: [
            {
              quests: [
                {
                  id: 1,
                  name: "Reward quest",
                  openedAt: start,
                  flags: [],
                  gifts: [{ type: "item", objectId: 6999, num: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(result.rewardSources).toHaveLength(1);
    expect(result.rewardSources[0]?.eventSourceKey).toContain("event:1");
    expect(result.stats.unresolvedPlayableWarAssociations).toBe(1);
  });

  it("does not count a related permanent wrapper as a missing war", () => {
    const start = Date.parse("2025-06-28T11:00:00.000Z") / 1000;
    const finite = rawEvent({
      id: 1,
      name: "Future Class Trial: Saber",
      originalName: "Future Class Trial: Saber",
      rewards: [],
      startedAt: start,
      endedAt: start + 14 * 86_400,
    });
    const permanent = rawEvent({
      id: 2,
      name: "Future Class Trial",
      originalName: "Future Class Trial",
      rewards: [],
      startedAt: start,
      endedAt: start + 800 * 86_400,
    });
    const result = buildProjectedEventDataset([finite, permanent], {
      asOf,
      contentHash: "sha256:event",
      warContentHash: "sha256:war",
      retrievedAt: "2026-08-31T00:00:00.000Z",
      rawWars: [
        {
          id: 8396,
          eventId: 0,
          spots: [
            {
              quests: [
                {
                  id: 1,
                  name: "Reward quest",
                  openedAt: start,
                  flags: [],
                  gifts: [{ type: "item", objectId: 6999, num: 1 }],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(result.rewardSources).toHaveLength(1);
    expect(result.stats).toMatchObject({
      unresolvedPlayableWarAssociations: 0,
      playableEventsWithoutSafeWar: 0,
      playableEventsShadowedByFiniteRelease: 1,
    });
    expect(
      result.issues.some(({ message }) =>
        message.includes("Future Class Trial has no safely inferred"),
      ),
    ).toBe(false);
  });

  it("holds ambiguous and unresolved playable war associations for review", () => {
    const start = Date.parse("2025-06-28T11:00:00.000Z") / 1000;
    const wars = [1, 2].map((id) => ({
      id,
      eventId: 0,
      spots: [
        {
          quests: [
            { id, name: `Quest ${id}`, openedAt: start, flags: [], gifts: [] },
          ],
        },
      ],
    }));
    const ambiguous = buildProjectedEventDataset(
      [rawEvent({ rewards: [], startedAt: start })],
      {
        asOf,
        contentHash: "sha256:event",
        retrievedAt: "2026-08-31T00:00:00.000Z",
        rawWars: wars,
      },
    );
    const unresolved = buildProjectedEventDataset(
      [rawEvent({ rewards: [], startedAt: start })],
      {
        asOf,
        contentHash: "sha256:event",
        retrievedAt: "2026-08-31T00:00:00.000Z",
        rawWars: [],
      },
    );

    expect(ambiguous.stats.ambiguousPlayableWarAssociations).toBe(1);
    expect(unresolved.stats.unresolvedPlayableWarAssociations).toBe(1);
    expect(ambiguous.rewardSources).toHaveLength(0);
    expect(unresolved.rewardSources).toHaveLength(0);
  });

  it("represents a new permanent record as a release date instead of a long rail", () => {
    const source = rawEvent({
      id: 80593,
      name: "Final Chapter",
      startedAt: Date.parse("2025-12-20T09:00:00.000Z") / 1000,
      endedAt: Date.parse("2029-12-31T15:00:00.000Z") / 1000,
    });
    const result = buildProjectedEventDataset([source], {
      asOf,
      contentHash: "sha256:test",
      retrievedAt: "2026-08-31T00:00:00.000Z",
    });

    expect(result.events[0]).toMatchObject({
      type: "QUEST_RELEASE",
      startsAt: "2027-12-20T09:00:00.000Z",
      endsAt: "2027-12-20T09:00:00.000Z",
      sourceStartsAt: "2025-12-20T09:00:00.000Z",
      sourceEndsAt: "2025-12-20T09:00:00.000Z",
    });
  });

  it("updates only ongoing, future, and recently ended source events", () => {
    expect(
      isMutableSourceEvent(
        { sourceEndsAt: new Date("2026-06-15T00:00:00.000Z") },
        asOf,
      ),
    ).toBe(true);
    expect(
      isMutableSourceEvent(
        { sourceEndsAt: new Date("2026-05-01T00:00:00.000Z") },
        asOf,
      ),
    ).toBe(false);
    expect(
      isMutableSourceEvent(
        { sourceEndsAt: new Date("2026-09-10T00:00:00.000Z") },
        asOf,
      ),
    ).toBe(true);
  });

  it("plans inserts and recent updates while freezing older differences", () => {
    /** @param {number} id @param {string} sourceEndsAt @param {string} name */
    const candidate = (id, sourceEndsAt, name) => ({
      sourceKey: `atlas:JP:event:${id}:projection:NA`,
      name,
      type: "MAIN_EVENT",
      startsAt: "2028-01-01T00:00:00.000Z",
      startsAtPrecision: "DATE_ONLY",
      endsAt: "2028-01-10T00:00:00.000Z",
      endsAtPrecision: "DATE_ONLY",
      sourceStartsAt: "2026-01-01T00:00:00.000Z",
      sourceEndsAt,
      sourceUrl: `https://api.atlasacademy.io/nice/JP/event/${id}`,
      sourceRegion: "JP",
      status: "PROJECTED",
      projectionMethod: "TWO_CALENDAR_YEARS",
      sourceContentHash: "sha256:new",
    });
    /**
     * @param {number} id
     * @param {string} sourceEndsAt
     * @param {string} name
     * @param {"PROJECTED" | "OFFICIAL"} [status]
     * @param {"DATE_ONLY" | "EXACT"} [precision]
     */
    const existing = (
      id,
      sourceEndsAt,
      name,
      status = "PROJECTED",
      precision = "DATE_ONLY",
    ) => ({
      sourceKey: `atlas:JP:event:${id}:projection:NA`,
      name,
      type: "MAIN_EVENT",
      startsAt: new Date("2028-01-01T00:00:00.000Z"),
      startsAtPrecision: precision,
      endsAt: new Date("2028-01-10T00:00:00.000Z"),
      endsAtPrecision: precision,
      sourceStartsAt: new Date("2026-01-01T00:00:00.000Z"),
      sourceEndsAt: new Date(sourceEndsAt),
      sourceUrl: `https://api.atlasacademy.io/nice/JP/event/${id}`,
      sourceRegion: "JP",
      status,
      projectionMethod: "TWO_CALENDAR_YEARS",
      sourceContentHash: "sha256:old",
    });

    const plan = planEventReconciliation(
      [
        candidate(1, "2026-08-20T00:00:00.000Z", "Changed recent event"),
        candidate(2, "2026-04-01T00:00:00.000Z", "Changed old event"),
        candidate(3, "2026-08-20T00:00:00.000Z", "New event"),
        candidate(4, "2026-08-20T00:00:00.000Z", "Projected source change"),
        candidate(6, "2026-08-20T00:00:00.000Z", "Precision correction"),
      ],
      [
        existing(1, "2026-08-20T00:00:00.000Z", "Old recent name"),
        existing(2, "2026-04-01T00:00:00.000Z", "Old historical name"),
        existing(4, "2026-08-20T00:00:00.000Z", "Official name", "OFFICIAL"),
        existing(5, "2026-08-20T00:00:00.000Z", "Missing upstream"),
        existing(
          6,
          "2026-08-20T00:00:00.000Z",
          "Precision correction",
          "PROJECTED",
          "EXACT",
        ),
      ],
      asOf,
    );

    expect(plan.inserts.map(({ sourceKey }) => sourceKey)).toEqual([
      "atlas:JP:event:3:projection:NA",
    ]);
    expect(plan.updates.map(({ sourceKey }) => sourceKey)).toEqual([
      "atlas:JP:event:1:projection:NA",
      "atlas:JP:event:6:projection:NA",
    ]);
    expect(plan.frozenDifferences.map(({ sourceKey }) => sourceKey)).toEqual([
      "atlas:JP:event:2:projection:NA",
    ]);
    expect(plan.protectedDifferences.map(({ sourceKey }) => sourceKey)).toEqual(
      ["atlas:JP:event:4:projection:NA"],
    );
    expect(plan.missingSourceKeys).toEqual(["atlas:JP:event:5:projection:NA"]);
  });
});
