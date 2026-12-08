import { describe, expect, it } from "vitest";

import {
  extractFandomRewardSources,
  extractFandomQuestParameterRewards,
  normaliseFandomCampaign,
  parseFandomEventHeader,
  parseJstDate,
} from "../../scripts/lib/fandom-campaign-adapter.mjs";

describe("reward calendar year boundaries", () => {
  const options = {
    pageId: 999001,
    eventName: "New Year",
    eventSourceStartsAt: "2024-12-31T15:00:00Z",
    eventSourceEndsAt: "2025-01-15T03:59:00Z",
    eventEndsAt: "2027-01-15T03:59:00Z",
    eventSourceKey: "event",
    evidenceSourceKey: "page",
    evidenceUrl: "https://example.invalid/campaign",
  };
  it("uses the JST year for yearless horizontal login rows", () => {
    const result = extractFandomRewardSources(
      `== 3 Days Login Bonus ==
Login Duration: January 1, 2025 4:00 ~ January 4, 2025 3:59 JST
{| class="wikitable"
!Login Timeframe
!January 1, 4:00 ~ January 2, 3:59 JST
!January 2, 4:00 ~ January 3, 3:59 JST
!January 3, 4:00 ~ January 4, 3:59 JST
|-
!Present
|{{Saint Quartz|1}}
|{{Crystallized Lore|1}}
|{{Holy Grail}}
|}`,
      options,
    );
    expect(
      result.rewardSources.flatMap((s) => s.rewards).map((r) => r.expectedAt),
    ).toEqual([
      "2026-12-31T19:00:00.000Z",
      "2027-01-01T19:00:00.000Z",
      "2027-01-02T19:00:00.000Z",
    ]);
  });
  it("does not include an exchange with a copied out-of-event year by default", () => {
    const result = extractFandomRewardSources(
      `== Mana Prism Exchange ==
Exchange Duration: January 1, 2023 0:00 ~ January 15, 2023 12:59 JST
{| class="wikitable"
!Item
!Stock
!Cost
!Total
|-
|{{Summon Ticket}}
|15
|20
|300
|}`,
      options,
    );
    const reward = result.rewardSources[0]?.rewards[0];
    if (!reward) throw new Error("Missing exchange reward");
    expect(reward.amount).toBe(15);
    expect(reward.expectedAt).toBe(options.eventEndsAt);
    expect(reward.dateBasis).toBe("UNKNOWN");
    expect(reward.defaultIncluded).toBe(false);
    expect(
      result.issues.some((i) => i.message.includes("out-of-event exchange")),
    ).toBe(true);
  });
});

describe("event-opening maintenance projections", () => {
  const options = {
    pageId: 998001,
    eventName: "Example Event",
    eventSourceStartsAt: "2025-04-09T09:00:00.000Z",
    eventSourceEndsAt: "2025-04-30T03:59:00.000Z",
    eventEndsAt: "2027-04-30T03:59:00.000Z",
    eventSourceKey: "event",
    evidenceSourceKey: "page",
    evidenceUrl: "https://example.invalid/event",
  };
  it("puts documented routine maintenance SQ on the first projected event day", () => {
    const result = extractFandomRewardSources(
      `== Maintenance Compensation ==\n*{{Saint Quartz|5}}`,
      options,
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      amount: 5,
      expectedAt: "2027-04-09T09:00:00.000Z",
      dateBasis: "START_RELATIVE",
      defaultIncluded: true,
    });
  });
  it("uses the same first-day basis for structured routine compensation", () => {
    const result = extractFandomRewardSources(
      `== Maintenance Compensation ==\n{| class="wikitable"\n!Reason\n!Reward\n|-\n|Scheduled maintenance\n|{{Saint Quartz|4}}\n|}`,
      options,
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      amount: 4,
      expectedAt: "2027-04-09T09:00:00.000Z",
      dateBasis: "START_RELATIVE",
      defaultIncluded: true,
    });
  });
  it("does not create compensation for events without an explicit reward", () => {
    expect(
      extractFandomRewardSources(
        "== Event Schedule ==\nScheduled maintenance before launch.",
        options,
      ).rewardSources,
    ).toEqual([]);
  });
  it("does not shift emergency compensation to the event opening", () => {
    const result = extractFandomRewardSources(
      `== Emergency Maintenance Compensation ==\n*{{Saint Quartz|1}}`,
      options,
    );
    expect(result.rewardSources[0]?.rewards[0]?.dateBasis).not.toBe(
      "START_RELATIVE",
    );
  });
});

describe("labelled mission deadlines", () => {
  const options = {
    pageId: 990001,
    eventName: "Participation Support Campaign",
    eventSourceStartsAt: "2024-09-04T09:00:00.000Z",
    eventSourceEndsAt: "2024-10-31T03:59:00.000Z",
    eventSourceKey: "audit:event",
    evidenceSourceKey: "audit:page",
    evidenceUrl: "https://example.invalid/missions",
    eventEndsAt: "2026-10-31T03:59:00.000Z",
  };
  const mission =
    "[Mission]<br/>September 4, 2024 18:00 ~ September 11, 2024 12:59 JST<br/>[Reward]<br/>September 4, 2024 18:00 ~ September 18, 2024 12:59 JST";
  /** @param {string} body @param {string} [prelude] @param {Partial<typeof options>} [overrides] */
  const extract = (body, prelude = "", overrides = {}) =>
    extractFandomRewardSources(
      `== Limited Missions ==\n${prelude}\n{| class="wikitable"\n!Mission\n!Reward\n!Mission Timeframe\n${body}\n|}`,
      { ...options, ...overrides },
    );
  it("carries a shared mission deadline to five rewards, not the claim deadline", () => {
    const body = Array.from(
      { length: 5 },
      (_, i) =>
        `|-\n|Clear ${i + 1} arrows\n|{{Saint Quartz|1}}${i === 4 ? " {{Crystallized Lore|1}}" : ""}${i === 0 ? `\n|rowspan=5|${mission}` : ""}`,
    ).join("\n");
    const result = extract(`${body}\n|-\n|Clear chapter\n|{{Saint Quartz|5}}`);
    const rewards = result.rewardSources.flatMap((s) => s.rewards);
    expect(rewards.slice(0, 6).map((r) => r.expectedAt)).toEqual(
      Array(6).fill("2026-09-11T03:59:00.000Z"),
    );
    expect(rewards.at(-1)?.expectedAt).toBe(options.eventEndsAt);
    expect(
      rewards.reduce(
        (sum, r) => sum + (r.itemType === "SAINT_QUARTZ" ? r.amount : 0),
        0,
      ),
    ).toBe(10);
    const fallback = extract(body.replace(mission, "Unpublished"));
    expect(result.rewardSources.slice(0, 5).map((s) => s.sourceKey)).toEqual(
      fallback.rewardSources.map((s) => s.sourceKey),
    );
  });
  it("reads a labelled period before the reward column", () => {
    const result = extract(
      `|-\n|Clear quest\n|${mission}\n|{{Saint Quartz|1}}`,
    );
    expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      "2026-09-11T03:59:00.000Z",
    );
  });
  it("prefers the row's mission period over a longer section period", () => {
    const result = extract(
      `|-\n|Clear quest\n|{{Saint Quartz|1}}\n|${mission}`,
      "Duration: September 4, 2024 18:00 ~ October 31, 2024 12:59 JST",
    );
    expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      "2026-09-11T03:59:00.000Z",
    );
  });
  it("infers a missing endpoint year from consistent event bounds", () => {
    const result = extract(
      `|-\n|Clear quest\n|{{Saint Quartz|6}}`,
      "Mission Duration: September 4 18:00 ~ September 11, 2024 12:59 JST\nReward Duration: September 4, 2024 18:00 ~ September 18, 2024 12:59 JST",
    );
    expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      "2026-09-11T03:59:00.000Z",
    );
    expect(result.issues).toEqual([]);
  });
  it("rejects a copied section period outside the event", () => {
    const result = extract(
      `|-\n|Clear quest\n|{{Saint Quartz|1}}`,
      "Mission Duration: January 6 18:00 ~ January 20, 2024 12:59 JST",
    );
    expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      options.eventEndsAt,
    );
    expect(result.issues.some((i) => i.severity === "WARNING")).toBe(true);
  });
  it("rejects conflicting mission periods within a row", () => {
    const result = extract(
      `|-\n|Clear quest\n|{{Saint Quartz|1}}\n|${mission}\n|Mission Duration: September 4, 2024 18:00 ~ September 12, 2024 12:59 JST`,
    );
    expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      options.eventEndsAt,
    );
    expect(result.issues.some((i) => i.severity === "WARNING")).toBe(true);
  });
  it("does not carry shared dates between tables", () => {
    const first = extract(
      `|-\n|Clear quest\n|{{Saint Quartz|1}}\n|rowspan=500000000|${mission}`,
    );
    expect(first.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      "2026-09-11T03:59:00.000Z",
    );
    const second = extract(`|-\n|Clear other quest\n|{{Saint Quartz|1}}`);
    expect(second.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
      options.eventEndsAt,
    );
  });
});

describe("yearless daily login schedules", () => {
  const options = {
    pageId: 990000,
    eventName: "Login Schedule Campaign",
    eventSourceStartsAt: "2026-03-11T09:00:00.000Z",
    eventSourceEndsAt: "2026-03-25T03:59:00.000Z",
    eventSourceKey: "audit:event",
    evidenceSourceKey: "audit:page",
    evidenceUrl: "https://example.invalid/schedule",
    eventEndsAt: "2028-03-25T03:59:00.000Z",
  };
  /** @param {string} period @param {string[]} labels */
  function extract(period, labels) {
    return extractFandomRewardSources(
      `== Login Bonus & Voiceline ==
${period ? `*'''Claim Duration''': ${period}` : ""}
{| class="wikitable"
!Schedule
!Reward
${labels.map((label) => `|-\n|${label}\n|{{Summon Ticket|1}}`).join("\n")}
|}`,
      options,
    );
  }
  it("places seven daily tickets at their row start rather than the campaign end", () => {
    const labels = Array.from(
      { length: 7 },
      (_, i) => `March ${12 + i} 4:00 ~ March ${13 + i} 3:59 JST`,
    );
    const result = extract(
      "March 12, 2026 4:00 ~ March 20, 2026 3:59 JST",
      labels,
    );
    expect(
      result.rewardSources.flatMap((s) => s.rewards).map((r) => r.expectedAt),
    ).toEqual(
      Array.from({ length: 7 }, (_, i) => `2028-03-${11 + i}T19:00:00.000Z`),
    );
    expect(
      result.rewardSources
        .flatMap((s) => s.rewards)
        .every((r) => r.amount === 1 && r.dateBasis === "START_RELATIVE"),
    ).toBe(true);
    expect(result.issues).toEqual([]);
    const fallback = extract("", labels);
    expect(result.rewardSources.map((s) => s.sourceKey)).toEqual(
      fallback.rewardSources.map((s) => s.sourceKey),
    );
    expect(
      result.rewardSources.flatMap((s) => s.rewards).map((r) => r.sourceKey),
    ).toEqual(
      fallback.rewardSources.flatMap((s) => s.rewards).map((r) => r.sourceKey),
    );
  });
  it("resolves December and January within the same verified section", () => {
    const result = extract(
      "December 30, 2026 4:00 ~ January 3, 2027 3:59 JST",
      [
        "December 31 4:00 ~ January 1 3:59 JST",
        "January 1 4:00 ~ January 2 3:59 JST",
      ],
    );
    expect(
      result.rewardSources.flatMap((s) => s.rewards).map((r) => r.expectedAt),
    ).toEqual(["2028-12-30T19:00:00.000Z", "2028-12-31T19:00:00.000Z"]);
  });
  it.each([
    ["", "March 12 4:00 ~ March 13 3:59 JST"],
    [
      "March 12, 2026 4:00 ~ March 20, 2026 3:59 JST",
      "March 21 4:00 ~ March 22 3:59 JST",
    ],
    [
      "March 12, 2026 4:00 ~ March 20, 2026 3:59 JST",
      "March 15 4:00 ~ March 14 3:59 JST",
    ],
    [
      "February 1, 2026 4:00 ~ March 20, 2026 3:59 JST",
      "February 30 4:00 ~ March 1 3:59 JST",
    ],
    [
      "March 1, 2025 4:00 ~ March 20, 2027 3:59 JST",
      "March 12 4:00 ~ March 13 3:59 JST",
    ],
    [
      "March 1, 2026 4:00 ~ March 20, 2027 3:59 JST",
      "March 12 4:00 ~ March 13 3:59 JST",
    ],
    [
      "March 12, 2026 4:00 ~ March 20, 2026 3:59 JST\n*Other period: March 12, 2025 4:00 ~ March 20, 2025 3:59 JST",
      "March 12 4:00 ~ March 13 3:59 JST",
    ],
    [
      "March 12, 2026 4:00 ~ March 20, 2026 3:59 JST",
      "March 12 4:00 ~ March 13 3:59 UTC",
    ],
  ])(
    "keeps the fallback when the row has no unique section-backed date (%s / %s)",
    (period, row) => {
      const result = extract(period, [row]);
      expect(result.rewardSources[0]?.rewards[0]?.expectedAt).toBe(
        options.eventEndsAt,
      );
      expect(result.issues.some((i) => i.severity === "WARNING")).toBe(true);
    },
  );
});

const missionRows = Array.from(
  { length: 20 },
  (_, index) => `
|-
|【Ordeal Call 4 Pre-Release】Clear any arrow of Main Quest ${index + 1} time
|{{Saint Quartz|1}}${index === 19 ? " {{Crystallized Lore|1}}" : ""}`,
);

const wikitext = `{{EventHeaderJP
|link = https://news.fate-go.jp/2025/ordeal_call_4_cp/
|type = campaign
|start = March 30, 2025 18:00
|end = May 14, 2025 12:59
|pagename = Ordeal Call 4 Pre-Release Campaign
}}
== Limited-Time Master Missions ==
*'''Mission Duration:''' March 30, 2025 18:00 ~ May 14, 2025 12:59 JST
{| class="wikitable"
!Mission
!Reward
|-
|Clear Paper Moon
|{{Saint Quartz|10}}
|-
|Clear Id
|{{Saint Quartz|10}}
|-
|Clear Archetype Inception
|{{Saint Quartz|10}}
${missionRows.join("")}
|}`;

describe("Fandom campaign extraction", () => {
  it("extracts tracked quest-footer rewards without importing unrelated drops", () => {
    const result = extractFandomQuestParameterRewards(
      `== Section 1 ==
{{questfooter
|reward = {{Saint Quartz}} {{Holy Grail|2}} {{Pure Prism|5}}
}}
== Training Battle ==
|drops = {{Summon Ticket|9}}
== Recognition Battle ==
{{questfooter
|reward = Extra I: {{Crystallized Lore}}<br/>Extra II: {{Crystallized Lore}}
}}`,
      {
        pageId: 900001,
        pageTitle: "Future Quest/Part 1",
        eventSourceKey: null,
        externalEventSourceKey: "atlas:JP:event:990001:projection:NA",
        evidenceSourceKey: "fandom:JP:page:900001",
        evidenceUrl: "https://example.invalid/future-quest",
        eventEndsAt: "2028-06-30T03:59:59.000Z",
      },
    );

    expect(result).toHaveLength(2);
    expect(
      result
        .flatMap((source) => source.rewards)
        .every((reward) => reward.dateBasis === "EVENT_END"),
    ).toBe(true);
    expect(result[0]?.rewards).toEqual([
      expect.objectContaining({ itemType: "SAINT_QUARTZ", amount: 1 }),
      expect.objectContaining({ itemType: "HOLY_GRAIL", amount: 2 }),
    ]);
    expect(result[1]?.rewards).toEqual([
      expect.objectContaining({ itemType: "CRYSTALLIZED_LORE", amount: 2 }),
    ]);
    expect(
      result
        .flatMap(({ rewards }) => rewards)
        .some(({ amount }) => amount === 9),
    ).toBe(false);
  });

  it("converts exact JST source times without treating them as UTC", () => {
    expect(parseJstDate("March 30, 2025 18:00")?.toISOString()).toBe(
      "2025-03-30T09:00:00.000Z",
    );
  });

  it("reads an event header nested inside a tab container", () => {
    expect(
      parseFandomEventHeader(`{{#tag:tabber|
First={{EventHeaderJP
|start = August 11, 2025 18:00
|end = October 31, 2025 23:59
|pagename = Grouped Support Campaign
}}
}}`),
    ).toMatchObject({
      name: "Grouped Support Campaign",
      startsAt: "2025-08-11T09:00:00.000Z",
      endsAt: "2025-10-31T14:59:00.000Z",
    });
  });

  it("preserves a chapter release classification over a generic page header", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 1,
        title: "Trinity Metatronius Chapter Release",
        revisionId: 1,
        revisionTimestamp: "2025-04-30T00:00:00.000Z",
        wikitext: "{{EventHeaderJP|type=campaign|start=April 30, 2025 20:00}}",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Trinity_Metatronius_Chapter_Release",
      },
      {
        name: "Trinity Metatronius Chapter Release",
        type: "QUEST_RELEASE",
        startsAt: "2025-04-30T00:00:00.000Z",
        endsAt: "2025-04-30T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );

    expect(result.event.type).toBe("QUEST_RELEASE");
    expect(result.event.startsAtPrecision).toBe("DATE_ONLY");
    expect(result.event.endsAtPrecision).toBe("DATE_ONLY");
  });

  it("extracts the Ordeal Call 4 mission total and condition", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 665763,
        title: "Ordeal Call 4 Pre-Release Campaign",
        revisionId: 1577752,
        revisionTimestamp: "2025-05-07T05:04:34.000Z",
        wikitext,
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Ordeal_Call_4_Pre-Release_Campaign",
      },
      {
        name: "Ordeal Call 4 Pre-Release Campaign",
        type: "PRE_RELEASE_CAMPAIGN",
        startsAt: "2025-03-30T00:00:00.000Z",
        endsAt: "2025-05-14T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );
    const rewards = result.rewardSources.flatMap((source) => source.rewards);
    expect(
      rewards
        .filter(({ itemType }) => itemType === "SAINT_QUARTZ")
        .reduce((total, reward) => total + reward.amount, 0),
    ).toBe(50);
    expect(rewards).toContainEqual(
      expect.objectContaining({
        itemType: "CRYSTALLIZED_LORE",
        amount: 1,
        nature: "CONDITIONAL",
        defaultIncluded: true,
      }),
    );
    expect(result.event).toMatchObject({
      type: "PRE_RELEASE_CAMPAIGN",
      startsAt: "2027-03-30T04:00:00.000Z",
      endsAt: "2027-05-14T03:59:00.000Z",
      startsAtPrecision: "EXACT",
      status: "PROJECTED",
    });
    expect(
      rewards.every(
        ({ expectedAt }) => expectedAt === "2027-05-14T03:59:00.000Z",
      ),
    ).toBe(true);
  });

  it("uses the trade count for a special Mana Prism ticket exchange", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 31,
        title: "31M Downloads Campaign",
        revisionId: 1,
        revisionTimestamp: "2025-04-10T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/31M_Downloads_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=April 9, 2025 18:00|end=April 30, 2025 12:59}}
== Limited Time Mana Prism Exchange ==
*'''Duration:''' April 9, 2025 18:00 ~ April 30, 2025 12:59 JST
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
      },
      {
        name: "31M Downloads Campaign",
        type: "CAMPAIGN",
        startsAt: "2025-04-09T00:00:00.000Z",
        endsAt: "2025-04-30T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );
    expect(result.rewardSources[0]).toMatchObject({
      type: "MANA_PRISM_EXCHANGE",
      rewards: [
        expect.objectContaining({
          itemType: "SUMMON_TICKET",
          amount: 5,
          eligibility: "Exchange 100 Mana Prisms for 5 Summon Tickets.",
        }),
      ],
    });
  });

  it("keeps targeted maintenance compensation conditional and excluded", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 80,
        title: "Example Campaign",
        revisionId: 1,
        revisionTimestamp: "2025-04-10T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Example_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=April 9, 2025 18:00|end=April 30, 2025 12:59}}
== Maintenance Compensation ==
*Affected Masters who logged in receive {{Saint Quartz|3}}.`,
      },
      {
        name: "Example Campaign",
        type: "CAMPAIGN",
        startsAt: "2025-04-09T00:00:00.000Z",
        endsAt: "2025-04-30T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );
    expect(result.rewardSources[0]).toMatchObject({
      type: "MAINTENANCE",
      rewards: [
        expect.objectContaining({
          itemType: "SAINT_QUARTZ",
          amount: 3,
          nature: "CONDITIONAL",
          defaultIncluded: false,
        }),
      ],
    });
  });

  it("extracts every column of a consecutive login matrix", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 90,
        title: "Grand Duel: Saber",
        revisionId: 1,
        revisionTimestamp: "2025-05-22T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Grand_Duel:_Saber",
        wikitext: `{{EventHeaderJP|type=event|start=May 21, 2025 20:00|end=May 28, 2025 12:59}}
== Login Bonus ==
*'''Claim Duration''': May 22, 2025 4:00 ~ May 29, 2025 3:59 JST
*'''Requirements''': Clear [[Fuyuki]] before May 29, 2025 3:59 JST
{| class="wikitable"
!Login Count
|1
|2
|3
|-
!Reward
|{{Saint Quartz|2}}
|{{Saint Quartz|2}}
|{{Saint Quartz|2}}
|}`,
      },
      {
        name: "Grand Duel: Saber",
        type: "QUEST_RELEASE",
        startsAt: "2025-05-21T00:00:00.000Z",
        endsAt: "2025-05-28T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );
    const rewards = result.rewardSources.flatMap((source) => source.rewards);
    expect(rewards).toHaveLength(3);
    expect(
      rewards.every((reward) => reward.dateBasis === "START_RELATIVE"),
    ).toBe(true);
    expect(rewards.map(({ amount }) => amount)).toEqual([2, 2, 2]);
    expect(rewards.map(({ expectedAt }) => expectedAt)).toEqual([
      "2027-05-22T04:00:00.000Z",
      "2027-05-23T04:00:00.000Z",
      "2027-05-24T04:00:00.000Z",
    ]);
    expect(rewards[0]?.eligibility).toContain("Clear Fuyuki");
  });

  it("continues login-day numbering across several rows in one table", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 98,
        title: "Future Countdown Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-10-31T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Future_Countdown_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=October 31, 2026 18:00|end=November 10, 2026 12:59}}
== Login Bonus ==
*'''Claim Duration''': November 1, 2026 4:00 ~ November 5, 2026 3:59 JST
{| class="wikitable"
!Login Count
!1
!2
|-
!Reward
|{{Saint Quartz|1}}
|{{Saint Quartz|1}}
|-
!Login Count
!3
!4
|-
!Reward
|{{Saint Quartz|1}}
|{{Holy Grail|1}}
|}`,
      },
      {
        name: "Future Countdown Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-10-31T00:00:00.000Z",
        endsAt: "2026-11-10T00:00:00.000Z",
      },
      { retrievedAt: "2026-10-31T00:00:00.000Z" },
    );

    expect(result.rewardSources.map(({ name }) => name)).toEqual([
      "Login Bonus: login 1",
      "Login Bonus: login 2",
      "Login Bonus: login 3",
      "Login Bonus: login 4",
    ]);
    expect(
      result.rewardSources.map(({ rewards }) => rewards[0]?.expectedAt),
    ).toEqual([
      "2028-11-01T04:00:00.000Z",
      "2028-11-02T04:00:00.000Z",
      "2028-11-03T04:00:00.000Z",
      "2028-11-04T04:00:00.000Z",
    ]);
  });

  it("excludes permanent Master Mission rewards by default", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 91,
        title: "Grand Duel: Saber",
        revisionId: 1,
        revisionTimestamp: "2025-05-22T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Grand_Duel:_Saber",
        wikitext: `{{EventHeaderJP|type=event|start=May 21, 2025 20:00|end=May 28, 2025 12:59}}
== New Permanent Master Missions ==
{| class="wikitable"
!Mission
!Reward
|-
|Unlock 1 Grand Score Sign
|{{Saint Quartz|10}}
|}`,
      },
      {
        name: "Grand Duel: Saber",
        type: "QUEST_RELEASE",
        startsAt: "2025-05-21T00:00:00.000Z",
        endsAt: "2025-05-28T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      nature: "CONDITIONAL",
      defaultIncluded: false,
      dateBasis: "UNKNOWN",
    });
  });

  it("does not import Start Dash or returning-player tables from a supported campaign", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 92,
        title: "Anniversary Campaign",
        revisionId: 1,
        revisionTimestamp: "2025-08-03T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Anniversary_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=August 3, 2025 18:00|end=August 13, 2025 12:59}}
== Anniversary Login Bonus ==
{| class="wikitable"
!Reward
|-
|{{Saint Quartz|10}}
|}
== Start Dash Login Bonus x2 Campaign ==
{| class="wikitable"
!Reward
|-
|{{Saint Quartz|225}} {{Summon Ticket|45}}
|}
== Comeback Login Bonus Campaign ==
{| class="wikitable"
!Reward
|-
|{{Saint Quartz|30}}
|}`,
      },
      {
        name: "Anniversary Campaign",
        type: "CAMPAIGN",
        startsAt: "2025-08-03T00:00:00.000Z",
        endsAt: "2025-08-13T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-05T00:00:00.000Z" },
    );

    const rewards = result.rewardSources.flatMap((source) => source.rewards);
    expect(rewards).toHaveLength(1);
    expect(rewards[0]).toMatchObject({
      itemType: "SAINT_QUARTZ",
      amount: 10,
    });
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ severity: "INFO" }),
        expect.objectContaining({ severity: "INFO" }),
      ]),
    );
  });

  it("extracts every limited-mission reward column without counting the summary row", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 93,
        title: "35M Downloads Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-09-02T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/35M_Downloads_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=September 2, 2026 18:00|end=September 16, 2026 12:59}}
== 4: [Limited] Main Quest Progress Count Missions ==
*'''Duration''': September 2, 2026 18:00 ~ September 16, 2026 12:59 JST
{| class="wikitable"
!Count
!Reward
!Count
!Reward
|-
|1
|{{Saint Quartz|1}}
|3
|{{Saint Quartz|1}}
|-
|2
|{{Saint Quartz|1}}
|4
|{{Saint Quartz|1}}
|-
!Total
|colspan=3|{{Saint Quartz|4}}
|}`,
      },
      {
        name: "35M Downloads Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-09-02T00:00:00.000Z",
        endsAt: "2026-09-16T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources).toHaveLength(4);
    expect(
      result.rewardSources.every(
        ({ type, rewards }) =>
          type === "MASTER_MISSION" &&
          rewards[0]?.amount === 1 &&
          rewards[0]?.defaultIncluded === true,
      ),
    ).toBe(true);
  });

  it("keeps repeated weekly mission-matrix rewards distinct", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 97,
        title: "Future Story Support Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-09-02T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Future_Story_Support_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=September 2, 2026 18:00|end=September 16, 2026 12:59}}
== Limited Master Missions ==
{| class="wikitable"
|colspan=3|Clear qualifying Main Story quests
|-
!colspan=3|Week 1
|-
|colspan=3|'''Mission Duration''': September 2, 2026 18:00 ~ September 9, 2026 17:59 JST
|-
!Times
|1
|2
|-
!Reward
|{{Saint Quartz|1}}
|{{Saint Quartz|1}}
|-
!colspan=3|Total {{Saint Quartz}} : '''2'''
|-
!colspan=3|Week 2
|-
|colspan=3|'''Mission Duration''': September 9, 2026 18:00 ~ September 16, 2026 17:59 JST
|-
!Times
|1
|2
|-
!Reward
|{{Saint Quartz|1}}
|{{Saint Quartz|1}}
|-
!colspan=3|Grand Total {{Saint Quartz}} : '''4'''
|}`,
      },
      {
        name: "Future Story Support Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-09-02T00:00:00.000Z",
        endsAt: "2026-09-16T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources).toHaveLength(4);
    expect(
      new Set(result.rewardSources.map(({ sourceKey }) => sourceKey)).size,
    ).toBe(4);
    expect(
      result.rewardSources.map(({ rewards }) => rewards[0]?.expectedAt),
    ).toEqual([
      "2028-09-09T03:59:00.000Z",
      "2028-09-09T03:59:00.000Z",
      "2028-09-16T08:59:00.000Z",
      "2028-09-16T08:59:00.000Z",
    ]);
    expect(
      result.rewardSources.every(
        ({ rewards }) => rewards[0]?.defaultIncluded === true,
      ),
    ).toBe(true);
  });

  it("dates horizontal weekly mission matrices from their compact row labels", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 99,
        title: "Future Chapter Clear Support Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-08-11T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Future_Chapter_Clear_Support_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=August 11, 2026 18:00|end=September 1, 2026 17:59}}
== Limited-Time Master Missions ==
{| class="wikitable"
|colspan=4|Act any qualifying Main Story quests
|-
!Date
!Times
|1
|2
|-
!August 11-18
!Reward
|{{Saint Quartz|1}}
|{{Saint Quartz|1}}
|-
!August 18-25
!Reward
|{{Saint Quartz|1}}
|{{Saint Quartz|1}}
|-
!Total
|colspan=3|{{Saint Quartz|4}}
|}`,
      },
      {
        name: "Future Chapter Clear Support Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-08-11T00:00:00.000Z",
        endsAt: "2026-09-01T00:00:00.000Z",
      },
      { retrievedAt: "2026-08-11T00:00:00.000Z" },
    );

    expect(result.rewardSources).toHaveLength(4);
    expect(
      result.rewardSources.map(({ rewards }) => rewards[0]?.expectedAt),
    ).toEqual([
      "2028-08-18T08:59:00.000Z",
      "2028-08-18T08:59:00.000Z",
      "2028-08-25T08:59:00.000Z",
      "2028-08-25T08:59:00.000Z",
    ]);
    expect(result.rewardSources[0]?.rewards[0]?.eligibility).toContain(
      "Act any qualifying Main Story quests",
    );
  });

  it("uses parent headings to classify nested mission tables", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 94,
        title: "Participation Support Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-09-02T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Participation_Support_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=September 2, 2026 18:00|end=September 16, 2026 12:59}}
== Limited-Time Master Missions ==
=== Part I ===
{| class="wikitable"
!Mission
!Reward
|-
|Clear 1 Main Quest Arrow
|{{Saint Quartz|1}}
|}`,
      },
      {
        name: "Participation Support Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-09-02T00:00:00.000Z",
        endsAt: "2026-09-16T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources[0]).toMatchObject({
      type: "MASTER_MISSION",
      rewards: [expect.objectContaining({ amount: 1 })],
    });
  });

  it("keeps numbered placeholder missions distinguishable", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 100,
        title: "Future Panel Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-01-01T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Future_Panel_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=January 1, 2026 0:00|end=January 14, 2026 12:59}}
== Panel Missions ==
{| class="wikitable"
!No.
!Release
!Mission
!Reward
|-
|1
|January 3
|???
|{{Saint Quartz|1}}
|-
|11
|January 3
|???
|{{Saint Quartz|1}}
|}`,
      },
      {
        name: "Future Panel Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-01-01T00:00:00.000Z",
        endsAt: "2026-01-14T00:00:00.000Z",
      },
      { retrievedAt: "2026-01-01T00:00:00.000Z" },
    );

    expect(result.rewardSources.map(({ name }) => name)).toEqual([
      "Panel Missions: mission 1 — ???",
      "Panel Missions: mission 11 — ???",
    ]);
    expect(
      result.rewardSources.map(({ rewards }) => rewards[0]?.eligibility),
    ).toEqual([
      "Complete mission 1; its requirements have not been published.",
      "Complete mission 11; its requirements have not been published.",
    ]);
  });

  it("does not treat Craft Essence availability tables as player income", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 95,
        title: "New Year Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-01-01T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/New_Year_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=January 1, 2026 00:00|end=January 15, 2026 3:59}}
== Rare Prism Exchange ==
=== 2025 New Year CE ===
{| class="wikitable"
!Availability
!Unlock requirement
|-
|January 1, 2026 00:00 ~ January 15, 2026 3:59 JST
|{{Saint Quartz|225}} {{Summon Ticket|45}}
|}`,
      },
      {
        name: "New Year Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-01-01T00:00:00.000Z",
        endsAt: "2026-01-15T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources).toEqual([]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "INFO",
        message: expect.stringContaining("Craft Essence availability"),
      }),
    );
  });

  it("holds an unclassified tracked-item table instead of publishing it", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 96,
        title: "Example Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-01-01T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Example_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=January 1, 2026 00:00|end=January 15, 2026 3:59}}
== Character Information ==
{| class="wikitable"
!Servant
!Value
|-
|Example Servant
|{{Saint Quartz|30}}
|}`,
      },
      {
        name: "Example Campaign",
        type: "CAMPAIGN",
        startsAt: "2026-01-01T00:00:00.000Z",
        endsAt: "2026-01-15T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources).toEqual([]);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        severity: "WARNING",
        message: expect.stringContaining(
          "does not identify a supported reward source",
        ),
      }),
    );
  });

  it("imports a questionnaire reward with its participation conditions", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 97,
        title: "10th Fate/Grand Order User Questionnaire",
        revisionId: 1,
        revisionTimestamp: "2025-02-09T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/10th_Fate%2FGrand_Order_User_Questionnaire",
        wikitext: `{{EventHeaderJP|type=campaign|start=February 9, 2025 15:00|end=March 3, 2025 12:59}}
{| class="wikitable"
!Survey Reward
!Important Notes
|-
|{{Summon Ticket|4}}
|Can only be completed once. Requires a linked Aniplex account and Japanese responses.
|}`,
      },
      {
        name: "10th Fate/Grand Order User Questionnaire",
        type: "CAMPAIGN",
        startsAt: "2025-02-09T00:00:00.000Z",
        endsAt: "2025-03-03T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(result.rewardSources[0]).toMatchObject({
      name: "10th Fate/Grand Order User Questionnaire: questionnaire completion",
      type: "SOCIAL_CAMPAIGN",
      rewards: [
        expect.objectContaining({
          itemType: "SUMMON_TICKET",
          amount: 4,
          nature: "CONDITIONAL",
          eligibility: expect.stringContaining("linked Aniplex account"),
        }),
      ],
    });
  });

  it("uses calendar columns for dated login rewards", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 98,
        title: "Chaldea Boys Collection 2026 Pre-Release Campaign",
        revisionId: 1,
        revisionTimestamp: "2026-03-06T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Chaldea_Boys_Collection_2026_Pre-Release_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=March 6, 2026 20:00|end=March 11, 2026 19:59}}
== Login Bonus ==
* Requirement: Clear Fuyuki.
{| class="wikitable"
!Login Day
|Mar 8, 04:00 – Mar 9, 03:59
|Mar 9, 04:00 – Mar 10, 03:59
|-
!Reward
|{{Saint Quartz|1}}
|{{Summon Ticket|1}}
|}`,
      },
      {
        name: "Chaldea Boys Collection 2026 Pre-Release Campaign",
        type: "PRE_RELEASE_CAMPAIGN",
        startsAt: "2026-03-06T00:00:00.000Z",
        endsAt: "2026-03-11T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(
      result.rewardSources
        .flatMap(({ rewards }) => rewards)
        .map(({ expectedAt }) => expectedAt),
    ).toEqual(["2028-03-08T04:00:00.000Z", "2028-03-09T04:00:00.000Z"]);
    expect(result.rewardSources[0]?.rewards[0]?.eligibility).toContain(
      "Clear Fuyuki",
    );
  });

  it("normalises abbreviated login ranges with omitted date text", () => {
    const result = normaliseFandomCampaign(
      {
        pageId: 99,
        title: "Broadcast Campaign",
        revisionId: 1,
        revisionTimestamp: "2025-12-31T00:00:00.000Z",
        contentHash: "sha256:test",
        url: "https://fategrandorder.fandom.com/wiki/Broadcast_Campaign",
        wikitext: `{{EventHeaderJP|type=campaign|start=December 30, 2025 18:00|end=December 31, 2025 23:59}}
== Countdown Login Bonus ==
{| class="wikitable"
!Availability
!Reward
|-
|May 9, 2025 4:00 ~ May 10 2025 3:59 JST
|{{Saint Quartz|1}}
|-
|December 31, 4:00 ~ 23:59 JST
|{{Summon Ticket|1}}
|}`,
      },
      {
        name: "Broadcast Campaign",
        type: "CAMPAIGN",
        startsAt: "2025-12-30T00:00:00.000Z",
        endsAt: "2025-12-31T00:00:00.000Z",
      },
      { retrievedAt: "2026-09-06T00:00:00.000Z" },
    );

    expect(
      result.rewardSources
        .flatMap(({ rewards }) => rewards)
        .map(({ expectedAt }) => expectedAt),
    ).toEqual(["2027-05-09T04:00:00.000Z", "2027-12-31T04:00:00.000Z"]);
  });

  it.each([
    ["fallback", "", "EVENT_END"],
    [
      "whole campaign",
      "*'''Duration:''' May 28, 2025 18:00 ~ June 11, 2025 12:59 JST",
      "EVENT_END",
    ],
    [
      "shorter section with the same end",
      "*'''Duration:''' June 1, 2025 18:00 ~ June 11, 2025 12:59 JST",
      "UNKNOWN",
    ],
  ])(
    "keeps optional interludes separate and classifies the %s period",
    (_label, period, dateBasis) => {
      const result = normaliseFandomCampaign(
        {
          pageId: 100,
          title: "Pre-Release Campaign",
          revisionId: 1,
          revisionTimestamp: "2025-05-28T00:00:00.000Z",
          contentHash: "sha256:test",
          url: "https://fategrandorder.fandom.com/wiki/Pre-Release_Campaign",
          wikitext: `{{EventHeaderJP|type=campaign|start=May 28, 2025 18:00|end=June 11, 2025 12:59}}
== Interludes Unlocked for Unsummoned Servants ==
${period}
{| class="wikitable"
!Servant
!Interlude
!Reward
!Requirements
|-
|{{Iskandar}}
|Interlude 1
|{{Saint Quartz|2}}
|Clear Orleans
|-
|{{Odysseus}}
|Interlude 1
|{{Saint Quartz|2}}
|Clear Fuyuki
|}`,
        },
        {
          name: "Pre-Release Campaign",
          type: "PRE_RELEASE_CAMPAIGN",
          startsAt: "2025-05-28T00:00:00.000Z",
          endsAt: "2025-06-11T00:00:00.000Z",
        },
        { retrievedAt: "2026-09-06T00:00:00.000Z" },
      );

      expect(result.rewardSources).toHaveLength(2);
      expect(
        result.rewardSources.every((source) =>
          source.rewards.every((reward) => reward.dateBasis === dateBasis),
        ),
      ).toBe(true);
      expect(
        new Set(result.rewardSources.map(({ sourceKey }) => sourceKey)).size,
      ).toBe(2);
      expect(result.rewardSources.map(({ name }) => name)).toEqual([
        "Iskandar: Interlude 1",
        "Odysseus: Interlude 1",
      ]);
      expect(
        result.rewardSources.every(
          ({ rewards }) => rewards[0]?.defaultIncluded === false,
        ),
      ).toBe(true);
      expect(result.rewardSources[0]?.rewards[0]?.eligibility).toContain(
        "Clear Orleans",
      );
    },
  );
});
