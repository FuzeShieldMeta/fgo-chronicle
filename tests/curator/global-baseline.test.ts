import { describe, expect, it } from "vitest";
import {
  effectiveEvent,
  effectiveReward,
  rewardDateShift,
} from "~/server/services/effective-schedule";
import { MILLISECONDS_PER_DAY } from "~/shared/global-reconciliation-config";

const importedStart = new Date("2027-01-01");
const globalStart = new Date("2027-01-04");
const globalEnd = new Date("2027-01-15");
const stamp = new Date("2026-10-04");
const event = {
  name: "JP forecast",
  startsAt: importedStart,
  endsAt: new Date("2027-01-12"),
  startsAtPrecision: "DATE_ONLY" as const,
  endsAtPrecision: "DATE_ONLY" as const,
  status: "PROJECTED" as const,
  updatedAt: stamp,
  globalBaseline: {
    name: "Global source",
    startsAt: globalStart,
    endsAt: globalEnd,
    startsAtPrecision: "EXACT" as const,
    endsAtPrecision: "EXACT" as const,
    sourceUrl: "https://api.atlasacademy.io/nice/NA/event/80002",
    retrievedAt: stamp,
    updatedAt: stamp,
    candidateId: "private-candidate",
    baselineHash: "private-hash",
  },
  dateEvidence: [
    {
      id: "private-evidence",
      sourceKind: "GLOBAL_GAME_DATA",
      sourceRegion: "NA",
      confirmedStartsAt: globalStart,
      confirmedStartPrecision: "EXACT" as const,
      confirmedEndsAt: globalEnd,
      confirmedEndPrecision: "EXACT" as const,
      createdAt: stamp,
    },
  ],
};
const curation = {
  eventId: "event",
  active: true,
  revision: 1,
  ownedFields: ["name", "startsAt", "shiftRewardDates"],
  name: "Curator label",
  startsAt: new Date("2027-01-06"),
  endsAt: globalEnd,
  startsAtPrecision: "EXACT" as const,
  endsAtPrecision: "EXACT" as const,
  hidden: false,
  shiftRewardDates: true,
  updatedAt: stamp,
};
const reward = {
  itemType: "SAINT_QUARTZ",
  amount: 1,
  expectedAt: new Date("2027-01-12"),
  nature: "CONDITIONAL",
  eligibility: "JP requirement",
  defaultIncluded: true,
  reviewedAt: null,
};
const globalReward = {
  ...reward,
  globalBaseline: {
    itemType: "SAINT_QUARTZ",
    amount: 3,
    expectedAt: globalEnd,
    eventStartsAt: globalStart,
    nature: "CONDITIONAL",
    eligibility: "Global requirement",
    defaultIncluded: false,
    candidateId: "private-candidate",
  },
};

describe("accepted Global baselines", () => {
  it("uses accepted fields without changing JP data or exposing private relations", () => {
    const before = JSON.stringify(event);
    const result = effectiveEvent(event);
    expect(result).toMatchObject({
      name: "Global source",
      startsAt: globalStart,
      endsAt: globalEnd,
      status: "OFFICIAL",
      dateConfirmation: { startsAt: "OFFICIAL", endsAt: "OFFICIAL" },
    });
    expect(result).not.toHaveProperty("globalBaseline");
    expect(result).not.toHaveProperty("dateEvidence");
    expect(JSON.stringify(result)).not.toContain("private-");
    expect(JSON.stringify(event)).toBe(before);
  });
  it("preserves owned fields and labels each boundary separately", () => {
    expect(effectiveEvent({ ...event, curation })).toMatchObject({
      name: "Curator label",
      startsAt: curation.startsAt,
      endsAt: globalEnd,
      status: "CURATED",
      dateConfirmation: { startsAt: "CURATED", endsAt: "OFFICIAL" },
    });
    expect(
      effectiveEvent({
        ...event,
        curation: { ...curation, ownedFields: ["name"] },
      }).status,
    ).toBe("OFFICIAL");
    expect(
      effectiveEvent({
        ...event,
        dateEvidence: [
          {
            ...event.dateEvidence[0]!,
            confirmedEndsAt: null,
            confirmedEndPrecision: null,
          },
        ],
      }).dateConfirmation,
    ).toEqual({
      status: "PROJECTED",
      startsAt: "OFFICIAL",
      endsAt: "PROJECTED",
    });
  });
  it("requires accepted evidence rather than inferring official status from an overlay", () => {
    expect(effectiveEvent({ ...event, dateEvidence: [] }).status).toBe(
      "PROJECTED",
    );
    expect(
      effectiveEvent({
        ...event,
        dateEvidence: [
          { ...event.dateEvidence[0]!, confirmedStartsAt: importedStart },
        ],
      }).dateConfirmation,
    ).toMatchObject({
      startsAt: "PROJECTED",
      endsAt: "OFFICIAL",
      status: "PROJECTED",
    });
  });
  it("shifts verified Global rewards once using their source anchor and keeps unmatched JP dates", () => {
    const current = { ...event, curation };
    const globalShift = rewardDateShift(current, globalReward);
    expect(globalShift).toBe(2 * MILLISECONDS_PER_DAY);
    expect(effectiveReward(globalReward, globalShift)).toMatchObject({
      amount: 3,
      expectedAt: new Date("2027-01-17"),
      eligibility: "Global requirement",
      defaultIncluded: false,
    });
    expect(
      effectiveReward(reward, rewardDateShift(current, reward)).expectedAt,
    ).toEqual(new Date("2027-01-17"));
    expect(
      effectiveReward({ ...reward, expectedAt: null }, rewardDateShift(current))
        .expectedAt,
    ).toBeNull();
    expect(effectiveReward(globalReward, globalShift)).not.toHaveProperty(
      "globalBaseline",
    );
  });
  it("keeps earlier accepted reward anchors after an event source revision", () => {
    const revised = {
      ...event,
      globalBaseline: {
        ...event.globalBaseline,
        startsAt: new Date("2027-01-05"),
      },
      curation,
    };
    expect(
      effectiveReward(globalReward, rewardDateShift(revised, globalReward))
        .expectedAt,
    ).toEqual(new Date("2027-01-17"));
  });
  it("does not shift curator-owned reward dates or revive suppressed rewards", () => {
    const fixed = new Date("2027-01-20");
    const curationReward = {
      rewardId: "reward",
      active: true,
      revision: 1,
      ownedFields: ["expectedAt", "amount", "defaultIncluded"],
      itemType: "SAINT_QUARTZ" as const,
      amount: 0,
      expectedAt: fixed,
      nature: "CONDITIONAL" as const,
      eligibility: null,
      defaultIncluded: false,
      updatedAt: stamp,
    };
    expect(
      effectiveReward(
        { ...globalReward, curation: curationReward },
        2 * MILLISECONDS_PER_DAY,
      ),
    ).toMatchObject({ amount: 0, expectedAt: fixed, defaultIncluded: false });
  });
});
