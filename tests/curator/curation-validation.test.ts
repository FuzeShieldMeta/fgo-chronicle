import { describe, expect, it } from "vitest";
import {
  curationChangeSchema,
  eventCurationSchema,
  rewardCurationSchema,
} from "~/server/services/curation";
const event = {
  name: "Event",
  startsAt: new Date("2027-01-01"),
  endsAt: null,
  startsAtPrecision: "EXACT",
  endsAtPrecision: null,
  hidden: false,
  shiftRewardDates: true,
};
const reward = {
  itemType: "SAINT_QUARTZ",
  amount: 5,
  expectedAt: new Date("2027-01-01"),
  nature: "DETERMINISTIC",
  eligibility: null,
  defaultIncluded: true,
};
describe("curation validation", () => {
  it("rejects reversed dates and mismatched precision", () => {
    expect(
      eventCurationSchema.safeParse({
        ...event,
        endsAt: new Date("2026-01-01"),
        endsAtPrecision: "EXACT",
      }).success,
    ).toBe(false);
    expect(
      eventCurationSchema.safeParse({ ...event, endsAtPrecision: "EXACT" })
        .success,
    ).toBe(false);
  });
  it.each([-1, NaN, Infinity, 1.5, 2147483648])(
    "rejects invalid amounts %s",
    (amount) =>
      expect(
        rewardCurationSchema.safeParse({ ...reward, amount }).success,
      ).toBe(false),
  );
  it("requires reasons and prevents mismatched target payloads", () => {
    const input = {
      targetKind: "EVENT",
      targetId: "e",
      expectedRevision: 0,
      reason: "Reviewed source",
      values: event,
    };
    expect(curationChangeSchema.safeParse(input).success).toBe(true);
    expect(
      curationChangeSchema.safeParse({ ...input, reason: " " }).success,
    ).toBe(false);
    expect(
      curationChangeSchema.safeParse({ ...input, values: reward }).success,
    ).toBe(false);
    expect(
      curationChangeSchema.safeParse({
        ...input,
        values: { ...event, sourceKey: "override-source" },
      }).success,
    ).toBe(false);
  });
});
