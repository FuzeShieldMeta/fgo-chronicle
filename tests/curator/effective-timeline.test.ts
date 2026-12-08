import { describe, expect, it, vi } from "vitest";
import { timelineRouter } from "~/server/api/routers/timeline";

const source = {
  id: "event",
  name: "Imported",
  type: "MAIN_EVENT",
  startsAt: new Date("2027-01-01"),
  endsAt: new Date("2027-01-10"),
  startsAtPrecision: "EXACT",
  endsAtPrecision: "EXACT",
  status: "PROJECTED",
  updatedAt: new Date("2026-01-01"),
  lastSyncedAt: null,
  family: null,
};
const override = {
  eventId: "event",
  active: true,
  revision: 1,
  name: "Corrected",
  startsAt: new Date("2027-03-01"),
  endsAt: new Date("2027-03-10"),
  startsAtPrecision: "DATE_ONLY",
  endsAtPrecision: "DATE_ONLY",
  hidden: false,
  shiftRewardDates: true,
  updatedAt: new Date("2026-02-01"),
};
const reward = {
  id: "reward",
  itemType: "SAINT_QUARTZ",
  amount: 10,
  expectedAt: new Date("2027-01-02"),
  nature: "DETERMINISTIC",
  eligibility: null,
  defaultIncluded: true,
  reviewedAt: null,
  rewardSource: {
    id: "source",
    name: "Rewards",
    status: "PROJECTED",
    evidenceUrl: "https://example.test",
    event: { ...source, curation: override },
  },
};
function database() {
  return {
    event: {
      findMany: vi.fn().mockResolvedValue([{ ...source, curation: override }]),
      findUnique: vi.fn().mockResolvedValue({
        ...source,
        curation: override,
        rewardSources: [],
      }),
    },
    banner: { findMany: vi.fn().mockResolvedValue([]) },
    rewardDefinition: { findMany: vi.fn().mockResolvedValue([reward]) },
  };
}
function caller(db: ReturnType<typeof database>) {
  return timelineRouter.createCaller({
    db: db as never,
    session: null,
    headers: new Headers(),
  });
}
const march = { from: new Date("2027-03-01"), to: new Date("2027-03-31") };
describe("effective public schedule", () => {
  it("finds moved events and shifted income in their new window without leaking overrides", async () => {
    const db = database();
    const api = caller(db);
    const events = await api.list({ ...march, statuses: ["CURATED"] });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      name: "Corrected",
      status: "CURATED",
      startsAt: override.startsAt,
    });
    expect(events[0]).not.toHaveProperty("curation");
    const income = await api.income(march);
    expect(income[0]).toMatchObject({
      expectedAt: new Date("2027-03-02"),
      rewardSource: { event: { name: "Corrected" } },
    });
    expect(income[0]).not.toHaveProperty("curation");
    expect(income[0]?.rewardSource.event).not.toHaveProperty("curation");
    expect(await api.list({ ...march, statuses: ["PROJECTED"] })).toEqual([]);
    expect(
      await api.list({
        from: new Date("2027-01-01"),
        to: new Date("2027-01-31"),
      }),
    ).toEqual([]);
  });
  it("hides events and their income and denies direct public detail access", async () => {
    const db = database();
    const hidden = { ...override, hidden: true };
    db.event.findMany.mockResolvedValue([{ ...source, curation: hidden }]);
    db.event.findUnique.mockResolvedValue({
      ...source,
      curation: hidden,
      rewardSources: [],
    });
    db.rewardDefinition.findMany.mockResolvedValue([
      {
        ...reward,
        rewardSource: {
          ...reward.rewardSource,
          event: { ...source, curation: hidden },
        },
      },
    ]);
    const api = caller(db);
    expect(await api.list(march)).toEqual([]);
    expect(await api.income(march)).toEqual([]);
    await expect(
      api.details({ kind: "EVENT", id: "event" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("uses a reward's explicit correction before event-date shifting", async () => {
    const db = database();
    db.rewardDefinition.findMany.mockResolvedValue([
      {
        ...reward,
        curation: {
          active: true,
          amount: 30,
          itemType: "SUMMON_TICKET",
          expectedAt: new Date("2027-03-15"),
          nature: "CURATED_ESTIMATE",
          eligibility: "Reviewed",
          defaultIncluded: false,
          updatedAt: new Date("2026-02-01"),
        },
      },
    ]);
    const result = await caller(db).income(march);
    expect(result[0]).toMatchObject({
      amount: 30,
      itemType: "SUMMON_TICKET",
      expectedAt: new Date("2027-03-15"),
      defaultIncluded: false,
    });
  });
});

describe("displayed server region", () => {
  it("keeps Japan without accepted Global evidence and displays Global after an official overlay, including region filters", async () => {
    const db = database();
    const jp = { ...source, sourceRegion: "JP", curation: null };
    db.event.findMany.mockResolvedValue([jp] as never);
    db.rewardDefinition.findMany.mockResolvedValue([]);
    const api = caller(db),
      range = { from: new Date("2027-01-01"), to: new Date("2027-01-31") };
    expect(await api.list({ ...range, sourceRegions: ["JP"] })).toMatchObject([
      { sourceRegion: "JP" },
    ]);
    const overlay = {
      startsAt: jp.startsAt,
      endsAt: jp.endsAt,
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      startStatus: "OFFICIAL",
      endStatus: "OFFICIAL",
      sourceUrl: "https://webview.fate-go.us/2026/official/",
      retrievedAt: new Date("2027-01-01T00:00:00Z"),
      updatedAt: new Date("2027-01-01T00:00:00Z"),
    };
    db.event.findMany.mockResolvedValue([
      { ...jp, dateOverlay: overlay },
    ] as never);
    expect(await api.list({ ...range, sourceRegions: ["NA"] })).toMatchObject([
      { sourceRegion: "NA", status: "OFFICIAL" },
    ]);
    expect(await api.list({ ...range, sourceRegions: ["JP"] })).toEqual([]);
    expect(jp.sourceRegion).toBe("JP");
  });
});
