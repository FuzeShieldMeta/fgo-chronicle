import { describe, expect, it } from "vitest";
import {
  describeEventReview,
  eventReviewSnapshot,
  rewardReviewSnapshot,
  reviewState,
  type ReviewEvent,
} from "~/server/services/curator-review";
import {
  buildCuratorQueue,
  curatorQueueSchema,
} from "~/server/services/curator-queue";

function fixture(id = "event"): ReviewEvent {
  const date = new Date("2027-01-01");
  return {
    id,
    sourceKey: `qa:${id}`,
    familyId: null,
    name: "Imported event",
    type: "MAIN_EVENT",
    startsAt: date,
    endsAt: new Date("2027-01-10"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    sourceUrl: "https://example.test/event",
    sourceRegion: "JP",
    sourceStartsAt: date,
    sourceStartsAtPrecision: null,
    sourceEndsAt: date,
    sourceEndsAtPrecision: null,
    projectionMethod: "TWO_CALENDAR_YEARS",
    lastSyncedAt: date,
    sourceContentHash: "import-hash",
    hasLottery: false,
    hasRaid: false,
    wikiUrl: null,
    wikiUrlReviewedAt: null,
    wikiUrlLocked: false,
    createdAt: date,
    updatedAt: date,
    curation: null,
    globalBaseline: null,
    dateOverlay: null,
    dateEvidence: [],
    reviews: [],
    rewardSources: [
      {
        id: `source-${id}`,
        sourceKey: `qa:source:${id}`,
        eventId: id,
        name: "Rewards",
        type: "QUEST_CLEAR",
        status: "PROJECTED",
        evidenceUrl: "https://example.test/rewards",
        lastVerifiedAt: date,
        createdAt: date,
        updatedAt: date,
        rewards: [
          {
            id: `reward-${id}`,
            sourceKey: `qa:reward:${id}`,
            rewardSourceId: `source-${id}`,
            dateBasis: "UNKNOWN",
            dateOverlay: null,
            itemType: "SAINT_QUARTZ",
            amount: 10,
            expectedAt: date,
            nature: "DETERMINISTIC",
            eligibility: null,
            storyWarId: null,
            storyReleaseAt: null,
            defaultIncluded: true,
            reviewedAt: date,
            createdAt: date,
            updatedAt: date,
            curation: null,
            globalBaseline: null,
            reviews: [],
          },
        ],
      },
    ],
  };
}

function reviewed(event: ReviewEvent) {
  const snapshot = eventReviewSnapshot(event);
  event.reviews = [
    {
      id: "review",
      eventId: event.id,
      actorId: "curator",
      createdAt: new Date("2026-01-01"),
      sourceHash: snapshot.sourceHash,
      effectiveHash: snapshot.effectiveHash,
    },
  ];
  return event;
}
function correction(event: ReviewEvent) {
  return {
    ownedFields: ["name", "startsAt", "endsAt", "hidden", "shiftRewardDates"],
    eventId: event.id,
    revision: 1,
    active: true,
    name: "Corrected",
    startsAt: new Date("2027-02-01"),
    endsAt: null,
    startsAtPrecision: "EXACT" as const,
    endsAtPrecision: null,
    hidden: false,
    shiftRewardDates: true,
    updatedAt: new Date(),
  };
}

describe("curator review fingerprints", () => {
  it("does not treat legacy metadata as an explicit review", () => {
    const event = fixture();
    expect(
      describeEventReview(event).rewardSources[0]?.rewards[0]?.review.status,
    ).toBe("UNREVIEWED");
    expect(describeEventReview(event).review.status).toBe("UNREVIEWED");
  });
  it("ignores synchronisation and legacy verification timestamps", () => {
    const event = reviewed(fixture());
    const snapshot = eventReviewSnapshot(event);
    const reward = event.rewardSources[0]!.rewards[0]!;
    const rewardSnapshot = rewardReviewSnapshot(event, reward);
    event.updatedAt = new Date();
    event.lastSyncedAt = new Date();
    event.sourceContentHash = "unrelated-export-change";
    event.rewardSources[0]!.lastVerifiedAt = new Date();
    reward.reviewedAt = null;
    reward.updatedAt = new Date();
    expect(eventReviewSnapshot(event)).toEqual(snapshot);
    expect(rewardReviewSnapshot(event, reward)).toEqual(rewardSnapshot);
    expect(describeEventReview(event).review.status).toBe("REVIEWED");
  });
  it("requires re-review when source values change beneath a correction", () => {
    const event = fixture();
    event.curation = correction(event);
    reviewed(event);
    const effectiveHash = eventReviewSnapshot(event).effectiveHash;
    event.name = "Changed source";
    expect(eventReviewSnapshot(event).effectiveHash).toBe(effectiveHash);
    expect(describeEventReview(event).review).toMatchObject({
      status: "NEEDS_REVIEW",
      sourceChanged: true,
    });
  });
  it("detects inherited reward shifts, story requirements and evidence changes", () => {
    const event = fixture();
    const reward = event.rewardSources[0]!.rewards[0]!;
    const snapshot = rewardReviewSnapshot(event, reward);
    const previous = [{ ...snapshot, createdAt: new Date() }];
    event.curation = correction(event);
    expect(
      reviewState(rewardReviewSnapshot(event, reward), previous),
    ).toMatchObject({ status: "NEEDS_REVIEW", sourceChanged: false });
    event.curation = null;
    reward.storyWarId = 100;
    expect(
      reviewState(rewardReviewSnapshot(event, reward), previous).sourceChanged,
    ).toBe(true);
    reward.storyWarId = null;
    event.rewardSources[0]!.evidenceUrl = "https://example.test/new";
    expect(
      reviewState(rewardReviewSnapshot(event, reward), previous).sourceChanged,
    ).toBe(true);
  });
});

describe("curator queue", () => {
  it("keeps reviewed parents in outstanding work when a reward is unreviewed", () => {
    const rows = buildCuratorQueue(
      [reviewed(fixture())],
      curatorQueueSchema.parse({}),
    );
    expect(rows.count).toBe(1);
    expect(rows.events[0]).toMatchObject({
      eventReview: "REVIEWED",
      rewardCounts: { reviewed: 0, unreviewed: 1 },
    });
  });
  it("uses effective dates and both names with deterministic pagination", () => {
    const events = Array.from({ length: 30 }, (_, index) =>
      fixture(`event-${index.toString().padStart(2, "0")}`),
    );
    const first = buildCuratorQueue(
      [...events].reverse(),
      curatorQueueSchema.parse({ sort: "EARLIEST" }),
    );
    const second = buildCuratorQueue(
      events,
      curatorQueueSchema.parse({ sort: "EARLIEST", page: 1 }),
    );
    expect(first.events).toHaveLength(25);
    expect(second.events).toHaveLength(5);
    expect(
      new Set([...first.events, ...second.events].map((row) => row.id)).size,
    ).toBe(30);
    const event = fixture();
    event.curation = correction(event);
    for (const search of ["Corrected", "Imported event"]) {
      expect(
        buildCuratorQueue(
          [event],
          curatorQueueSchema.parse({
            search,
            from: new Date("2027-02-01"),
            status: "CURATED",
          }),
        ).count,
      ).toBe(1);
    }
    expect(
      buildCuratorQueue(
        [event],
        curatorQueueSchema.parse({ to: new Date("2027-01-31") }),
      ).count,
    ).toBe(0);
  });
  it("hides hidden records by default and provides an explicit hidden view", () => {
    const event = fixture();
    event.curation = { ...correction(event), hidden: true };
    expect(buildCuratorQueue([event], curatorQueueSchema.parse({})).count).toBe(
      0,
    );
    expect(
      buildCuratorQueue([event], curatorQueueSchema.parse({ view: "HIDDEN" }))
        .count,
    ).toBe(1);
  });
});
