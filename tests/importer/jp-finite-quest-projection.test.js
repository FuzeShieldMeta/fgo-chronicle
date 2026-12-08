import { describe, expect, it } from "vitest";
import {
  projectJpEventTiming,
  PERMANENT_RECORD_DAYS,
} from "../../scripts/lib/jp-event-projection.mjs";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";
import { normaliseFandomCampaign } from "../../scripts/lib/fandom-campaign-adapter.mjs";
import { classifyFandomScheduleEntry } from "../../scripts/lib/fandom-event-list.mjs";

const asOf = new Date("2026-10-31T00:00:00.000Z");
const source = {
  type: "QUEST_RELEASE",
  sourceStartsAt: "2025-10-01T09:00:00.000Z",
  sourceStartsAtPrecision: "EXACT",
  sourceEndsAt: "2025-10-15T03:59:59.000Z",
  sourceEndsAtPrecision: "EXACT",
};
/** @param {string} name @param {string} headerType @param {string} end @param {string} [listType] */
function fandom(name, headerType, end, listType = "QUEST_RELEASE") {
  return normaliseFandomCampaign(
    {
      pageId: 9988501,
      title: name,
      revisionId: 1,
      revisionTimestamp: asOf.toISOString(),
      contentHash: "qa",
      url: "https://fategrandorder.fandom.com/wiki/Trial_QA",
      wikitext: `{{EventHeaderJP|type=${headerType}|start=October 1, 2025 18:00${end ? `|end=${end}` : ""}}}
== Permanent Master Missions ==
{| class="wikitable"
!Mission!!Reward
|-
|Clear the chapter||{{Saint Quartz|3}}
|}`,
    },
    {
      name,
      type: listType,
      startsAt: source.sourceStartsAt,
      endsAt: end ? source.sourceEndsAt : source.sourceStartsAt,
    },
    { retrievedAt: asOf.toISOString() },
  );
}

/** @param {string} end */
function rawEvent(end) {
  return {
    id: 9988510,
    type: "eventQuest",
    name: "QA Trial Quest",
    startedAt: Date.parse(source.sourceStartsAt) / 1000,
    endedAt: Date.parse(end) / 1000,
    warIds: [9988511],
    rewards: [],
    missions: [],
    shop: [],
    lotteries: [],
  };
}
const options = {
  asOf,
  retrievedAt: asOf.toISOString(),
  contentHash: "qa",
  rawWars: [
    {
      id: 9988511,
      eventId: 9988510,
      spots: [
        {
          quests: [
            {
              id: 9988512,
              name: "Opening quest",
              type: "main",
              openedAt: Date.parse(source.sourceStartsAt) / 1000,
              flags: [],
              gifts: [{ type: "item", objectId: 2, num: 1 }],
            },
            {
              id: 9988513,
              name: "Later quest",
              type: "main",
              openedAt: Date.parse("2025-10-03T09:00:00.000Z") / 1000,
              flags: [],
              gifts: [{ type: "item", objectId: 2, num: 2 }],
            },
          ],
        },
      ],
    },
  ],
};

describe("finite quest release timing", () => {
  it("maps a finite sourced window while preserving original clocks and status at the adapter boundary", () => {
    expect(projectJpEventTiming(source)).toMatchObject({
      startsAt: "2027-10-01T04:00:00.000Z",
      endsAt: "2027-10-15T03:59:59.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      issues: [],
    });
    const dataset = buildProjectedEventDataset(
      [rawEvent(source.sourceEndsAt)],
      options,
    );
    expect(dataset.events[0]).toMatchObject({
      type: "QUEST_RELEASE",
      status: "PROJECTED",
      sourceStartsAt: source.sourceStartsAt,
      sourceEndsAt: source.sourceEndsAt,
      startsAt: "2027-10-01T04:00:00.000Z",
    });
  });
  it("preserves timed quest unlock spacing and reward quantities through Atlas extraction", () => {
    const dataset = buildProjectedEventDataset(
      [rawEvent(source.sourceEndsAt)],
      options,
    );
    const rewards = dataset.rewardSources.flatMap((s) => s.rewards);
    expect(rewards.map((r) => [r.amount, r.expectedAt, r.dateBasis])).toEqual([
      [1, "2027-10-01T04:00:00.000Z", "START_RELATIVE"],
      [2, "2027-10-03T04:00:00.000Z", "START_RELATIVE"],
    ]);
    expect(rewards.every((r) => r.defaultIncluded)).toBe(true);
  });
  it.each([null, source.sourceStartsAt, "2029-12-31T15:00:00.000Z"])(
    "does not manufacture a finite interval from end %s",
    (end) => {
      const result = projectJpEventTiming({
        ...source,
        sourceEndsAt: end,
        sourceEndsAtPrecision: end ? "EXACT" : null,
      });
      expect(result.projectionMethod).toBe("TWO_CALENDAR_YEARS");
      expect(result.startsAtPrecision).toBe("DATE_ONLY");
    },
  );
  it("uses the same inclusive permanence threshold as Atlas classification", () => {
    expect(PERMANENT_RECORD_DAYS).toBe(366);
    const start = "2024-01-01T09:00:00.000Z";
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: start,
        sourceEndsAt: "2025-01-01T09:00:00.000Z",
      }),
    ).toMatchObject({
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      startsAt: "2026-01-01T04:00:00.000Z",
      endsAt: "2027-01-02T04:00:00.000Z",
    });
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: start,
        sourceEndsAt: "2025-01-01T09:00:01.000Z",
      }).projectionMethod,
    ).toBe("TWO_CALENDAR_YEARS");
  });
  it("keeps permanent Atlas wrappers as release markers and retains their rewards", () => {
    const result = buildProjectedEventDataset(
      [rawEvent("2029-12-31T15:00:00.000Z")],
      options,
    );
    expect(result.events[0]).toMatchObject({
      type: "QUEST_RELEASE",
      startsAt: "2027-10-01T09:00:00.000Z",
      endsAt: "2027-10-01T09:00:00.000Z",
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      projectionMethod: "TWO_CALENDAR_YEARS",
    });
    expect(
      result.rewardSources.flatMap((s) => s.rewards).map((r) => r.amount),
    ).toEqual([1, 2]);
  });
  it("does not invent exact clocks when the source precision is date-only", () => {
    expect(
      projectJpEventTiming({ ...source, sourceStartsAtPrecision: "DATE_ONLY" }),
    ).toMatchObject({
      startsAtPrecision: "DATE_ONLY",
      projectionMethod: "TWO_CALENDAR_YEARS",
    });
    expect(
      projectJpEventTiming({ ...source, sourceEndsAtPrecision: "DATE_ONLY" }),
    ).toMatchObject({
      startsAtPrecision: "EXACT",
      endsAtPrecision: "DATE_ONLY",
      endsAt: "2027-10-15T03:59:59.000Z",
    });
  });
  it("keeps unsupported opening clocks under review", () => {
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: "2025-10-01T01:00:00.000Z",
      }),
    ).toMatchObject({
      projectionMethod: "TWO_CALENDAR_YEARS",
      issues: ["NONSTANDARD_JP_START_REQUIRES_REVIEW"],
    });
  });
  it.each([
    "Servant Trial Quest",
    "Servant Trial-Quest",
    "サーヴァント体験クエスト",
  ])("classifies an explicit trial release %s", (name) => {
    expect(classifyFandomScheduleEntry(name)).toEqual({
      type: "QUEST_RELEASE",
      reason: null,
    });
  });
  it("retains the pre-release and standalone-banner classification boundaries", () => {
    expect(
      classifyFandomScheduleEntry("Trial Quest Pre-Release Campaign").type,
    ).toBe("PRE_RELEASE_CAMPAIGN");
    expect(
      classifyFandomScheduleEntry("Trial Quest Summoning Campaign"),
    ).toEqual({ type: null, reason: "Standalone summoning campaign" });
  });
  it("projects a finite Fandom release window without changing permanent mission inclusion", () => {
    const result = fandom(
      "QA Trial Quest",
      "trial quest",
      "October 15, 2025 23:59",
      "MAIN_EVENT",
    );
    expect(result.event).toMatchObject({
      type: "QUEST_RELEASE",
      startsAt: "2027-10-01T04:00:00.000Z",
      endsAt: "2027-10-16T03:59:00.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      status: "PROJECTED",
    });
    const reward = result.rewardSources[0]?.rewards[0];
    expect(reward).toMatchObject({
      amount: 3,
      defaultIncluded: false,
      dateBasis: "UNKNOWN",
      expectedAt: "2027-10-15T14:59:00.000Z",
    });
    expect(result.event.sourceKey).toBe("fandom:JP:page:9988501:projection:NA");
  });
  it("carries a classified trial entry through a generic Fandom header", () => {
    const name = "QA Trial Quest";
    const type = classifyFandomScheduleEntry(name).type ?? "MAIN_EVENT";
    const result = fandom(name, "campaign", "October 15, 2025 12:59", type);
    expect(result.event).toMatchObject({
      type: "QUEST_RELEASE",
      startsAt: "2027-10-01T04:00:00.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
    });
  });
  it("keeps a chapter with no end as a date-only marker without changing its eligibility", () => {
    const result = fandom("QA Chapter Release", "main story", "");
    expect(result.event).toMatchObject({
      type: "QUEST_RELEASE",
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      startsAt: "2027-10-01T09:00:00.000Z",
      endsAt: "2027-10-01T09:00:00.000Z",
      projectionMethod: "TWO_CALENDAR_YEARS",
    });
    expect(result.rewardSources[0]?.rewards[0]?.defaultIncluded).toBe(false);
  });
});
