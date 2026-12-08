import { describe, expect, it } from "vitest";
import {
  eventCurationFields,
  rewardCurationFields,
} from "~/server/services/curation-ownership";
import {
  effectiveEvent,
  effectiveReward,
  eventIsHidden,
  rewardDateShift,
} from "~/server/services/effective-schedule";
import {
  eventCurationSchema,
  rewardCurationSchema,
} from "~/server/services/curation";

const event = {
  name: "Imported",
  startsAt: new Date("2027-01-01"),
  endsAt: new Date("2027-01-10"),
  startsAtPrecision: "EXACT" as const,
  endsAtPrecision: "EXACT" as const,
  status: "OFFICIAL" as const,
  updatedAt: new Date("2026-01-01"),
};
const correction = {
  eventId: "event",
  revision: 1,
  active: true,
  name: "Curator name",
  startsAt: new Date("2027-02-01"),
  endsAt: null,
  startsAtPrecision: "DATE_ONLY" as const,
  endsAtPrecision: null,
  hidden: true,
  shiftRewardDates: true,
  updatedAt: new Date("2026-10-04"),
};
const reward = {
  itemType: "SAINT_QUARTZ",
  amount: 10,
  expectedAt: new Date("2027-01-02"),
  nature: "DETERMINISTIC",
  eligibility: null,
  defaultIncluded: true,
  reviewedAt: null,
};
const rewardCorrection = {
  rewardId: "reward",
  revision: 1,
  active: true,
  itemType: "SUMMON_TICKET" as const,
  amount: 7,
  expectedAt: new Date("2027-02-03"),
  nature: "CONDITIONAL" as const,
  eligibility: "Curator eligibility",
  defaultIncluded: false,
  updatedAt: new Date("2026-10-04"),
};

describe("curator field ownership", () => {
  it("preserves full ownership of legacy snapshots", () => {
    expect(effectiveEvent({ ...event, curation: correction })).toMatchObject({
      name: correction.name,
      startsAt: correction.startsAt,
      endsAt: null,
      status: "CURATED",
    });
    expect(
      effectiveReward({ ...reward, curation: rewardCorrection }),
    ).toMatchObject({ amount: 7, expectedAt: rewardCorrection.expectedAt });
  });
  it("does not turn official dates into estimates for a name-only correction", () => {
    const current = {
      ...event,
      curation: { ...correction, ownedFields: ["name"] },
    };
    expect(effectiveEvent(current)).toMatchObject({
      name: correction.name,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      status: "OFFICIAL",
      startsAtPrecision: "EXACT",
    });
    expect(eventIsHidden(current)).toBe(false);
    expect(rewardDateShift(current)).toBe(0);
  });
  it("uses source fields after release and keeps the remaining correction", () => {
    const current = {
      ...event,
      name: "New imported name",
      curation: {
        ...correction,
        ownedFields: ["startsAt", "endsAt", "shiftRewardDates"],
      },
    };
    expect(effectiveEvent(current)).toMatchObject({
      name: "New imported name",
      startsAt: correction.startsAt,
      status: "CURATED",
    });
    expect(rewardDateShift(current)).toBe(
      correction.startsAt.getTime() - event.startsAt.getTime(),
    );
  });
  it("moves a source reward date once when only the amount is owned", () => {
    expect(
      effectiveReward(
        {
          ...reward,
          curation: { ...rewardCorrection, ownedFields: ["amount"] },
        },
        86400000,
      ),
    ).toMatchObject({
      itemType: "SAINT_QUARTZ",
      amount: 7,
      expectedAt: new Date("2027-01-03"),
      nature: "DETERMINISTIC",
      eligibility: null,
      defaultIncluded: true,
    });
  });
  it("does not shift individually owned reward dates again", () => {
    expect(
      effectiveReward(
        {
          ...reward,
          curation: { ...rewardCorrection, ownedFields: ["expectedAt"] },
        },
        86400000,
      ).expectedAt,
    ).toEqual(rewardCorrection.expectedAt);
    expect(
      effectiveReward(
        {
          ...reward,
          expectedAt: null,
          curation: { ...rewardCorrection, ownedFields: ["amount"] },
        },
        86400000,
      ).expectedAt,
    ).toBeNull();
  });
  it("validates allowed fields, duplicates and cross-record ownership", () => {
    const {
      eventId: _eventId,
      active: _active,
      revision: _revision,
      updatedAt: _updatedAt,
      ...values
    } = correction;
    void [_eventId, _active, _revision, _updatedAt];
    expect(
      eventCurationSchema.safeParse({
        ...values,
        ownedFields: [...eventCurationFields],
      }).success,
    ).toBe(true);
    expect(
      eventCurationSchema.safeParse({ ...values, ownedFields: [] }).success,
    ).toBe(true);
    expect(
      eventCurationSchema.safeParse({
        ...values,
        ownedFields: ["name", "name"],
      }).success,
    ).toBe(false);
    expect(
      eventCurationSchema.safeParse({
        ...values,
        ownedFields: [...rewardCurationFields],
      }).success,
    ).toBe(false);
    expect(
      rewardCurationSchema.safeParse({ ...reward, ownedFields: ["name"] })
        .success,
    ).toBe(false);
  });
});
