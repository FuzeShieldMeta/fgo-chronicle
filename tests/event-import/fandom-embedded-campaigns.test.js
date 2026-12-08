import { describe, expect, it, vi } from "vitest";
import { embeddedCampaignRewards } from "../../scripts/lib/fandom-embedded-campaigns.mjs";

/** @param {number} pageId @param {string} title @param {string} wikitext */
const page = (pageId, title, wikitext) => ({
  pageId,
  title,
  wikitext,
  url: `https://fategrandorder.fandom.com/wiki/${title}`,
  contentHash: `sha256:${pageId}`,
});
const event = {
  sourceKey: "parent",
  sourceStartsAt: "2026-08-01T00:00:00Z",
  sourceEndsAt: "2026-08-12T00:00:00Z",
  endsAt: "2028-08-12T00:00:00Z",
};
describe("embedded campaign pages", () => {
  it("does not traverse a separate campaign, even with incomplete header dates", async () => {
    for (const header of [
      "{{EventHeaderJP|start=September 1, 2026 9:00}}",
      "{{EventHeaderJP|type=campaign}}",
    ]) {
      const child = page(
        2,
        "Campaign/Other",
        `${header}\n{{:Campaign/Other/Rewards}}`,
      );
      const grandchild = page(
        3,
        "Campaign/Other/Rewards",
        "== Mana Prism Exchange ==\n{|\n!Item\n!Stock\n!Cost\n!Total\n|-\n|{{Summon Ticket}}\n|10\n|10\n|100\n|}",
      );
      const fetch = vi.fn(async (/** @type {string[]} */ titles) =>
        [child, grandchild].filter((p) => titles.includes(p.title)),
      );
      const result = await embeddedCampaignRewards(
        page(1, "Campaign", "{{:Campaign/Other}}{{:Campaign/Other/Rewards}}"),
        event,
        fetch,
        "2026-10-14T00:00:00Z",
      );
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(result.rewardSources).toEqual([]);
    }
  });
  it("retains conflicting login periods for review without counting their income", async () => {
    const child = page(
      2,
      "Campaign/Rewards",
      `{| class="wikitable"
!Campaign Duration
|August 3, 2026 04:00 ~ August 17, 2026 03:59 JST
|-
!Campaign Duration
|August 5, 2026 04:00 ~ August 19, 2026 03:59 JST
|}
{| class="wikitable"
!colspan=2|[Limited-Time] Login Bonus
|-
!Login Count
|7
|-
!Present
|{{Summon Ticket|10}}
|}`,
    );
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Rewards}}"),
      event,
      async () => [child],
      "2026-10-14T00:00:00Z",
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      amount: 10,
      dateBasis: "UNKNOWN",
      defaultIncluded: false,
    });
    expect(result.issues.some((issue) => issue.severity === "WARNING")).toBe(
      true,
    );
  });
  it("does not place a login count beyond its labelled availability period", async () => {
    const child = page(
      2,
      "Campaign/Rewards",
      `{| class="wikitable"
!Campaign Duration
|August 3, 2026 04:00 ~ August 5, 2026 03:59 JST
|}
{| class="wikitable"
!colspan=2|[Limited-Time] Login Bonus
|-
!Login Count
|7
|-
!Present
|{{Summon Ticket|10}}
|}`,
    );
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Rewards}}"),
      event,
      async () => [child],
      "2026-10-14T00:00:00Z",
    );
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      dateBasis: "UNKNOWN",
      defaultIncluded: false,
    });
  });
  it("uses captioned login counts and labelled periods, not permanent milestones or usage periods", async () => {
    const child = page(
      2,
      "Campaign/Rewards",
      `|-|[I]=
{| class="wikitable"
|-
!Campaign Duration
|August 3, 2026 04:00 ~ August 17, 2026 03:59 JST
|-
!Requirements
|Clear [[Fuyuki]]
|-
!Teapot Usage Period
|August 3, 2026 04:00 ~ September 30, 2026 23:59 JST
|}
{| class="wikitable"
!colspan=2|[Limited-Time] Cumulative Login Bonus
|-
!Login Count
|7
|-
!Present
|{{Summon Ticket|10}}
|}
{| class="wikitable"
!colspan=2|[Permanent] Renewed Login Milestones
|-
!Login Milestone
|100
|-
!Present
|{{Saint Quartz|30}}
|}`,
    );
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Rewards}}"),
      event,
      async () => [child],
      "2026-10-14T00:00:00Z",
    );
    expect(result.rewardSources).toHaveLength(1);
    expect(result.rewardSources[0]?.rewards[0]).toMatchObject({
      itemType: "SUMMON_TICKET",
      amount: 10,
      expectedAt: "2028-08-08T19:00:00.000Z",
      eligibility: "Log in for day 7. Requirement: Clear Fuyuki.",
    });
  });
  it("does not import a child already listed independently", async () => {
    const fetch = vi.fn();
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Rewards}}"),
      event,
      fetch,
      "2026-10-14T00:00:00Z",
      new Set(["Campaign/Rewards"]),
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(result.rewardSources).toEqual([]);
  });
  it("follows only explicit children, stops cycles and preserves child provenance", async () => {
    const child = page(
      2,
      "Campaign/Rewards",
      '{{:Campaign/Rewards}}\n== Mana Prism Exchange ==\n{| class="wikitable"\n!Item\n!Stock\n!Cost\n!Total\n|-\n|{{Summon Ticket}}\n|10\n|10\n|100\n|}',
    );
    const fetch = vi.fn(async () => [child]);
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Rewards}}{{:Other/Rewards}}"),
      event,
      fetch,
      "2026-10-14T00:00:00Z",
      new Set(["Campaign"]),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(["Campaign/Rewards"]);
    expect(result.sources[0]?.url).toBe(child.url);
    expect(result.rewardSources[0]?.rewards[0]?.amount).toBe(10);
    expect(result.rewardSources[0]?.eventSourceKey).toBe("parent");
  });
  it("does not absorb separately dated campaigns", async () => {
    const child = page(
      2,
      "Campaign/Other",
      "{{EventHeaderJP|start=August 1, 2026 9:00}}\n== Login Bonus ==\n{|\n! Day !! Reward\n|-\n|1||{{Saint Quartz|30}}\n|}",
    );
    const result = await embeddedCampaignRewards(
      page(1, "Campaign", "{{:Campaign/Other}}"),
      event,
      async () => [child],
      "2026-10-14T00:00:00Z",
    );
    expect(result.rewardSources).toEqual([]);
  });
  it("bounds the download without silently truncating", async () => {
    const fetch = vi.fn();
    const parent = page(
      1,
      "Campaign",
      Array.from({ length: 25 }, (_, i) => `{{:Campaign/${i}}}`).join("\n"),
    );
    const result = await embeddedCampaignRewards(
      parent,
      event,
      fetch,
      "2026-10-14T00:00:00Z",
    );
    expect(fetch).not.toHaveBeenCalled();
    expect(result.issues[0]?.severity).toBe("WARNING");
  });
});
