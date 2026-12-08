import { describe, expect, it } from "vitest";
import {
  projectJpEventTiming,
  projectEventRelativeReward,
} from "../../scripts/lib/jp-event-projection.mjs";
import {
  buildProjectedEventDataset,
  planEventReconciliation,
} from "../../scripts/lib/jp-event-sync.mjs";
import { normaliseFandomCampaign } from "../../scripts/lib/fandom-campaign-adapter.mjs";
import { embeddedCampaignRewards } from "../../scripts/lib/fandom-embedded-campaigns.mjs";
import { parseEventDataset } from "../../scripts/lib/event-dataset.mjs";

const source = {
  type: "MAIN_EVENT",
  sourceStartsAt: "2024-12-11T09:00:00.000Z",
  sourceStartsAtPrecision: "EXACT",
  sourceEndsAt: "2024-12-24T14:59:59.000Z",
  sourceEndsAtPrecision: "EXACT",
};
const asOf = new Date("2026-10-30T00:00:00.000Z");
const page = {
  pageId: 9988001,
  title: "Christmas QA",
  revisionId: 1,
  revisionTimestamp: asOf.toISOString(),
  contentHash: "sha256:qa",
  url: "https://fategrandorder.fandom.com/wiki/Christmas_QA",
  wikitext: `{{EventHeaderJP|type=event|start=December 11, 2024 18:00|end=December 24, 2024 23:59}}
== Maintenance ==
{| class="wikitable"
!Details!!Reward
|-
|Scheduled maintenance||{{Saint Quartz|3}}
|}
== Event Missions ==
{| class="wikitable"
!Mission!!Reward
|-
|Clear quests||{{Summon Ticket|1}}
|}`,
};
const entry = {
  name: "Christmas QA",
  type: "MAIN_EVENT",
  startsAt: source.sourceStartsAt,
  endsAt: source.sourceEndsAt,
};

describe("event boundary projection and income alignment", () => {
  it("maps launch and midnight end independently, preserving Atlas seconds", () => {
    const result = projectJpEventTiming(source);
    expect(result).toMatchObject({
      startsAt: "2026-12-11T04:00:00.000Z",
      endsAt: "2026-12-25T03:59:59.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      issues: [],
    });
    expect(source.sourceEndsAt).toBe("2024-12-24T14:59:59.000Z");
  });
  it("uses the late launch as context and retains quest unlock delays", () => {
    const late = { ...source, sourceStartsAt: "2024-12-11T11:00:00.000Z" };
    const event = { ...late, ...projectJpEventTiming(late) };
    expect(event.startsAt).toBe("2026-12-11T04:00:00.000Z");
    expect(
      projectEventRelativeReward(
        { expectedAt: "2026-12-12T14:00:00.000Z", dateBasis: "START_RELATIVE" },
        "QUEST_CLEAR",
        event,
      ).expectedAt,
    ).toBe("2026-12-12T07:00:00.000Z");
  });
  it.each(["DATE_ONLY", null])(
    "does not turn %s source precision into exact timing",
    (precision) => {
      const result = projectJpEventTiming({
        ...source,
        sourceStartsAtPrecision: precision,
      });
      expect(result).toMatchObject({
        startsAt: "2026-12-11T09:00:00.000Z",
        startsAtPrecision: "DATE_ONLY",
        endsAtPrecision: "DATE_ONLY",
        projectionMethod: "TWO_CALENDAR_YEARS",
      });
    },
  );
  it("holds unsupported clocks and independently holds an unknown closing clock", () => {
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: "2024-12-11T01:00:00.000Z",
      }),
    ).toMatchObject({
      startsAtPrecision: "DATE_ONLY",
      issues: ["NONSTANDARD_JP_START_REQUIRES_REVIEW"],
    });
    expect(
      projectJpEventTiming({
        ...source,
        sourceEndsAt: "2024-12-24T01:00:00.000Z",
      }),
    ).toMatchObject({
      startsAtPrecision: "EXACT",
      endsAt: "2026-12-24T01:00:00.000Z",
      endsAtPrecision: "DATE_ONLY",
      issues: ["NONSTANDARD_JP_END_REQUIRES_REVIEW"],
    });
  });
  it("retains the legacy estimate for event categories without a timing policy", () => {
    expect(
      projectJpEventTiming({ ...source, type: "OTHER" }).projectionMethod,
    ).toBe("TWO_CALENDAR_YEARS");
  });
  it("keeps absolute, unknown and undated rewards while moving event-end and login rewards", () => {
    const event = { ...source, ...projectJpEventTiming(source) };
    for (const dateBasis of ["ABSOLUTE", "UNKNOWN"]) {
      const reward = { dateBasis, expectedAt: "2026-12-30T00:00:00.000Z" };
      expect(
        projectEventRelativeReward(reward, "LIMITED_MISSION", event),
      ).toEqual(reward);
    }
    expect(
      projectEventRelativeReward(
        { dateBasis: "EVENT_END", expectedAt: "2026-12-24T14:59:59.000Z" },
        "POINT_REWARD",
        event,
      ).expectedAt,
    ).toBe("2026-12-25T03:59:59.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2026-12-11T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
      ).expectedAt,
    ).toBe("2026-12-12T04:00:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "EVENT_END", expectedAt: null },
        "QUEST_CLEAR",
        event,
      ).expectedAt,
    ).toBeNull();
  });
  it("preserves the elapsed source days for a quest or login spanning leap day", () => {
    const leap = {
      ...source,
      sourceStartsAt: "2024-02-28T09:00:00.000Z",
      sourceEndsAt: "2024-03-01T03:59:59.000Z",
    };
    const event = { ...leap, ...projectJpEventTiming(leap) };
    expect(event.endsAt).toBe("2026-03-02T03:59:59.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2026-03-01T09:00:00.000Z" },
        "QUEST_CLEAR",
        event,
        "2024-03-01T09:00:00.000Z",
      ).expectedAt,
    ).toBe("2026-03-02T04:00:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2026-02-28T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
        "2024-02-29T19:00:00.000Z",
      ).expectedAt,
    ).toBe("2026-03-02T04:00:00.000Z");
  });
  it("anchors leap-day midnight events using the JP calendar instead of shifting UTC fields", () => {
    const leap = {
      ...source,
      sourceStartsAt: "2024-02-28T15:00:00.000Z",
      sourceEndsAt: "2024-03-01T03:59:59.000Z",
    };
    const event = { ...leap, ...projectJpEventTiming(leap) };
    expect(event.startsAt).toBe("2026-02-28T04:00:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2026-02-28T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
        "2024-02-28T19:00:00.000Z",
      ).expectedAt,
    ).toBe("2026-02-28T04:00:00.000Z");
  });
  it("holds projections outside the supported anchor years instead of aborting the import", () => {
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: "2099-12-11T09:00:00.000Z",
        sourceEndsAt: null,
        sourceEndsAtPrecision: null,
      }),
    ).toMatchObject({
      startsAtPrecision: "DATE_ONLY",
      issues: ["UNSUPPORTED_CALENDAR_YEAR_SHIFT"],
    });
  });
  it("keeps reset fixed across both New Zealand DST transitions", () => {
    const local = new Intl.DateTimeFormat("en-NZ", {
      timeZone: "Pacific/Auckland",
      hour: "numeric",
      hourCycle: "h23",
    });
    for (const [day, hour] of [
      ["2024-04-04", "17"],
      ["2024-04-05", "16"],
      ["2024-09-26", "16"],
      ["2024-09-27", "17"],
    ]) {
      const result = projectJpEventTiming({
        ...source,
        sourceStartsAt: `${day}T09:00:00.000Z`,
        sourceEndsAt: null,
        sourceEndsAtPrecision: null,
      });
      expect(result.startsAt.slice(11)).toBe("04:00:00.000Z");
      expect(local.format(new Date(result.startsAt))).toBe(hour);
    }
  });
  it("carries exact event and reward times through the real Atlas dataset builder", () => {
    const dataset = buildProjectedEventDataset(
      [
        {
          id: 9988002,
          type: "eventQuest",
          name: "Christmas QA",
          startedAt: Date.parse(source.sourceStartsAt) / 1000,
          endedAt: Date.parse(source.sourceEndsAt) / 1000,
          warIds: [],
          missions: [],
          shop: [],
          lotteries: [],
          rewards: [
            {
              groupId: 1,
              point: 100,
              gifts: [{ type: "item", objectId: 2, num: 5 }],
            },
          ],
        },
      ],
      { asOf, retrievedAt: asOf.toISOString(), contentHash: "qa" },
    );
    const parsed = parseEventDataset(dataset);
    expect(parsed.events[0]).toMatchObject({
      startsAt: "2026-12-11T04:00:00.000Z",
      endsAt: "2026-12-25T03:59:59.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      status: "PROJECTED",
    });
    expect(parsed.rewardSources[0]?.rewards[0]).toMatchObject({
      amount: 5,
      dateBasis: "EVENT_END",
      expectedAt: "2026-12-25T03:59:59.000Z",
    });
    const event = parsed.events[0];
    expect(
      planEventReconciliation(
        parsed.events,
        [{ ...event, status: "OFFICIAL" }],
        asOf,
      ).updates,
    ).toEqual([]);
    expect(
      planEventReconciliation(parsed.events, parsed.events, asOf).updates,
    ).toEqual([]);
  });
  it("retimes real Fandom extraction, keeping keys and maintenance amounts intact", () => {
    const result = normaliseFandomCampaign(page, entry, {
      retrievedAt: asOf.toISOString(),
    });
    expect(result.event).toMatchObject({
      startsAt: "2026-12-11T04:00:00.000Z",
      endsAt: "2026-12-25T03:59:00.000Z",
      status: "PROJECTED",
    });
    const maintenance = result.rewardSources.find(
      (s) => s.type === "MAINTENANCE",
    );
    expect(maintenance?.rewards[0]).toMatchObject({
      amount: 3,
      dateBasis: "START_RELATIVE",
      expectedAt: "2026-12-11T04:00:00.000Z",
    });
    const mission = result.rewardSources.find(
      (s) => s.type === "LIMITED_MISSION" || s.type === "MASTER_MISSION",
    );
    expect(mission?.rewards[0]).toMatchObject({
      amount: 1,
      dateBasis: "EVENT_END",
      expectedAt: "2026-12-25T03:59:00.000Z",
    });
    expect(result.event.sourceKey).toBe("fandom:JP:page:9988001:projection:NA");
  });
  it("uses the same timing rules for embedded reward tables without double shifting", async () => {
    const result = normaliseFandomCampaign(page, entry, {
      retrievedAt: asOf.toISOString(),
    });
    const child = {
      ...page,
      pageId: 9988003,
      title: `${page.title}/Rewards`,
      wikitext: `== Login Bonus ==
{| class="wikitable"
!Campaign Duration
|December 12, 2024 04:00 ~ December 18, 2024 03:59 JST
|}
{| class="wikitable"
!colspan=2|[Limited-Time] Cumulative Login Bonus
|-
!Login Count
|1
|-
!Present
|{{Summon Ticket|1}}
|}`,
    };
    const embedded = await embeddedCampaignRewards(
      { ...page, wikitext: `{{:${child.title}}}` },
      result.event,
      async () => [child],
      asOf.toISOString(),
      new Set(),
    );
    expect(
      embedded.rewardSources.flatMap((s) => s.rewards).map((r) => r.expectedAt),
    ).toContain("2026-12-12T04:00:00.000Z");
  });
});
