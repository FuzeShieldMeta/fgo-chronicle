import { describe, expect, it } from "vitest";
import { projectJpScheduleBoundary } from "../../src/shared/schedule-time-projection.mjs";
import { projectJpEventTiming } from "../../scripts/lib/jp-event-projection.mjs";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";
import { selectPublishableFandomDataset } from "../../scripts/lib/fandom-event-reconciler.mjs";
import { normaliseFandomCampaign } from "../../scripts/lib/fandom-campaign-adapter.mjs";

const asOf = new Date("2026-10-30T00:00:00.000Z");
const source = {
  type: "EVENT_SHOP",
  sourceStartsAt: "2025-05-01T09:00:00.000Z",
  sourceStartsAtPrecision: "EXACT",
  sourceEndsAt: "2025-05-17T14:59:00.000Z",
  sourceEndsAtPrecision: "EXACT",
};
/** @param {number} id @param {string} name @param {string} end */
function atlas(id, name, end) {
  return {
    id,
    name,
    type: "eventQuest",
    startedAt: Date.parse(source.sourceStartsAt) / 1000,
    endedAt: Date.parse(end) / 1000,
    warIds: [],
    rewards: [],
    missions: [],
    shop: [],
    lotteries: [],
  };
}
/** @param {string} headerType @param {string} listType @param {string} end @param {string} [tables] */
function fandom(headerType, listType, end, tables = "") {
  return normaliseFandomCampaign(
    {
      pageId: 9988401,
      title: "Independent QA",
      revisionId: 1,
      revisionTimestamp: asOf.toISOString(),
      contentHash: "qa",
      url: "https://fategrandorder.fandom.com/wiki/Independent_QA",
      wikitext: `{{EventHeaderJP|type=${headerType}|start=May 1, 2025 18:00|end=${end}}}\n${tables}`,
    },
    {
      name: "Independent QA",
      type: listType,
      startsAt: source.sourceStartsAt,
      endsAt: source.sourceEndsAt,
    },
    { retrievedAt: asOf.toISOString() },
  );
}

describe("independent shop and limited-mission event intervals", () => {
  it.each(["EVENT_SHOP", "LIMITED_MISSION"])(
    "projects an exact %s envelope using its own closing date",
    (type) => {
      expect(projectJpEventTiming({ ...source, type })).toMatchObject({
        startsAt: "2027-05-01T04:00:00.000Z",
        endsAt: "2027-05-18T03:59:00.000Z",
        startsAtPrecision: "EXACT",
        endsAtPrecision: "EXACT",
        projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
        issues: [],
      });
    },
  );
  it.each(["EVENT_SHOP", "LIMITED_MISSION"])(
    "retains date-only source precision for %s",
    (type) => {
      expect(
        projectJpEventTiming({
          ...source,
          type,
          sourceStartsAtPrecision: "DATE_ONLY",
        }),
      ).toMatchObject({
        startsAtPrecision: "DATE_ONLY",
        endsAtPrecision: "DATE_ONLY",
        projectionMethod: "TWO_CALENDAR_YEARS",
      });
    },
  );
  it.each(["EVENT_SHOP", "LIMITED_MISSION"])(
    "does not admit unexplained login-hour starts for %s",
    (type) => {
      expect(
        projectJpEventTiming({
          ...source,
          type,
          sourceStartsAt: "2025-04-30T19:00:00.000Z",
        }),
      ).toMatchObject({
        startsAtPrecision: "DATE_ONLY",
        issues: ["NONSTANDARD_JP_START_REQUIRES_REVIEW"],
      });
    },
  );
  it("leaves shop and mission dates and rewards stable when another event is extended", () => {
    const main = atlas(9988410, "QA Festival", "2025-05-10T14:59:00.000Z");
    const shop = {
      ...atlas(9988411, "QA Exchange Shop", source.sourceEndsAt),
      shop: [
        {
          id: 1,
          name: "Ticket",
          purchaseType: "item",
          targetIds: [4001],
          setNum: 1,
          limitNum: 5,
          gifts: [],
        },
      ],
    };
    const mission = {
      ...atlas(9988412, "QA Limited Mission", "2025-05-09T14:59:00.000Z"),
      missions: [
        {
          id: 1,
          name: "Complete tasks",
          dispNo: 1,
          endedAt: Date.parse("2025-05-09T14:59:00.000Z") / 1000,
          gifts: [{ type: "item", objectId: 2, num: 3 }],
        },
      ],
    };
    const options = {
      asOf,
      retrievedAt: asOf.toISOString(),
      contentHash: "qa",
    };
    const before = buildProjectedEventDataset([main, shop, mission], options);
    const after = buildProjectedEventDataset(
      [
        { ...main, endedAt: Date.parse("2025-05-20T14:59:00.000Z") / 1000 },
        shop,
        mission,
      ],
      options,
    );
    const key = "atlas:JP:event:9988411:projection:NA";
    expect(before.events.find((e) => e.sourceKey === key)).toMatchObject({
      type: "EVENT_SHOP",
      endsAt: "2027-05-18T03:59:00.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
    });
    expect(
      before.events.find((e) => e.sourceKey.includes("9988412")),
    ).toMatchObject({
      type: "LIMITED_MISSION",
      endsAt: "2027-05-10T03:59:00.000Z",
    });
    expect(after.events.slice(1)).toEqual(before.events.slice(1));
    expect(after.rewardSources).toEqual(before.rewardSources);
    const shopReward = before.rewardSources.find(
      (s) => s.eventSourceKey === key,
    )?.rewards[0];
    expect(shopReward).toMatchObject({
      itemType: "SUMMON_TICKET",
      amount: 5,
      dateBasis: "EVENT_END",
      expectedAt: "2027-05-18T03:59:00.000Z",
    });
    const missionReward = before.rewardSources.find((s) =>
      s.eventSourceKey.includes("9988412"),
    )?.rewards[0];
    expect(missionReward).toMatchObject({
      amount: 3,
      expectedAt: "2027-05-10T03:59:00.000Z",
    });
  });
  it.each(["shop", "event shop", "limited mission", "limited master missions"])(
    "recognizes the explicit Fandom header type %s",
    (header) => {
      const result = fandom(header, "CAMPAIGN", "May 17, 2025 23:59");
      expect(result.event.type).toBe(
        header.includes("mission") ? "LIMITED_MISSION" : "EVENT_SHOP",
      );
      expect(result.event.projectionMethod).toBe("JP_NA_SCHEDULE_BOUNDARIES");
    },
  );
  it.each(["EVENT_SHOP", "LIMITED_MISSION"])(
    "preserves an explicit %s list classification when the detail header is generic",
    (type) => {
      const result = fandom("campaign", type, "May 17, 2025 23:59");
      expect(result.event.type).toBe(type);
      expect(result.event.startsAt).toBe("2027-05-01T04:00:00.000Z");
    },
  );
  it("holds conflicting specific Fandom classifications through publication selection", () => {
    const result = fandom(
      "limited mission",
      "EVENT_SHOP",
      "May 17, 2025 23:59",
      `== Event Missions ==
{| class="wikitable"
!Mission!!Reward
|-
|Complete tasks||{{Saint Quartz|3}}
|}`,
    );
    expect(result.rewardSources).toHaveLength(1);
    expect(result.rewardSources[0]?.rewards[0]?.amount).toBe(3);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "ERROR",
        message: expect.stringContaining(
          "conflicts with detail type LIMITED_MISSION",
        ),
      }),
    );
    const selected = selectPublishableFandomDataset({
      schemaVersion: 1,
      generatedAt: asOf.toISOString(),
      review: { status: "NEEDS_REVIEW", reviewedAt: null, note: null },
      sources: [result.source],
      families: [result.family],
      events: [result.event],
      rewardSources: result.rewardSources,
      issues: result.issues,
    });
    expect(selected.dataset.events).toEqual([]);
    expect(selected.dataset.rewardSources).toEqual([]);
    expect(selected.heldEvents).toEqual([
      expect.objectContaining({ reason: "SOURCE_ERROR" }),
    ]);
  });
  it("retimes a standalone Fandom exchange reward to its own shop end", () => {
    const result = fandom(
      "shop",
      "EVENT_SHOP",
      "May 17, 2025 23:59",
      `== Mana Prism Exchange ==
*'''Duration''': May 1, 2025 18:00 ~ May 17, 2025 23:59 JST
{| class="wikitable"
!Item
!Trade Count
!Mana Prism Cost
!Total Cost
|-
|{{Summon Ticket}}
|5
|20
|100
|}`,
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      itemType: "SUMMON_TICKET",
      amount: 5,
      expectedAt: "2027-05-18T03:59:00.000Z",
      dateBasis: "EVENT_END",
    });
  });
  it("retimes a standalone Fandom mission reward to its own mission deadline", () => {
    const result = fandom(
      "limited mission",
      "LIMITED_MISSION",
      "May 9, 2025 23:59",
      `== Event Missions ==
{| class="wikitable"
!Mission!!Reward
|-
|Complete tasks||{{Saint Quartz|3}}
|}`,
    );
    expect(result.event.endsAt).toBe("2027-05-10T03:59:00.000Z");
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      amount: 3,
      expectedAt: "2027-05-10T03:59:00.000Z",
      dateBasis: "EVENT_END",
    });
  });
  it.each(["2025-05-17T03:59:00.000Z", "2025-05-17T09:00:00.000Z"])(
    "holds an instant Atlas shop record at %s without inventing a duration",
    (instant) => {
      const raw = {
        ...atlas(9988413, "Exchange", instant),
        startedAt: Date.parse(instant) / 1000,
        shop: [
          {
            id: 1,
            name: "Marker",
            purchaseType: "item",
            targetIds: [],
            setNum: 1,
            limitNum: 1,
            gifts: [],
          },
        ],
      };
      const result = buildProjectedEventDataset([raw], {
        asOf,
        retrievedAt: asOf.toISOString(),
        contentHash: "qa",
      });
      expect(result.events[0]).toMatchObject({
        type: "EVENT_SHOP",
        startsAtPrecision: "DATE_ONLY",
        projectionMethod: "TWO_CALENDAR_YEARS",
      });
      expect(
        result.issues.some((i) =>
          i.message.includes("SHOP_INTERVAL_UNRESOLVED"),
        ),
      ).toBe(true);
    },
  );
  it.each(["__proto__", "constructor", "toString"])(
    "rejects inherited start-policy key %s at runtime",
    (policy) => {
      expect(() =>
        Reflect.apply(projectJpScheduleBoundary, null, [
          source.sourceStartsAt,
          "2025-05-01",
          "2027-05-01",
          "START",
          18,
          policy,
        ]),
      ).toThrow("Unsupported JP start policy");
      expect(
        projectJpEventTiming({ ...source, type: policy }).projectionMethod,
      ).toBe("TWO_CALENDAR_YEARS");
    },
  );
});
