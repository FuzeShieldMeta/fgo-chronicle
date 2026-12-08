import { describe, expect, it } from "vitest";
import {
  countEventRewardChanges,
  eventRewardChangeBreakdown,
} from "../../scripts/lib/reward-reconciliation.mjs";

const reward = {
  sourceKey: "reward",
  itemType: "SAINT_QUARTZ",
  amount: 2,
  expectedAt: "2026-10-09T00:00:00Z",
  dateBasis: "UNKNOWN",
  nature: "QUEST_CLEAR",
  defaultIncluded: false,
};
const source = {
  id: "source",
  sourceKey: "source",
  name: "Quest",
  type: "QUEST",
  status: "PROJECTED",
  evidenceUrl: "https://example.com",
  rewards: [reward],
};
const event = { rewardSources: [source] };
const empty = {
  dateBasisOnly: 0,
  rewardUpdates: 0,
  newRewards: 0,
  sourceUpdates: 0,
  removedRecords: 0,
};
/** @param {Record<string, any>} changes */
const desired = (changes) => [
  { ...source, rewards: [{ ...reward, ...changes }] },
];

describe("reward change breakdown", () => {
  it("counts date metadata separately", () => {
    expect(
      eventRewardChangeBreakdown(event, desired({ dateBasis: "EVENT_END" })),
    ).toEqual({ ...empty, dateBasisOnly: 1 });
  });
  it.each([
    { amount: 3 },
    { itemType: "SUMMON_TICKET" },
    { expectedAt: "2026-10-10T00:00:00Z" },
    { nature: "LOGIN" },
    { eligibility: "Clear Fuyuki" },
    { defaultIncluded: true },
    { storyWarId: 100 },
    { storyReleaseAt: "2026-10-10T00:00:00Z" },
  ])("counts content and metadata edits once: %j", (changes) => {
    const sources = desired({ ...changes, dateBasis: "EVENT_END" });
    expect(eventRewardChangeBreakdown(event, sources)).toEqual({
      ...empty,
      rewardUpdates: 1,
    });
    expect(countEventRewardChanges(event, sources)).toBe(1);
  });
  it("does not count ignored content edits for reviewed rewards", () => {
    const reviewed = {
      rewardSources: [
        { ...source, rewards: [{ ...reward, reviewedAt: new Date() }] },
      ],
    };
    expect(
      eventRewardChangeBreakdown(
        reviewed,
        desired({ amount: 99, dateBasis: "EVENT_END" }),
      ),
    ).toEqual({ ...empty, dateBasisOnly: 1 });
    expect(countEventRewardChanges(reviewed, desired({ amount: 99 }))).toBe(0);
  });
  it("does not count ignored content edits for frozen events", () => {
    expect(
      eventRewardChangeBreakdown(
        event,
        desired({ amount: 99, dateBasis: "EVENT_END" }),
        { insertMissingOnly: true },
      ),
    ).toEqual({ ...empty, dateBasisOnly: 1 });
  });
  it.each(["CURATED", "OFFICIAL"])("skips protected %s sources", (status) => {
    expect(
      eventRewardChangeBreakdown(
        { rewardSources: [{ ...source, status }] },
        desired({ amount: 99, dateBasis: "EVENT_END" }),
      ),
    ).toEqual(empty);
  });
  it("counts additions, source changes and removals separately", () => {
    expect(eventRewardChangeBreakdown({}, [source])).toEqual({
      ...empty,
      newRewards: 1,
    });
    expect(
      eventRewardChangeBreakdown(event, [
        {
          ...source,
          name: "Updated",
          rewards: [reward, { ...reward, sourceKey: "new" }],
        },
      ]),
    ).toEqual({ ...empty, newRewards: 1, sourceUpdates: 1 });
    expect(
      eventRewardChangeBreakdown(event, [], { obsoleteSourceIds: [source.id] }),
    ).toEqual({ ...empty, removedRecords: 1 });
    expect(
      eventRewardChangeBreakdown(
        { rewardSources: [{ ...source, rewards: [] }] },
        [],
        { obsoleteSourceIds: [source.id] },
      ),
    ).toEqual({ ...empty, removedRecords: 1 });
  });
  it("leaves unchanged and implicit UNKNOWN metadata alone", () => {
    expect(
      eventRewardChangeBreakdown(event, desired({ dateBasis: undefined })),
    ).toEqual(empty);
  });
});
