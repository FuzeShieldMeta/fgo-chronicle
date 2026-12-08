import { describe, expect, it } from "vitest";
import { projectJpScheduleBoundary } from "../../src/shared/schedule-time-projection.mjs";
import {
  projectJpEventTiming,
  projectEventRelativeReward,
} from "../../scripts/lib/jp-event-projection.mjs";
import { buildProjectedEventDataset } from "../../scripts/lib/jp-event-sync.mjs";
import { normaliseFandomCampaign } from "../../scripts/lib/fandom-campaign-adapter.mjs";

const source = {
  type: "LOGIN_BONUS",
  sourceStartsAt: "2024-12-31T19:00:00.000Z",
  sourceStartsAtPrecision: "EXACT",
  sourceEndsAt: "2025-01-03T18:59:59.000Z",
  sourceEndsAtPrecision: "EXACT",
};
const asOf = new Date("2026-10-30T00:00:00.000Z");

describe("login-only campaign projections", () => {
  it("maps the JP login day to the Global reset day across the year boundary", () => {
    expect(projectJpEventTiming(source)).toMatchObject({
      startsAt: "2027-01-01T04:00:00.000Z",
      endsAt: "2027-01-04T03:59:59.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
      issues: [],
    });
    expect(source.sourceStartsAt).toBe("2024-12-31T19:00:00.000Z");
  });
  it("preserves a sourced delay within the login-reset hour for the campaign and its income", () => {
    const delayed = { ...source, sourceStartsAt: "2024-12-31T19:15:30.000Z" };
    const event = { ...delayed, ...projectJpEventTiming(delayed) };
    expect(event.startsAt).toBe("2027-01-01T04:15:30.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2027-01-01T19:15:30.000Z" },
        "LOGIN_BONUS",
        event,
        "2025-01-01T19:15:30.000Z",
      ).expectedAt,
    ).toBe("2027-01-02T04:15:30.000Z");
  });
  it("does not allow login starts in the existing default banner boundary policy", () => {
    expect(
      projectJpScheduleBoundary(
        source.sourceStartsAt,
        "2025-01-01",
        "2027-01-01",
        "START",
      ).issues,
    ).toEqual(["NONSTANDARD_JP_START_REQUIRES_REVIEW"]);
    expect(
      projectJpEventTiming({ ...source, type: "MAIN_EVENT" }).startsAtPrecision,
    ).toBe("DATE_ONLY");
  });
  it("keeps a launch-time login campaign opening distinct from subsequent login resets", () => {
    const launched = { ...source, sourceStartsAt: "2025-01-01T09:00:00.000Z" };
    const event = { ...launched, ...projectJpEventTiming(launched) };
    expect(event.startsAt).toBe("2027-01-01T04:00:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2027-01-01T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
        "2025-01-01T19:00:00.000Z",
      ).expectedAt,
    ).toBe("2027-01-02T04:00:00.000Z");
  });
  it("keeps first-day income aligned with a delayed launch before later daily resets", () => {
    const launched = { ...source, sourceStartsAt: "2025-01-01T09:15:00.000Z" };
    const event = { ...launched, ...projectJpEventTiming(launched) };
    expect(event.startsAt).toBe("2027-01-01T04:15:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2027-01-01T09:15:00.000Z" },
        "LOGIN_BONUS",
        event,
        launched.sourceStartsAt,
      ).expectedAt,
    ).toBe("2027-01-01T04:15:00.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2027-01-01T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
        "2025-01-01T19:00:00.000Z",
      ).expectedAt,
    ).toBe("2027-01-02T04:00:00.000Z");
  });
  it.each(["DATE_ONLY", null])(
    "does not infer login timing from %s source precision",
    (precision) => {
      expect(
        projectJpEventTiming({ ...source, sourceStartsAtPrecision: precision }),
      ).toMatchObject({
        startsAt: "2026-12-31T19:00:00.000Z",
        startsAtPrecision: "DATE_ONLY",
        projectionMethod: "TWO_CALENDAR_YEARS",
      });
    },
  );
  it("holds a nonstandard login opening instead of treating every hour as reset", () => {
    expect(
      projectJpEventTiming({
        ...source,
        sourceStartsAt: "2025-01-01T00:00:00.000Z",
      }),
    ).toMatchObject({
      startsAtPrecision: "DATE_ONLY",
      issues: ["NONSTANDARD_JP_START_REQUIRES_REVIEW"],
    });
  });
  it("retains leap-day login spacing using the original JP calendar", () => {
    const leap = {
      ...source,
      sourceStartsAt: "2024-02-28T19:00:00.000Z",
      sourceEndsAt: "2024-03-02T18:59:59.000Z",
    };
    const event = { ...leap, ...projectJpEventTiming(leap) };
    expect(event.startsAt).toBe("2026-02-28T04:00:00.000Z");
    expect(event.endsAt).toBe("2026-03-03T03:59:59.000Z");
    expect(
      projectEventRelativeReward(
        { dateBasis: "START_RELATIVE", expectedAt: "2026-03-01T19:00:00.000Z" },
        "LOGIN_BONUS",
        event,
        "2024-03-01T19:00:00.000Z",
      ).expectedAt,
    ).toBe("2026-03-02T04:00:00.000Z");
  });
  it("changes the NZ display at DST boundaries without changing the server reset", () => {
    const format = new Intl.DateTimeFormat("en-NZ", {
      timeZone: "Pacific/Auckland",
      hour: "numeric",
      hourCycle: "h23",
    });
    /** @type {Array<[string, string, string]>} */
    const cases = [
      ["2024-04-03T19:00:00.000Z", "2026-04-04T04:00:00.000Z", "17"],
      ["2024-04-04T19:00:00.000Z", "2026-04-05T04:00:00.000Z", "16"],
      ["2024-09-25T19:00:00.000Z", "2026-09-26T04:00:00.000Z", "16"],
      ["2024-09-26T19:00:00.000Z", "2026-09-27T04:00:00.000Z", "17"],
    ];
    for (const [start, expected, localHour] of cases) {
      const event = projectJpEventTiming({
        ...source,
        sourceStartsAt: start,
        sourceEndsAt: null,
        sourceEndsAtPrecision: null,
      });
      expect(event.startsAt).toBe(expected);
      expect(format.format(new Date(event.startsAt))).toBe(localHour);
    }
  });
  it("uses the same rule in the normal Atlas fortune-campaign adapter", () => {
    const result = buildProjectedEventDataset(
      [
        {
          id: 9988301,
          type: "fortuneCampaign",
          name: "Login QA",
          startedAt: Date.parse(source.sourceStartsAt) / 1000,
          endedAt: Date.parse(source.sourceEndsAt) / 1000,
          warIds: [],
          rewards: [],
          missions: [],
          shop: [],
          lotteries: [],
        },
      ],
      { asOf, retrievedAt: asOf.toISOString(), contentHash: "qa" },
    );
    expect(result.events[0]).toMatchObject({
      type: "LOGIN_BONUS",
      status: "PROJECTED",
      startsAt: "2027-01-01T04:00:00.000Z",
      endsAt: "2027-01-04T03:59:59.000Z",
      sourceStartsAt: source.sourceStartsAt,
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
    });
  });
  it("connects Fandom login envelopes to each dated income row without shifting twice", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 9988302,
        title: "Login QA",
        revisionId: 1,
        revisionTimestamp: asOf.toISOString(),
        contentHash: "qa",
        url: "https://fategrandorder.fandom.com/wiki/Login_QA",
        wikitext: `{{EventHeaderJP|type=login bonus|start=January 1, 2025 4:00|end=January 4, 2025 3:59}}
== Login Bonus ==
*'''Claim Duration''': January 1, 2025 4:00 ~ January 4, 2025 3:59 JST
{| class="wikitable"
!Login Count
!1
!2
!3
|-
!Reward
|{{Saint Quartz|1}}
|{{Summon Ticket|2}}
|{{Holy Grail|1}}
|}`,
      },
      {
        name: "Login QA",
        type: "LOGIN_BONUS",
        startsAt: source.sourceStartsAt,
        endsAt: source.sourceEndsAt,
      },
      { retrievedAt: asOf.toISOString() },
    );
    expect(result.event).toMatchObject({
      type: "LOGIN_BONUS",
      startsAt: "2027-01-01T04:00:00.000Z",
      endsAt: "2027-01-04T03:59:00.000Z",
      projectionMethod: "JP_NA_SCHEDULE_BOUNDARIES",
    });
    const rewards = result.rewardSources.flatMap((s) => s.rewards);
    expect(rewards.map((r) => [r.itemType, r.amount, r.expectedAt])).toEqual([
      ["SAINT_QUARTZ", 1, "2027-01-01T04:00:00.000Z"],
      ["SUMMON_TICKET", 2, "2027-01-02T04:00:00.000Z"],
      ["HOLY_GRAIL", 1, "2027-01-03T04:00:00.000Z"],
    ]);
    expect(rewards.every((r) => r.dateBasis === "START_RELATIVE")).toBe(true);
  });
});
