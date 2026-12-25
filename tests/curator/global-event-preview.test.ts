import { describe, expect, it } from "vitest";
import type { GlobalEventCandidate } from "../../generated/prisma";
import {
  buildGlobalEventReport,
  loadGlobalEventExport,
} from "../../scripts/lib/global-event-candidates.mjs";
import { globalCandidateRows } from "~/server/services/global-candidate-queue";
import {
  buildGlobalEventPreview,
  globalEventPreviewSchema,
} from "~/server/services/global-event-preview";
import type { ReviewEvent } from "~/server/services/curator-review";
import { MILLISECONDS_PER_DAY } from "~/shared/global-reconciliation-config";
import {
  buildGlobalPublicationPlan,
  globalPublicationInputSchema,
} from "~/server/services/global-publication-plan";
const stamp = new Date("2026-10-04");
const raw = {
  id: 80002,
  type: "eventQuest",
  name: "JP name",
  startedAt: 1445400000,
  endedAt: 1446652799,
  warIds: [9001],
  missions: [
    {
      id: 21001,
      dispNo: 1,
      endedAt: 1446652799,
      name: "JP mission",
      gifts: [{ id: 1, type: "item", objectId: 2, num: 1 }],
    },
  ],
};
const global = {
  ...raw,
  name: "Global name",
  startedAt: 1508212800,
  endedAt: 1509508799,
  missions: [
    {
      ...raw.missions[0]!,
      endedAt: 1509508799,
      name: "Global mission",
      gifts: [{ id: 1, type: "item", objectId: 2, num: 3 }],
    },
  ],
};
const options = {
  from: new Date("2017-10-01"),
  through: new Date("2017-11-30"),
  databaseInspected: true,
};
const choices = {
  candidateId: "candidate",
  useGlobalEventFields: [],
  useGlobalRewardFields: [],
};
async function fixture() {
  const sources = await Promise.all([
    loadGlobalEventExport(
      "JP",
      { minimumRecords: 1 },
      { body: JSON.stringify([raw]) },
    ),
    loadGlobalEventExport(
      "NA",
      { minimumRecords: 1 },
      { body: JSON.stringify([global]) },
    ),
  ]);
  const sourceKey = "atlas:JP:event:80002:projection:NA";
  const report = buildGlobalEventReport(
    sources[0],
    sources[1],
    [{ id: "event", sourceKey, sourceRegion: "JP" }],
    options,
  );
  const candidate = {
    ...globalCandidateRows(report)[0],
    id: "candidate",
    createdAt: stamp,
  } as GlobalEventCandidate;
  const reward = {
    dateOverlay: null,
    globalBaseline: null,
    id: "reward",
    sourceKey: "atlas:80002:mission:21001:saint_quartz:projection:NA",
    rewardSourceId: "rewards",
    dateBasis: "UNKNOWN",
    itemType: "SAINT_QUARTZ",
    amount: 1,
    expectedAt: new Date("2017-10-31"),
    nature: "CONDITIONAL",
    eligibility: "JP requirement",
    storyWarId: null,
    storyReleaseAt: null,
    defaultIncluded: true,
    reviewedAt: null,
    curation: null,
    reviews: [],
    createdAt: stamp,
    updatedAt: stamp,
  };
  const event = {
    globalBaseline: null,
    dateOverlay: null,
    dateEvidence: [],
    id: "event",
    sourceKey,
    familyId: "family",
    name: "Projected name",
    type: "MAIN_EVENT",
    sourceRegion: "JP",
    sourceStartsAt: new Date(raw.startedAt * 1000),
    sourceStartsAtPrecision: null,
    sourceEndsAt: new Date(raw.endedAt * 1000),
    sourceEndsAtPrecision: null,
    sourceUrl: "https://api.atlasacademy.io/nice/JP/event/80002",
    startsAt: new Date("2017-10-16"),
    endsAt: new Date("2017-10-31"),
    startsAtPrecision: "DATE_ONLY",
    endsAtPrecision: "DATE_ONLY",
    status: "PROJECTED",
    projectionMethod: "TWO_CALENDAR_YEARS",
    lastSyncedAt: stamp,
    sourceContentHash: "JP-hash",
    hasLottery: false,
    hasRaid: false,
    wikiUrl: null,
    wikiUrlReviewedAt: null,
    wikiUrlLocked: false,
    curation: null,
    reviews: [],
    createdAt: stamp,
    updatedAt: stamp,
    rewardSources: [
      {
        id: "rewards",
        sourceKey: "atlas:80002:mission:21001:projection:NA",
        eventId: "event",
        name: "Mission",
        type: "LIMITED_MISSION",
        status: "PROJECTED",
        evidenceUrl: "https://api.atlasacademy.io/nice/JP/event/80002",
        lastVerifiedAt: null,
        rewards: [reward],
        createdAt: stamp,
        updatedAt: stamp,
      },
    ],
  } as ReviewEvent;
  return { candidate, event };
}
describe("Global publication previews", () => {
  it("proposes Global values on stable identities without mutating JP inputs", async () => {
    const { candidate, event } = await fixture();
    const before = JSON.stringify(event);
    const result = buildGlobalEventPreview(
      candidate,
      event,
      choices,
      candidate.id,
    );
    expect(result.ready).toBe(true);
    expect(result.published).toBe(false);
    expect(result.familyId).toBe(event.familyId);
    expect(result.confirmation.status).toBe("OFFICIAL");
    expect(result.resourceDelta).toEqual({ SAINT_QUARTZ: 2 });
    expect(result.fields.find((field) => field.field === "name")!.next).toBe(
      "Global name",
    );
    expect(result.rewards[0]).toMatchObject({
      id: "reward",
      matched: true,
      current: { amount: 1 },
      next: {
        amount: 3,
        id: "reward",
        sourceKey: event.rewardSources[0]!.rewards[0]!.sourceKey,
      },
    });
    expect(JSON.stringify(event)).toBe(before);
    expect(result.jpEvidence.record.id).toBe(80002);
    expect(result.coverageWarning).toContain(
      "Quest rewards were not inspected",
    );
  });
  it("keeps curator values and hidden state unless individual fields are released", async () => {
    const { candidate, event } = await fixture();
    event.curation = {
      eventId: event.id,
      active: true,
      revision: 2,
      ownedFields: ["name", "startsAt", "endsAt", "hidden", "shiftRewardDates"],
      name: "Curator name",
      startsAt: new Date("2017-10-19"),
      endsAt: new Date("2017-11-02"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      hidden: true,
      shiftRewardDates: true,
      updatedAt: stamp,
    };
    const reward = event.rewardSources[0]!.rewards[0]!;
    reward.curation = {
      rewardId: reward.id,
      active: true,
      revision: 2,
      ownedFields: ["amount", "expectedAt", "defaultIncluded"],
      itemType: "SAINT_QUARTZ",
      amount: 8,
      expectedAt: new Date("2017-10-24"),
      nature: "CONDITIONAL",
      eligibility: null,
      defaultIncluded: false,
      updatedAt: stamp,
    };
    const kept = buildGlobalEventPreview(
      candidate,
      event,
      choices,
      candidate.id,
    );
    expect(kept.hidden).toBe(true);
    expect(kept.confirmation.status).toBe("CURATED");
    expect(kept.rewards[0]!.next).toMatchObject({
      amount: 8,
      expectedAt: new Date("2017-10-24"),
      defaultIncluded: false,
    });
    const released = buildGlobalEventPreview(
      candidate,
      event,
      {
        ...choices,
        useGlobalEventFields: ["name", "startsAt", "endsAt"],
        useGlobalRewardFields: [{ rewardId: "reward", fields: ["amount"] }],
      },
      candidate.id,
    );
    expect(released.fields[0]!.next).toBe("Global name");
    expect(released.confirmation.status).toBe("OFFICIAL");
    expect(released.rewards[0]!.next).toMatchObject({
      amount: 3,
      expectedAt: new Date("2017-10-24"),
      defaultIncluded: false,
    });
    expect(released.nextOwnedFields).toEqual(["hidden", "shiftRewardDates"]);
  });
  it("keeps unmatched manual and quest rewards, including undated definitions", async () => {
    const { candidate, event } = await fixture();
    const first = event.rewardSources[0]!.rewards[0]!;
    event.rewardSources[0]!.rewards.push({
      ...first,
      id: "manual",
      sourceKey: "manual:grail",
      itemType: "HOLY_GRAIL",
      expectedAt: null,
    });
    const preview = buildGlobalEventPreview(
      candidate,
      event,
      choices,
      candidate.id,
    );
    expect(
      preview.rewards.find((reward) => reward.id === "manual"),
    ).toMatchObject({
      matched: false,
      warning: "NO_VERIFIED_GLOBAL_REWARD",
      next: { expectedAt: null, itemType: "HOLY_GRAIL" },
    });
    expect(() =>
      buildGlobalEventPreview(
        candidate,
        event,
        {
          ...choices,
          useGlobalRewardFields: [{ rewardId: "manual", fields: ["amount"] }],
        },
        candidate.id,
      ),
    ).toThrow(/Only verified rewards/);
  });
  it("blocks stale assessments and invalid mixed boundaries", async () => {
    const { candidate, event } = await fixture();
    expect(
      buildGlobalEventPreview(candidate, event, choices, "newer").problems,
    ).toContain("SOURCE_ASSESSMENT_SUPERSEDED");
    event.curation = {
      eventId: event.id,
      active: true,
      revision: 2,
      ownedFields: ["endsAt"],
      name: event.name,
      startsAt: event.startsAt,
      endsAt: new Date("2017-10-01"),
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      hidden: false,
      shiftRewardDates: false,
      updatedAt: stamp,
    };
    expect(
      buildGlobalEventPreview(candidate, event, choices, candidate.id).problems,
    ).toContain("INVALID_MIXED_DATE_RANGE");
  });
  it("changes fingerprints after source, membership or curator changes", async () => {
    const { candidate, event } = await fixture();
    const first = buildGlobalEventPreview(
      candidate,
      event,
      choices,
      candidate.id,
    ).fingerprint;
    event.rewardSources[0]!.rewards[0]!.amount++;
    expect(
      buildGlobalEventPreview(candidate, event, choices, candidate.id)
        .fingerprint,
    ).not.toBe(first);
    event.familyId = "other";
    expect(
      buildGlobalEventPreview(candidate, event, choices, candidate.id)
        .fingerprint,
    ).not.toBe(first);
  });
  it("rejects duplicate choices and unknown input fields", () => {
    for (const invalid of [
      { ...choices, useGlobalEventFields: ["name", "name"] },
      { ...choices, useGlobalEventFields: ["hidden"] },
      {
        ...choices,
        useGlobalRewardFields: [
          { rewardId: "reward", fields: ["amount", "amount"] },
        ],
      },
      { ...choices, sourceUrl: "https://evil.example" },
    ])
      expect(globalEventPreviewSchema.safeParse(invalid).success).toBe(false);
  });
  it("does not match duplicate reward keys or altered event associations", async () => {
    const { candidate, event } = await fixture();
    const payload = structuredClone(candidate.snapshot) as Record<
      string,
      unknown
    >;
    const sources = payload.embeddedRewardSources as Array<
      Record<string, unknown>
    >;
    sources.push(structuredClone(sources[0]!));
    const duplicate = buildGlobalEventPreview(
      { ...candidate, snapshot: payload as never },
      event,
      choices,
      candidate.id,
    );
    expect(duplicate.rewards[0]!.matched).toBe(false);
    expect(duplicate.rewards[0]!.next.amount).toBe(1);
    payload.warIds = [9999];
    expect(
      buildGlobalEventPreview(
        { ...candidate, snapshot: payload as never },
        event,
        choices,
        candidate.id,
      ).problems,
    ).toContain("EXISTING_IDENTITY_CHANGED");
  });
  it("shifts a matched source date once while keeping manually dated rewards fixed", async () => {
    const { candidate, event } = await fixture();
    const start = new Date(
      candidate.startsAt!.getTime() + 2 * MILLISECONDS_PER_DAY,
    );
    event.curation = {
      eventId: event.id,
      active: true,
      revision: 1,
      ownedFields: ["startsAt", "shiftRewardDates"],
      name: event.name,
      startsAt: start,
      endsAt: event.endsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      hidden: false,
      shiftRewardDates: true,
      updatedAt: stamp,
    };
    const result = buildGlobalEventPreview(
      candidate,
      event,
      choices,
      candidate.id,
    );
    expect(result.rewards[0]!.next.expectedAt!.getTime()).toBe(
      candidate.endsAt!.getTime() + 2 * MILLISECONDS_PER_DAY,
    );
  });
});

describe("Global publication write plans", () => {
  const inputFor = (
    candidate: GlobalEventCandidate,
    event: ReviewEvent,
    selected = choices,
  ) => ({
    preview: selected,
    expectedFingerprint: buildGlobalEventPreview(
      candidate,
      event,
      selected,
      candidate.id,
    ).fingerprint,
    reason: "Accept verified Global source",
  });

  it("keeps source values separate from shifted display values and retains stable identities", async () => {
    const { candidate, event } = await fixture();
    event.curation = {
      eventId: event.id,
      active: true,
      revision: 4,
      ownedFields: ["name", "startsAt", "shiftRewardDates"],
      name: "Curator name",
      startsAt: new Date(
        candidate.startsAt!.getTime() + 2 * MILLISECONDS_PER_DAY,
      ),
      endsAt: event.endsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      hidden: false,
      shiftRewardDates: true,
      updatedAt: stamp,
    };
    const before = JSON.stringify({ candidate, event });
    const plan = buildGlobalPublicationPlan(
      candidate,
      event,
      inputFor(candidate, event),
      candidate.id,
    );
    expect(plan.eventBaseline.name).toBe("Global name");
    expect(plan.eventBaseline.startsAt).toEqual(candidate.startsAt);
    expect(plan.rewardBaselines[0]).toMatchObject({
      rewardId: "reward",
      sourceKey: event.rewardSources[0]!.rewards[0]!.sourceKey,
      rewardSourceId: "rewards",
      amount: 3,
      expectedAt: candidate.endsAt,
    });
    expect(plan.ownershipChanges).toEqual([]);
    expect(JSON.stringify({ candidate, event })).toBe(before);
    expect(plan).not.toHaveProperty("familyId");
    expect(plan).not.toHaveProperty("playerPlans");
  });

  it("plans only explicit releases and includes revision guards", async () => {
    const { candidate, event } = await fixture();
    event.curation = {
      eventId: event.id,
      active: true,
      revision: 2,
      ownedFields: ["name", "hidden"],
      name: "Curator",
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      startsAtPrecision: "DATE_ONLY",
      endsAtPrecision: "DATE_ONLY",
      hidden: true,
      shiftRewardDates: false,
      updatedAt: stamp,
    };
    const reward = event.rewardSources[0]!.rewards[0]!;
    reward.curation = {
      rewardId: reward.id,
      active: true,
      revision: 7,
      ownedFields: ["amount"],
      itemType: "SAINT_QUARTZ",
      amount: 8,
      expectedAt: null,
      nature: "CONDITIONAL",
      eligibility: null,
      defaultIncluded: false,
      updatedAt: stamp,
    };
    const selected = {
      ...choices,
      useGlobalEventFields: ["name"],
      useGlobalRewardFields: [{ rewardId: reward.id, fields: ["amount"] }],
    };
    const plan = buildGlobalPublicationPlan(
      candidate,
      event,
      inputFor(candidate, event, selected as typeof choices),
      candidate.id,
    );
    expect(plan.ownershipChanges).toEqual([
      {
        targetKind: "EVENT",
        targetId: event.id,
        expectedRevision: 2,
        ownedFields: ["hidden"],
        active: true,
      },
      {
        targetKind: "REWARD",
        targetId: reward.id,
        expectedRevision: 7,
        ownedFields: [],
        active: false,
      },
    ]);
  });

  it("rejects stale event state, superseded sources and substituted candidate IDs", async () => {
    const { candidate, event } = await fixture();
    const input = inputFor(candidate, event);
    event.rewardSources[0]!.rewards[0]!.amount++;
    expect(() =>
      buildGlobalPublicationPlan(candidate, event, input, candidate.id),
    ).toThrow(/Preview the changes again/);
    expect(() =>
      buildGlobalPublicationPlan(
        candidate,
        event,
        inputFor(candidate, event),
        "newer",
      ),
    ).toThrow(/cannot be published/);
    expect(() =>
      buildGlobalPublicationPlan(
        candidate,
        event,
        { ...input, preview: { ...choices, candidateId: "different" } },
        candidate.id,
      ),
    ).toThrow(/different source assessment/);
  });

  it("does not include unmatched or ambiguous rewards in source writes", async () => {
    const { candidate, event } = await fixture();
    const reward = event.rewardSources[0]!.rewards[0]!;
    event.rewardSources[0]!.rewards.push({
      ...reward,
      id: "manual",
      sourceKey: "manual:reward",
      expectedAt: null,
    });
    const plan = buildGlobalPublicationPlan(
      candidate,
      event,
      inputFor(candidate, event),
      candidate.id,
    );
    expect(plan.rewardBaselines.map((row) => row.rewardId)).toEqual(["reward"]);
    const payload = structuredClone(candidate.snapshot) as Record<
      string,
      unknown
    >;
    const sources = payload.embeddedRewardSources as unknown[];
    sources.push(structuredClone(sources[0]));
    const duplicate = { ...candidate, snapshot: payload as never };
    expect(
      buildGlobalPublicationPlan(
        duplicate,
        event,
        inputFor(duplicate, event),
        candidate.id,
      ).rewardBaselines,
    ).toEqual([]);
  });

  it("keeps the baseline identity stable across audit reasons and ownership releases", async () => {
    const { candidate, event } = await fixture();
    const input = inputFor(candidate, event);
    const first = buildGlobalPublicationPlan(
      candidate,
      event,
      input,
      candidate.id,
    );
    const second = buildGlobalPublicationPlan(
      candidate,
      event,
      { ...input, reason: "Another audit reason" },
      candidate.id,
    );
    expect(second.baselineHash).toBe(first.baselineHash);
    const selected = { ...choices, useGlobalEventFields: ["name"] };
    expect(
      buildGlobalPublicationPlan(
        candidate,
        event,
        inputFor(candidate, event, selected as typeof choices),
        candidate.id,
      ).baselineHash,
    ).toBe(first.baselineHash);
  });

  it("accepts only bounded audit text and server-issued preview fingerprints", () => {
    const valid = {
      preview: choices,
      expectedFingerprint: "a".repeat(64),
      reason: " Accept Global source ",
    };
    expect(globalPublicationInputSchema.parse(valid).reason).toBe(
      "Accept Global source",
    );
    for (const invalid of [
      { ...valid, reason: "  " },
      { ...valid, reason: "x".repeat(1001) },
      { ...valid, expectedFingerprint: "invalid" },
      { ...valid, eventId: "other" },
      { ...valid, sourceUrl: "https://evil.example" },
      { ...valid, preview: { ...choices, name: "client source" } },
    ])
      expect(globalPublicationInputSchema.safeParse(invalid).success).toBe(
        false,
      );
  });
});
