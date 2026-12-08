import { describe, expect, it } from "vitest";

import {
  isSummonPickupAvailable,
  relinkPlannedSessions,
  type CampaignPickup,
} from "~/app/timeline/_lib/banner-campaign";
import { createSummonSession } from "~/app/timeline/_lib/summon-session";

const timeZone = "Pacific/Auckland";
const fixedNow = "2026-12-02T00:00:00.000Z";

function makePickup(overrides: Partial<CampaignPickup> = {}): CampaignPickup {
  const id = overrides.id ?? "new-banner-1";
  return {
    id,
    key: `banner:${id}`,
    kind: "BANNER",
    category: "SUMMONING_CAMPAIGN",
    name: "Christmas 2026: Louhi",
    campaignKey: "publisher:JP:campaign:christmas-2026",
    campaignName: "Christmas 2026",
    startsAt: new Date("2026-12-11T04:00:00.000Z"),
    endsAt: new Date("2026-12-24T03:59:00.000Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    sourceUrl: null,
    sourceRegion: "JP_PROJECTED",
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    family: {
      id: "fam-christmas-2026",
      name: "Christmas 2026",
      artworkUrl: null,
      artworkSourceUrl: null,
      artworkAlt: null,
      artworkReviewedAt: null,
    },
    confidence: null,
    featuredServants: [
      {
        id: 428,
        name: "Louhi",
        className: "Berserker",
        rarity: 5,
        thumbnailUrl: null,
      },
    ],
    ...overrides,
  };
}

function makeSession(
  overrides: Partial<Parameters<typeof createSummonSession>[0]> = {},
) {
  return createSummonSession(
    {
      day: "2026-12-12",
      status: "PLANNED",
      banner: {
        id: "old-prod-banner-id",
        name: "Christmas 2026 Banner 1",
        lineupKey: "banner:old-prod-banner-id",
      },
      target: {
        servantId: 428,
        name: "Louhi",
        startingNp: 0,
        rate: 0.008,
        rateKind: "STANDARD_PRESET",
        rateEvidenceUrl: null,
        guaranteedEligible: true,
      },
      startingGuaranteedCount: 0,
      startingBonusCount: 0,
      spending: {
        multis: 10,
        quartzSingles: 0,
        tickets: 0,
        fragmentsConverted: 0,
      },
      result: null,
      ...overrides,
    },
    { id: "plan-1", now: "2026-11-20T00:00:00.000Z" },
  );
}

describe("relinkPlannedSessions", () => {
  it("relinks an orphaned pre-importer plan to a unique same-day pickup", () => {
    const session = makeSession();
    const pickup = makePickup();

    const result = relinkPlannedSessions([session], [pickup], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      now: fixedNow,
    });

    expect(result.relinkedIds).toEqual(["plan-1"]);
    expect(result.sessions[0]?.banner).toEqual({
      id: "new-banner-1",
      name: "Christmas 2026: Louhi",
      lineupKey: "banner:new-banner-1",
      familyId: "fam-christmas-2026",
      campaignKey: "publisher:JP:campaign:christmas-2026",
    });
    expect(
      isSummonPickupAvailable(result.sessions[0]!, [pickup], timeZone),
    ).toBe(true);
  });

  it("uses the legacy family map to disambiguate overlapping same-day pickups", () => {
    const session = makeSession();
    const matching = makePickup({ id: "new-christmas" });
    const competing = makePickup({
      id: "other-overlap",
      name: "Other Pickup: Louhi",
      campaignKey: "publisher:JP:campaign:other",
      family: {
        id: "fam-other",
        name: "Other",
        artworkUrl: null,
        artworkSourceUrl: null,
        artworkAlt: null,
        artworkReviewedAt: null,
      },
    });

    const result = relinkPlannedSessions([session], [matching, competing], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      legacyFamilyByBannerId: { "old-prod-banner-id": "fam-christmas-2026" },
      now: fixedNow,
    });

    expect(result.relinkedIds).toEqual(["plan-1"]);
    expect(result.sessions[0]?.banner.id).toBe("new-christmas");
    expect(result.sessions[0]?.banner.familyId).toBe("fam-christmas-2026");
  });

  it("relinks and clamps day when a pre-importer banner shifted within the same family", () => {
    const session = makeSession({ day: "2026-12-10" });
    const shiftedPickup = makePickup({
      startsAt: new Date("2026-12-13T04:00:00.000Z"),
      endsAt: new Date("2026-12-26T03:59:00.000Z"),
    });

    const result = relinkPlannedSessions([session], [shiftedPickup], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      legacyFamilyByBannerId: { "old-prod-banner-id": "fam-christmas-2026" },
      now: fixedNow,
    });

    expect(result.relinkedIds).toEqual(["plan-1"]);
    expect(result.sessions[0]?.day).toBe("2026-12-13");
    expect(result.sessions[0]?.banner.id).toBe("new-banner-1");
    expect(
      isSummonPickupAvailable(result.sessions[0]!, [shiftedPickup], timeZone),
    ).toBe(true);
  });

  it("relinks lineupKey when Global takeover updates a banner's lineup in place", () => {
    const session = makeSession({
      banner: {
        id: "stable-banner-1",
        name: "Christmas 2026: Louhi",
        lineupKey: "publisher:JP:pickup:xmas-louhi:window:1",
        familyId: "fam-christmas-2026",
      },
    });
    const takenOver = makePickup({
      id: "stable-banner-1",
      status: "OFFICIAL",
      sourceRegion: "NA",
      planLineups: [
        {
          sourceKey: "publisher:NA:pickup:xmas-louhi:window:1",
          startsAt: new Date("2026-12-11T04:00:00.000Z"),
          endsAt: new Date("2026-12-24T03:59:00.000Z"),
          servantIds: [428],
        },
      ],
    });

    const result = relinkPlannedSessions([session], [takenOver], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      now: fixedNow,
    });

    expect(result.relinkedIds).toEqual(["plan-1"]);
    expect(result.sessions[0]?.banner.lineupKey).toBe(
      "publisher:NA:pickup:xmas-louhi:window:1",
    );
    expect(
      isSummonPickupAvailable(result.sessions[0]!, [takenOver], timeZone),
    ).toBe(true);
  });

  it("clamps day when Global takeover shifts an adopted banner's official dates", () => {
    const session = makeSession({
      day: "2026-12-11",
      banner: {
        id: "stable-banner-1",
        name: "Christmas 2026: Louhi",
        lineupKey: "banner:stable-banner-1",
        familyId: "fam-christmas-2026",
      },
    });
    const shiftedOfficial = makePickup({
      id: "stable-banner-1",
      status: "OFFICIAL",
      sourceRegion: "NA",
      startsAt: new Date("2026-12-14T04:00:00.000Z"),
      endsAt: new Date("2026-12-27T03:59:00.000Z"),
    });

    const result = relinkPlannedSessions([session], [shiftedOfficial], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      now: fixedNow,
    });

    expect(result.relinkedIds).toEqual(["plan-1"]);
    expect(result.sessions[0]?.day).toBe("2026-12-14");
    expect(
      isSummonPickupAvailable(result.sessions[0]!, [shiftedOfficial], timeZone),
    ).toBe(true);
  });

  it("leaves SPENT sessions, ambiguous matches, and already-valid sessions untouched", () => {
    const spent = makeSession({ status: "SPENT" });
    const ambiguous = makeSession();
    const first = makePickup({ id: "dup-1", family: null });
    const second = makePickup({ id: "dup-2", family: null });

    const spentResult = relinkPlannedSessions([spent], [first], {
      fromDay: "2026-12-01",
      throughDay: "2026-12-31",
      timeZone,
      now: fixedNow,
    });
    expect(spentResult.relinkedIds).toEqual([]);
    expect(spentResult.sessions).toEqual([spent]);

    const ambiguousResult = relinkPlannedSessions(
      [ambiguous],
      [first, second],
      {
        fromDay: "2026-12-01",
        throughDay: "2026-12-31",
        timeZone,
        now: fixedNow,
      },
    );
    expect(ambiguousResult.relinkedIds).toEqual([]);
    expect(ambiguousResult.sessions).toEqual([ambiguous]);
  });
});
