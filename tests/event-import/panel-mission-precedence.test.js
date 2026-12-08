import { describe, expect, it } from "vitest";
import { preferAtlasPanelMissions } from "../../scripts/lib/panel-mission-precedence.mjs";

/** @param {boolean} atlas @param {string} [key] */
function dataset(atlas, key = "event") {
  return {
    events: [
      {
        sourceKey: key,
        startsAt: "2027-01-01T00:00:00Z",
        endsAt: "2027-01-15T03:59:00Z",
      },
    ],
    rewardSources: [0, 9].map((number) => ({
      sourceKey: `${key}:${number}`,
      eventSourceKey: key,
      type: atlas ? "LIMITED_MISSION" : "MASTER_MISSION",
      name: atlas
        ? number
          ? "【⑨】Clear quest"
          : "パネルミッションをコンプリートせよ"
        : `Panel Missions: mission ${number} — Clear quest`,
      rewards: [
        {
          itemType: number ? "SAINT_QUARTZ" : "SUMMON_TICKET",
          amount: number ? 1 : 5,
          defaultIncluded: true,
          expectedAt: "2027-01-15T03:59:59Z",
        },
      ],
    })),
  };
}

describe("numbered panel mission precedence", () => {
  it("replaces only an identical complete panel set", () => {
    const fandom = dataset(false, "wiki");
    const shop = {
      sourceKey: "shop",
      name: "Mana Prism Exchange",
      eventSourceKey: "wiki",
      type: "MANA_PRISM_EXCHANGE",
      rewards: [],
    };
    fandom.rewardSources.push(shop);
    expect(
      preferAtlasPanelMissions(fandom, dataset(true)).rewardSources,
    ).toEqual([shop]);
    expect(fandom.rewardSources).toHaveLength(3);
  });
  it.each(["amount", "date", "inclusion", "number", "missing"])(
    "keeps conflicting or partial sets: %s",
    (kind) => {
      const atlas = dataset(true);
      const row = atlas.rewardSources[1];
      const reward = row?.rewards[0];
      if (!row || !reward) throw new Error("Missing panel fixture");
      if (kind === "amount") reward.amount = 2;
      if (kind === "date") reward.expectedAt = "2027-01-16T00:00:00Z";
      if (kind === "inclusion") reward.defaultIncluded = false;
      if (kind === "number") row.name = "【⑩】Clear quest";
      if (kind === "missing") atlas.rewardSources.pop();
      const fandom = dataset(false);
      expect(preferAtlasPanelMissions(fandom, atlas).rewardSources).toEqual(
        fandom.rewardSources,
      );
    },
  );
  it("leaves ambiguous event identities unresolved", () => {
    const atlas = dataset(true, "first");
    const second = dataset(true, "second");
    atlas.events.push(...second.events);
    atlas.rewardSources.push(...second.rewardSources);
    const fandom = dataset(false);
    expect(preferAtlasPanelMissions(fandom, atlas).rewardSources).toEqual(
      fandom.rewardSources,
    );
  });
  it("does not replace rewards from an Atlas event blocked by a source error", () => {
    const atlas = {
      ...dataset(true),
      issues: [{ severity: "ERROR", sourceKey: "event:failure" }],
    };
    const fandom = dataset(false);
    expect(preferAtlasPanelMissions(fandom, atlas).rewardSources).toEqual(
      fandom.rewardSources,
    );
  });
  it("requires matching schedule times, not just the same calendar day", () => {
    const atlas = dataset(true);
    const event = atlas.events[0];
    if (!event) throw new Error("Missing event fixture");
    event.startsAt = "2027-01-01T12:00:00Z";
    const fandom = dataset(false);
    expect(preferAtlasPanelMissions(fandom, atlas).rewardSources).toEqual(
      fandom.rewardSources,
    );
  });
});
