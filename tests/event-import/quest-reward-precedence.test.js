import { describe, expect, it } from "vitest";
import { preferAtlasQuestRewards } from "../../scripts/lib/quest-reward-precedence.mjs";
import { questNameEvidence } from "../../scripts/lib/fandom-campaign-adapter.mjs";

/** @param {string} sourceKey */
const event = (sourceKey) => ({
  sourceKey,
  startsAt: "2028-08-01T00:00:00Z",
  endsAt: "2028-08-12T00:00:00Z",
});
const reward = {
  itemType: "SUMMON_TICKET",
  amount: 1,
  defaultIncluded: true,
  nature: "CONDITIONAL",
};
/** @param {string} sourceKey @param {string} eventSourceKey @param {string} name */
const source = (sourceKey, eventSourceKey, name) => ({
  sourceKey,
  eventSourceKey,
  evidenceSourceKey: "fandom:JP:page:1",
  type: "QUEST_CLEAR",
  name,
  rewards: [{ ...reward }],
});
const wiki = source("wiki", "wiki-event", "Quests: English quest");
const atlas = source("atlas", "atlas-event", "日本語クエスト");
const evidence = questNameEvidence([
  {
    pageId: 1,
    wikitext: "{{Questheader|jpname=日本語クエスト|enname=English quest}}",
  },
]);
/** @param {Record<string, any>} row */
const data = (row) => ({
  events: [event(row.eventSourceKey)],
  rewardSources: [row],
});

describe("source-backed quest precedence", () => {
  it("keeps missions with different story requirements, release gates or eligibility", () => {
    const mission = {
      ...wiki,
      name: "Missions: Clear story",
      type: "MASTER_MISSION",
      eventSourceKey: "same",
    };
    const other = {
      ...atlas,
      name: "Clear story",
      type: "MASTER_MISSION",
      eventSourceKey: "same",
    };
    for (const field of ["storyWarId", "storyReleaseAt", "eligibility"]) {
      const values =
        field === "storyWarId"
          ? [100, 200]
          : field === "storyReleaseAt"
            ? ["2028-08-01T00:00:00Z", "2028-08-03T00:00:00Z"]
            : ["Clear chapter 100", "Clear chapter 200"];
      expect(
        preferAtlasQuestRewards(
          data({ ...mission, rewards: [{ ...reward, [field]: values[0] }] }),
          data({ ...other, rewards: [{ ...reward, [field]: values[1] }] }),
        ).rewardSources,
      ).toHaveLength(1);
    }
  });
  it("uses bilingual quest evidence for equivalent clear conditions but keeps additional conditions", () => {
    const f = data({
      ...wiki,
      rewards: [{ ...reward, eligibility: "Clear English quest." }],
    });
    const a = data({
      ...atlas,
      rewards: [{ ...reward, eligibility: "Clear 日本語クエスト." }],
    });
    expect(preferAtlasQuestRewards(f, a, evidence).rewardSources).toEqual([]);
    expect(
      preferAtlasQuestRewards(
        data({
          ...wiki,
          rewards: [{ ...reward, eligibility: "English quest" }],
        }),
        a,
        evidence,
      ).rewardSources,
    ).toEqual([]);
    expect(
      preferAtlasQuestRewards(
        f,
        data({
          ...atlas,
          rewards: [
            {
              ...reward,
              eligibility: "Clear 日本語クエスト. Clear Fuyuki first.",
            },
          ],
        }),
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
  });
  it("preserves reviewed and curated source definitions", () => {
    expect(
      preferAtlasQuestRewards(
        data({ ...wiki, status: "CURATED" }),
        data(atlas),
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
    expect(
      preferAtlasQuestRewards(
        data({
          ...wiki,
          rewards: [{ ...reward, reviewedAt: "2026-10-14T00:00:00Z" }],
        }),
        data(atlas),
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
  });
  it("uses bilingual evidence despite different reward dates", () => {
    expect(
      preferAtlasQuestRewards(data(wiki), data(atlas), evidence).rewardSources,
    ).toEqual([]);
  });
  it("retains a translated name without evidence, or conflicting amounts", () => {
    expect(
      preferAtlasQuestRewards(data(wiki), data(atlas)).rewardSources,
    ).toHaveLength(1);
    expect(
      preferAtlasQuestRewards(
        data(wiki),
        data({ ...atlas, rewards: [{ ...reward, amount: 3 }] }),
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
  });
  it("retains ambiguous source and target matches", () => {
    expect(
      preferAtlasQuestRewards(
        {
          ...data(wiki),
          rewardSources: [wiki, { ...wiki, sourceKey: "other" }],
        },
        data(atlas),
        evidence,
      ).rewardSources,
    ).toHaveLength(2);
    expect(
      preferAtlasQuestRewards(
        data(wiki),
        {
          ...data(atlas),
          rewardSources: [atlas, { ...atlas, sourceKey: "other" }],
        },
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
  });
  it("retains nonoverlapping events and unrelated shops", () => {
    expect(
      preferAtlasQuestRewards(
        data(wiki),
        {
          ...data(atlas),
          events: [
            {
              ...event("atlas-event"),
              startsAt: "2029-08-01T00:00:00Z",
              endsAt: "2029-08-12T00:00:00Z",
            },
          ],
        },
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
    expect(
      preferAtlasQuestRewards(
        data({ ...wiki, type: "MANA_PRISM_EXCHANGE" }),
        data(atlas),
        evidence,
      ).rewardSources,
    ).toHaveLength(1);
  });
});
