import { describe, expect, it } from "vitest";
import {
  rewardReviewSnapshot,
  type ReviewEvent,
} from "~/server/services/curator-review";
import {
  publicReward,
  publicRewardReviewSelect,
} from "~/server/services/public-reward-review";

function fixture() {
  const source = {
    id: "source",
    type: "QUEST_CLEAR",
    evidenceUrl: "https://example.test/rewards",
  };
  const reward = {
    id: "grail",
    rewardSourceId: source.id,
    itemType: "HOLY_GRAIL",
    amount: 1,
    expectedAt: new Date("2027-01-01"),
    nature: "DETERMINISTIC",
    eligibility: null,
    storyWarId: null,
    storyReleaseAt: null,
    defaultIncluded: true,
    reviewedAt: null,
    curation: null,
    reviews: [],
  } as unknown as ReviewEvent["rewardSources"][number]["rewards"][number];
  const event = {
    startsAt: new Date("2027-01-01"),
    curation: null,
    rewardSources: [{ ...source, rewards: [reward] }],
  } as unknown as ReviewEvent;
  const snapshot = rewardReviewSnapshot(event, reward);
  reward.reviews = [
    {
      ...snapshot,
      id: "review",
      rewardId: reward.id,
      actorId: "private-curator",
      createdAt: new Date("2026-10-04"),
    },
  ];
  return { source, reward, event };
}
describe("public reward review state", () => {
  it("inherits date-only precision for an end-bound reward", () => {
    const { reward, source, event } = fixture();
    Object.assign(event, {
      name: "Campaign",
      endsAt: new Date("2027-01-01T14:59:00Z"),
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      status: "PROJECTED",
      updatedAt: new Date("2026-10-10"),
    });
    reward.dateBasis = "EVENT_END";
    expect(publicReward(reward, source, event).expectedAtPrecision).toBe(
      "DATE_ONLY",
    );
    reward.dateBasis = "UNKNOWN";
    expect(publicReward(reward, source, event).expectedAtPrecision).toBe(
      "EXACT",
    );
    reward.dateBasis = "EVENT_END";
    event.dateOverlay = {
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      startStatus: "OFFICIAL",
      endStatus: "OFFICIAL",
      sourceUrl: "https://example.test/announcement",
      retrievedAt: new Date("2026-10-10"),
      updatedAt: new Date("2026-10-10"),
    } as never;
    expect(publicReward(reward, source, event).expectedAtPrecision).toBe(
      "EXACT",
    );
    event.dateOverlay = null;
    reward.curation = {
      active: true,
      ownedFields: ["expectedAt"],
      expectedAt: new Date("2027-01-02T14:59:00Z"),
    } as never;
    expect(publicReward(reward, source, event).expectedAtPrecision).toBe(
      "EXACT",
    );
  });
  it("keeps metadata-only reviews current but detects a changed effective date", () => {
    const { reward, source, event } = fixture();
    reward.dateBasis = "EVENT_END";
    expect(publicReward(reward, source, event).reviewStatus).toBe("REVIEWED");
    reward.dateOverlay = { expectedAt: new Date("2027-01-03") } as never;
    expect(publicReward(reward, source, event).reviewStatus).toBe(
      "NEEDS_REVIEW",
    );
  });
  it("recognises a curator review without changing the imported reward or legacy timestamp", () => {
    const { reward, source, event } = fixture();
    const result = publicReward(reward, source, event);
    expect(result.reviewStatus).toBe("REVIEWED");
    expect(result.reviewedAt).toEqual(new Date("2026-10-04"));
    expect(reward.reviewedAt).toBeNull();
    expect(result.itemType).toBe("HOLY_GRAIL");
    expect(result.amount).toBe(1);
    for (const field of [
      "reviews",
      "rewardSourceId",
      "curation",
      "actorId",
      "sourceHash",
      "effectiveHash",
      "snapshot",
    ])
      expect(result).not.toHaveProperty(field);
    expect(publicRewardReviewSelect.select).not.toHaveProperty("actorId");
  });
  it.each(["amount", "evidence", "date shift", "story", "hidden"])(
    "reopens a review after a changed %s",
    (change) => {
      const { reward, source, event } = fixture();
      if (change === "amount") reward.amount = 2;
      if (change === "evidence") source.evidenceUrl += "/new";
      if (change === "story") reward.storyWarId = 100;
      if (change === "date shift" || change === "hidden")
        event.curation = {
          active: true,
          hidden: change === "hidden",
          shiftRewardDates: true,
          startsAt: new Date("2027-01-02"),
        } as never;
      expect(publicReward(reward, source, event)).toMatchObject({
        reviewStatus: "NEEDS_REVIEW",
        reviewedAt: null,
      });
    },
  );
  it("does not promote a legacy timestamp to a current review", () => {
    const { reward, source, event } = fixture();
    reward.reviews = [];
    reward.reviewedAt = new Date("2026-01-01");
    expect(publicReward(reward, source, event)).toMatchObject({
      reviewStatus: "UNREVIEWED",
      reviewedAt: null,
    });
  });
  it("keeps a review current after unrelated event or import timestamp changes", () => {
    const { reward, source, event } = fixture();
    event.name = "Renamed";
    event.lastSyncedAt = new Date("2026-10-05");
    reward.updatedAt = new Date("2026-10-05");
    expect(publicReward(reward, source, event).reviewStatus).toBe("REVIEWED");
  });
  it("detects source changes underneath a reward correction", () => {
    const { reward, source, event } = fixture();
    reward.curation = {
      active: true,
      itemType: "HOLY_GRAIL",
      amount: 1,
      expectedAt: reward.expectedAt,
      nature: reward.nature,
      eligibility: null,
      defaultIncluded: true,
    } as never;
    const snapshot = rewardReviewSnapshot(event, reward);
    reward.reviews[0] = { ...reward.reviews[0]!, ...snapshot };
    expect(publicReward(reward, source, event).reviewStatus).toBe("REVIEWED");
    reward.amount = 2;
    expect(publicReward(reward, source, event)).toMatchObject({
      amount: 1,
      reviewStatus: "NEEDS_REVIEW",
      reviewedAt: null,
    });
  });
});
