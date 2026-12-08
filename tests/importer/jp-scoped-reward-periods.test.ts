import { describe, expect, it } from "vitest";
import {
  normaliseFandomCampaign,
  extractFandomRewardSources,
} from "../../scripts/lib/fandom-campaign-adapter.mjs";
import {
  projectScopedRewardDeadline,
  projectJpEventTiming,
} from "../../scripts/lib/jp-event-projection.mjs";
import {
  calculateOfficialFamilyDates,
  type FamilyRewardDate,
  type FamilyDateMember,
} from "../../src/server/services/official-family-dates";

const start = "2026-10-01T09:00:00.000Z";
const end = "2026-10-31T03:59:00.000Z";
const full = "October 1, 2026 18:00 ~ October 31, 2026 12:59 JST";
const week = "October 2, 2026 18:00 ~ October 9, 2026 17:59 JST";
function page(body: string) {
  return normaliseFandomCampaign(
    {
      pageId: 9988601,
      title: "Scoped campaign QA",
      revisionId: 1,
      revisionTimestamp: "2026-10-31T00:00:00.000Z",
      contentHash: "qa",
      url: "https://fategrandorder.fandom.com/wiki/Scoped_QA",
      wikitext: `{{EventHeaderJP|type=campaign|start=October 1, 2026 18:00|end=October 31, 2026 12:59}}\n${body}`,
    },
    {
      name: "Scoped campaign QA",
      type: "CAMPAIGN",
      startsAt: start,
      endsAt: end,
    },
    { retrievedAt: "2026-10-31T00:00:00.000Z" },
  );
}
function table(
  period: string,
  heading = "Limited Master Missions",
  label = "Mission Duration",
) {
  return `== ${heading} ==\n'''${label}''': ${period}\n{| class="wikitable"\n!Mission!!Reward\n|-\n|Clear three quests||{{Saint Quartz|3}}\n|}`;
}
function only(body: string) {
  const result = page(body);
  expect(result.rewardSources).toHaveLength(1);
  return {
    result,
    source: result.rewardSources[0]!,
    reward: result.rewardSources[0]!.rewards[0]!,
  };
}

describe("independently dated campaign rewards", () => {
  it("projects an explicit mission deadline instead of the parent closing time", () => {
    const { result, source, reward } = only(table(week));
    expect(result.event).toMatchObject({
      status: "PROJECTED",
      sourceStartsAt: start,
      sourceEndsAt: end,
      endsAt: "2028-10-31T03:59:00.000Z",
    });
    expect(source.type).toBe("MASTER_MISSION");
    expect(reward).toMatchObject({
      amount: 3,
      expectedAt: "2028-10-09T03:59:00.000Z",
      dateBasis: "START_RELATIVE",
      defaultIncluded: true,
    });
  });
  it("uses mission availability rather than a later claim deadline", () => {
    expect(
      only(table(`${week}\nReward Claim Period: ${full}`)).reward,
    ).toMatchObject({
      expectedAt: "2028-10-09T03:59:00.000Z",
      dateBasis: "START_RELATIVE",
    });
  });
  it("keeps whole-parent mission rewards bound to the parent end", () => {
    expect(only(table(full)).reward).toMatchObject({
      expectedAt: "2028-10-31T03:59:00.000Z",
      dateBasis: "EVENT_END",
    });
  });
  it.each([
    ["October 2, 2026 ~ October 9, 2026", "2028-10-08T15:00:00.000Z"],
    [
      "October 2, 2026 10:00 ~ October 9, 2026 17:59 JST",
      "2028-10-09T08:59:00.000Z",
    ],
    [
      "October 2, 2026 18:00 ~ November 2, 2026 17:59 JST",
      "2028-10-31T03:59:00.000Z",
    ],
  ])(
    "retains the legacy estimate for unprojectable period %s",
    (period, expectedAt) => {
      expect(only(table(period)).reward).toMatchObject({
        expectedAt,
        dateBasis: "UNKNOWN",
      });
    },
  );
  it("does not promote conflicting mission periods", () => {
    const { reward, result } = only(
      table(
        `${week}\nMission Period: October 3, 2026 18:00 ~ October 10, 2026 17:59 JST`,
      ),
    );
    expect(reward.dateBasis).toBe("UNKNOWN");
    expect(
      result.issues.some((issue) => /ambiguous/i.test(String(issue.message))),
    ).toBe(true);
  });
  it("does not promote permanent missions or change their inclusion", () => {
    expect(only(table(week, "Permanent Master Missions")).reward).toMatchObject(
      { dateBasis: "UNKNOWN", defaultIncluded: false },
    );
  });
  it("projects a separately labelled exchange window without changing its cost or quantity", () => {
    const { source, reward } = only(
      table(week, "Mana Prism Exchange", "Exchange Period"),
    );
    expect(source.type).toBe("MANA_PRISM_EXCHANGE");
    expect(reward).toMatchObject({
      amount: 3,
      expectedAt: "2028-10-09T03:59:00.000Z",
      dateBasis: "START_RELATIVE",
    });
  });
  it("does not borrow an incidental unlabelled date for exchange clock projection", () => {
    expect(
      only(table(week, "Mana Prism Exchange", "Background information")).reward
        .dateBasis,
    ).toBe("UNKNOWN");
  });
  it("requires the exchange dates to belong to the period label", () => {
    expect(
      only(
        table(
          `To be announced\nBackground: ${week}`,
          "Mana Prism Exchange",
          "Exchange Period",
        ),
      ).reward.dateBasis,
    ).toBe("UNKNOWN");
  });
  it("infers omitted years only within the containing campaign", () => {
    expect(
      only(table("October 2 18:00 ~ October 9 17:59 JST")).reward,
    ).toMatchObject({
      expectedAt: "2028-10-09T03:59:00.000Z",
      dateBasis: "START_RELATIVE",
    });
  });
  it.each(["DATE_ONLY", undefined])(
    "requires source precision %s instead of inventing a clock",
    (precision) => {
      const event = {
        ...projectJpEventTiming({
          type: "CAMPAIGN",
          sourceStartsAt: start,
          sourceEndsAt: end,
          sourceStartsAtPrecision: "EXACT",
          sourceEndsAtPrecision: "EXACT",
        }),
        sourceStartsAt: start,
        sourceEndsAt: end,
        sourceStartsAtPrecision: precision,
      };
      expect(
        projectScopedRewardDeadline(
          {
            start: new Date("2026-10-02T09:00Z"),
            end: new Date("2026-10-09T08:59Z"),
            startPrecision: "EXACT",
            endPrecision: "EXACT",
          },
          event,
        ),
      ).toBeNull();
    },
  );
  it.each(["startPrecision", "endPrecision"])(
    "requires each individual sub-period clock: %s",
    (field) => {
      const event = {
        ...projectJpEventTiming({
          type: "CAMPAIGN",
          sourceStartsAt: start,
          sourceEndsAt: end,
          sourceStartsAtPrecision: "EXACT",
          sourceEndsAtPrecision: "EXACT",
        }),
        sourceStartsAt: start,
        sourceEndsAt: end,
        sourceStartsAtPrecision: "EXACT",
      };
      expect(
        projectScopedRewardDeadline(
          {
            start: new Date("2026-10-02T09:00Z"),
            end: new Date("2026-10-09T08:59Z"),
            startPrecision: "EXACT",
            endPrecision: "EXACT",
            [field]: "DATE_ONLY",
          },
          event,
        ),
      ).toBeNull();
    },
  );
  it("preserves source day spacing across leap years and does not use player DST for projection", () => {
    const event = {
      ...projectJpEventTiming({
        type: "CAMPAIGN",
        sourceStartsAt: "2024-02-20T09:00:00.000Z",
        sourceEndsAt: "2024-03-20T03:59:00.000Z",
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: "EXACT",
      }),
      sourceStartsAt: "2024-02-20T09:00:00.000Z",
      sourceEndsAt: "2024-03-20T03:59:00.000Z",
      sourceStartsAtPrecision: "EXACT",
    };
    expect(
      projectScopedRewardDeadline(
        {
          start: new Date("2024-02-28T09:00Z"),
          end: new Date("2024-03-01T08:59Z"),
          startPrecision: "EXACT",
          endPrecision: "EXACT",
        },
        event,
      ),
    ).toBe("2026-03-02T03:59:00.000Z");
  });
  it("retains stable source keys when exact period projection is enabled", () => {
    const body = table(week);
    const { result } = only(body);
    const old = extractFandomRewardSources(body, {
      pageId: 9988601,
      eventSourceKey: result.event.sourceKey,
      eventName: String(result.event.name),
      eventSourceStartsAt: start,
      eventSourceEndsAt: end,
      eventEndsAt: result.event.endsAt,
      evidenceUrl: result.source.url,
      evidenceSourceKey: result.source.sourceKey,
    });
    expect(
      old.rewardSources.map((s) => [
        s.sourceKey,
        s.rewards.map((r) => r.sourceKey),
      ]),
    ).toEqual(
      result.rewardSources.map((s) => [
        s.sourceKey,
        s.rewards.map((r) => r.sourceKey),
      ]),
    );
  });
  it("projects each weekly matrix independently without changing reward identities", () => {
    const body = `== Limited Master Missions ==\n{| class="wikitable"\n!colspan=2|Week 1\n|-\n|colspan=2|Mission Duration: ${week}\n|-\n!Times\n|3\n|-\n!Reward\n|{{Saint Quartz|3}}\n|-\n!colspan=2|Week 2\n|-\n|colspan=2|Mission Duration: October 10, 2026 18:00 ~ October 17, 2026 17:59 JST\n|-\n!Times\n|5\n|-\n!Reward\n|{{Saint Quartz|5}}\n|}`;
    const result = page(body);
    expect(
      result.rewardSources.flatMap((source) =>
        source.rewards.map((r) => [
          Number(r.amount),
          String(r.expectedAt),
          String(r.dateBasis),
        ]),
      ),
    ).toEqual([
      [3, "2028-10-09T03:59:00.000Z", "START_RELATIVE"],
      [5, "2028-10-17T03:59:00.000Z", "START_RELATIVE"],
    ]);
    const legacy = extractFandomRewardSources(body, {
      pageId: 9988601,
      eventSourceKey: result.event.sourceKey,
      eventName: String(result.event.name),
      eventSourceStartsAt: start,
      eventSourceEndsAt: end,
      eventEndsAt: result.event.endsAt,
      evidenceUrl: result.source.url,
      evidenceSourceKey: result.source.sourceKey,
    });
    expect(result.rewardSources.map((s) => s.sourceKey)).toEqual(
      legacy.rewardSources.map((s) => s.sourceKey),
    );
  });
  it("keeps row-spanned periods attached only to the declared mission rows", () => {
    const body = `== Limited Master Missions ==\n{| class="wikitable"\n!Period!!Mission!!Reward\n|-\n|rowspan=2|Mission Duration: ${week}\n|Clear three quests||{{Saint Quartz|3}}\n|-\n|Clear five quests||{{Summon Ticket|1}}\n|-\n|Mission Duration: October 10, 2026 18:00 ~ October 17, 2026 17:59 JST||Clear seven quests||{{Saint Quartz|5}}\n|}`;
    const rewards = page(body).rewardSources.flatMap((s) => s.rewards);
    expect(
      rewards.map((r) => [
        Number(r.amount),
        String(r.expectedAt),
        String(r.dateBasis),
      ]),
    ).toEqual([
      [3, "2028-10-09T03:59:00.000Z", "START_RELATIVE"],
      [1, "2028-10-09T03:59:00.000Z", "START_RELATIVE"],
      [5, "2028-10-17T03:59:00.000Z", "START_RELATIVE"],
    ]);
  });
  it("uses the same family update path while preserving independent and curator-owned dates", () => {
    const { result, reward } = only(table(week));
    const member: FamilyDateMember = {
      id: "event",
      kind: "EVENT",
      startsAt: new Date(result.event.startsAt),
      endsAt: new Date(result.event.endsAt),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      confirmation: { startsAt: "PROJECTED", endsAt: "PROJECTED" },
      revision: "qa",
    };
    const dateBasis = reward.dateBasis;
    if (dateBasis !== "START_RELATIVE")
      throw new Error("Scoped date must be start-relative");
    const rewards: FamilyRewardDate[] = [false, true].map((ownedDate) => ({
      id: String(ownedDate),
      eventId: "event",
      expectedAt: new Date(reward.expectedAt),
      dateBasis,
      behaviour: "UNKNOWN" as const,
      ownedDate,
      revision: "qa",
    }));
    const extend = calculateOfficialFamilyDates({
      anchorEventId: "event",
      confirmedStartsAt: null,
      confirmedEndsAt: new Date("2028-11-05T03:59:00Z"),
      members: [member],
      rewards,
    });
    expect(extend.rewards.map((r) => r.expectedAt!.toISOString())).toEqual([
      reward.expectedAt,
      reward.expectedAt,
    ]);
    const move = calculateOfficialFamilyDates({
      anchorEventId: "event",
      confirmedStartsAt: new Date("2028-10-03T04:00:00Z"),
      confirmedEndsAt: null,
      members: [member],
      rewards,
    });
    expect(move.rewards.map((r) => r.expectedAt!.toISOString())).toEqual([
      "2028-10-11T03:59:00.000Z",
      reward.expectedAt,
    ]);
  });
});
