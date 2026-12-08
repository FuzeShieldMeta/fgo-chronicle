import { describe, expect, it } from "vitest";
import {
  matchAutomaticBannerTarget,
  matchBannerAggregateAliases,
  bannerOverlapsWindow,
  bannerImportFields,
  bannerImportContentHash,
  bannerImportValues,
  planBannerPickupImport,
  planBannerCampaignImport,
  type BannerImportPickup,
  type BannerImportTarget,
  type BannerImportPolicy,
} from "~/server/services/banner-import-engine";

it("treats a date-only end as its whole labelled day when comparing exact pickups", () => {
  const day = new Date("2028-01-23");
  const legacy = {
    ...target(),
    startsAt: day,
    endsAt: day,
    startsAtPrecision: "DATE_ONLY",
    endsAtPrecision: "DATE_ONLY",
  } as const;
  expect(
    bannerOverlapsWindow(
      legacy,
      Date.parse("2028-01-23T04:00Z"),
      Date.parse("2028-01-23T17:59Z"),
    ),
  ).toBe(true);
  expect(
    bannerOverlapsWindow(
      legacy,
      Date.parse("2028-01-24T00:00Z"),
      Date.parse("2028-01-24T17:59Z"),
    ),
  ).toBe(false);
});

it("keeps full-roster and standalone duplicate checks after a verified standalone aggregate match", () => {
  const original = source("JP");
  const s = {
    ...original,
    familyId: null,
    values: { ...original.values!, familyId: null },
  };
  const overlappingEvent = {
    ...target(original),
    sourceKey: "legacy-other-event",
    sourceUrl: null,
    featured: [
      { servantId: 1, soloRateUp: true },
      { servantId: 3, soloRateUp: true },
    ],
  };
  expect(
    planBannerPickupImport(s, [overlappingEvent], all).candidateIds,
  ).toEqual([overlappingEvent.id]);
  expect(planBannerPickupImport(s, [overlappingEvent], all, true).status).toBe(
    "READY_TO_CREATE",
  );
  expect(
    planBannerPickupImport(
      s,
      [{ ...overlappingEvent, familyId: null }],
      all,
      true,
    ).candidateIds,
  ).toEqual([overlappingEvent.id]);
  expect(
    planBannerPickupImport(
      s,
      [{ ...overlappingEvent, featured: [...s.values.featured] }],
      all,
      true,
    ).candidateIds,
  ).toEqual([overlappingEvent.id]);
  expect(
    planBannerPickupImport(
      s,
      [{ ...overlappingEvent, sourceUrl: s.sourceUrl }],
      all,
      true,
    ).candidateIds,
  ).toEqual([overlappingEvent.id]);
});

it("links a standalone date-only aggregate only with a full roster and exact date-label agreement", () => {
  const first = source("JP");
  const second = {
    ...first,
    sourceKey: "publisher:JP:pickup:second",
    periodEvidenceHash: "d".repeat(64),
    roster: [{ servantId: 3, rarity: 5 }],
    values: {
      ...first.values!,
      featured: [{ servantId: 3, soloRateUp: true }],
    },
  };
  const withoutFamily = (pickup: BannerImportPickup) => ({
    ...pickup,
    familyId: null,
    values: { ...pickup.values!, familyId: null },
  });
  const campaign = {
    sourceKey: "publisher:JP:campaign:standalone",
    sourceRegion: "JP" as const,
    name: "Standalone campaign",
    pickups: [withoutFamily(first), withoutFamily(second)],
  };
  const legacy: BannerImportTarget = {
    ...target(),
    familyId: null,
    sourceUrl: null,
    startsAt: new Date("2028-01-23"),
    endsAt: new Date("2028-02-13"),
    startsAtPrecision: "DATE_ONLY",
    endsAtPrecision: "DATE_ONLY",
    featured: [...first.values!.featured, ...second.values.featured],
  };
  const counts = new Map([[first.sourceUrl, 2]]);
  expect(
    matchBannerAggregateAliases(campaign, [legacy], counts).aliases,
  ).toMatchObject([
    { bannerId: legacy.id, addedServantIds: [], removedServantIds: [] },
  ]);
  const extraMember = { servantId: 4, soloRateUp: false };
  expect(
    matchBannerAggregateAliases(
      campaign,
      [{ ...legacy, featured: [...legacy.featured, extraMember] }],
      counts,
    ).aliases,
  ).toEqual([]);
  expect(
    matchBannerAggregateAliases(
      campaign,
      [{ ...legacy, endsAt: new Date("2028-02-14") }],
      counts,
    ).aliases,
  ).toEqual([]);
  expect(
    matchBannerAggregateAliases(
      campaign,
      [legacy],
      new Map([[first.sourceUrl, 3]]),
    ).aliases,
  ).toEqual([]);
  const eventCampaign = { ...campaign, pickups: [first, second] };
  const subset = {
    ...legacy,
    familyId: "family",
    featured: [...first.values!.featured],
  };
  expect(
    matchBannerAggregateAliases(eventCampaign, [subset], counts).aliases,
  ).toMatchObject([
    { bannerId: subset.id, addedServantIds: [3], removedServantIds: [] },
  ]);
  expect(
    matchBannerAggregateAliases(
      eventCampaign,
      [
        {
          ...subset,
          sourceUrl: first.sourceUrl,
          endsAt: new Date("2028-02-14"),
        },
      ],
      counts,
    ).aliases,
  ).toEqual([]);
  expect(
    matchBannerAggregateAliases(
      eventCampaign,
      [{ ...subset, sourceUrl: "https://news.fate-go.jp/2026/other_qa/" }],
      counts,
    ).aliases,
  ).toEqual([]);
  expect(
    matchBannerAggregateAliases(
      campaign,
      [{ ...subset, familyId: null }],
      counts,
    ).aliases,
  ).toEqual([]);
});
const all: BannerImportPolicy = {
  operations: ["CREATE", "ADOPT", "UPDATE"],
  fields: bannerImportFields,
};
function source(region: "JP" | "NA"): BannerImportPickup {
  const sourceUrl =
    region === "JP"
      ? "https://news.fate-go.jp/2026/engine_qa/"
      : "https://webview.fate-go.us/2026/1107_engine_qa/";
  return {
    sourceKey: `publisher:${region}:pickup:engine-qa`,
    sourceUrl,
    articleContentHash: "a".repeat(64),
    periodEvidenceHash: "b".repeat(64),
    fields: bannerImportFields,
    familyId: "family",
    roster: [
      { servantId: 1, rarity: 5 },
      { servantId: 2, rarity: 4 },
    ],
    issues: [],
    values: {
      name: "Campaign: Servant",
      sourceUrl,
      startsAt: "2028-01-23T04:00:00.000Z",
      endsAt: "2028-02-13T03:59:00.000Z",
      startsAtPrecision: "EXACT",
      endsAtPrecision: "EXACT",
      status: region === "NA" ? "OFFICIAL" : "PROJECTED",
      sourceRegion: region === "NA" ? "NA" : "JP_PROJECTED",
      familyId: "family",
      featured: [
        { servantId: 1, soloRateUp: true },
        { servantId: 2, soloRateUp: true },
      ],
    },
  };
}
function target(s = source("JP")): BannerImportTarget {
  const v = s.values!;
  return {
    id: "stable-id",
    sourceKey: s.sourceKey,
    name: v.name,
    sourceUrl: v.sourceUrl,
    sourceRegion: v.sourceRegion,
    familyId: v.familyId,
    startsAt: new Date(v.startsAt),
    endsAt: v.endsAt ? new Date(v.endsAt) : null,
    startsAtPrecision: v.startsAtPrecision,
    endsAtPrecision: v.endsAtPrecision,
    status: v.status,
    updatedAt: new Date("2026-11-12"),
    hidden: false,
    featured: [...v.featured],
    summonLineups: [],
    sourceIdentities: [],
    sourcePublication: null,
  };
}
function published(s: BannerImportPickup): BannerImportTarget {
  return {
    ...target(s),
    sourceIdentities: [
      {
        sourceKey: s.sourceKey,
        sourceUrl: s.sourceUrl,
        articleContentHash: s.articleContentHash,
        periodEvidenceHash: s.periodEvidenceHash,
      },
    ],
    sourcePublication: {
      sourceKey: s.sourceKey,
      ownedFields: [...s.fields],
      articleContentHash: s.articleContentHash,
      periodEvidenceHash: s.periodEvidenceHash,
      publishedContentHash: bannerImportContentHash(s.values),
    },
  };
}

it("holds an unbound legacy subset with the same family dates, even when the old data omits the SSR", () => {
  const s = source("JP");
  const old = {
    ...target(s),
    sourceKey: "legacy-sr-only",
    sourceUrl: null,
    startsAt: new Date("2028-01-23"),
    endsAt: new Date("2028-02-13"),
    startsAtPrecision: "DATE_ONLY" as const,
    endsAtPrecision: "DATE_ONLY" as const,
    featured: [{ servantId: 2, soloRateUp: true }],
  };
  expect(planBannerPickupImport(s, [old], all)).toMatchObject({
    status: "HELD",
    candidateIds: [old.id],
  });
  const distinct = {
    ...old,
    featured: [...old.featured, { servantId: 3, soloRateUp: true }],
  };
  expect(planBannerPickupImport(s, [distinct], all).status).toBe(
    "READY_TO_CREATE",
  );
});

it("adopts an exact-date legacy pickup when the source adds a servant and preserves every old ID", () => {
  const s = source("JP");
  const old = {
    ...target(s),
    sourceKey: "legacy",
    sourceUrl: null,
    startsAt: new Date("2028-01-23"),
    endsAt: new Date("2028-02-13"),
    startsAtPrecision: "DATE_ONLY" as const,
    endsAtPrecision: "DATE_ONLY" as const,
    featured: [s.values!.featured[0]!],
  };
  const selected = matchAutomaticBannerTarget(s, [old]);
  expect(selected?.id).toBe(old.id);
  expect(
    planBannerPickupImport({ ...s, targetId: old.id }, [old], all).status,
  ).toBe("READY_TO_ADOPT");
  expect(
    matchAutomaticBannerTarget(s, [{ ...old, endsAt: new Date("2028-02-14") }]),
  ).toBeNull();
  expect(
    matchAutomaticBannerTarget(s, [
      { ...old, featured: [{ servantId: 2, soloRateUp: true }] },
    ]),
  ).toBeNull();
  expect(
    matchAutomaticBannerTarget(s, [old, { ...old, id: "other" }]),
  ).toBeNull();
});
for (const region of ["JP", "NA"] as const)
  describe(`${region} common engine behaviour`, () => {
    it("assigns a verified family to an explicitly reviewed unlinked target and reports it as a source change", () => {
      const s = source(region),
        t = { ...target(s), sourceKey: "legacy", familyId: null };
      const result = planBannerPickupImport(
        { ...s, targetId: t.id, fields: ["SOURCE"] },
        [t],
        all,
      );
      expect(result).toMatchObject({
        status: "READY_TO_ADOPT",
        values: { familyId: "family" },
        changes: ["SOURCE"],
      });
      expect(t.familyId).toBeNull();
    });
    it("does not move an existing family or acquire family ownership through timing alone", () => {
      const s = source(region),
        t = { ...target(s), familyId: "different-family" };
      const held = planBannerPickupImport({ ...s, targetId: t.id }, [t], all);
      expect(held.status).toBe("HELD");
      expect(held.issues).toContain("TARGET_FAMILY_REQUIRES_REVIEW");
      expect(
        planBannerPickupImport(
          { ...s, targetId: t.id, fields: ["TIMING"] },
          [t],
          all,
        ).values?.familyId,
      ).toBe("different-family");
    });
    it("requires a registered unchanged source before automatic missing-family assignment", () => {
      const s = source(region),
        t = { ...published(s), familyId: null };
      expect(
        planBannerPickupImport(s, [t], { ...all, mode: "AUTOMATIC" }).status,
      ).toBe("READY_TO_UPDATE");
      const unregistered = { ...t, sourceIdentities: [] };
      expect(
        planBannerPickupImport(s, [unregistered], { ...all, mode: "AUTOMATIC" })
          .issues,
      ).toContain("TARGET_FAMILY_REQUIRES_REVIEW");
    });
    it("creates an unmatched, qualified pickup under create permission", () => {
      expect(planBannerPickupImport(source(region), [], all)).toMatchObject({
        status: "READY_TO_CREATE",
        candidateIds: [],
        bannerId: null,
        issues: [],
      });
    });
    it("keeps unchanged imports unchanged even when mutation permissions are absent", () => {
      const s = source(region),
        t = published(s),
        before = JSON.stringify(t);
      expect(
        planBannerPickupImport(s, [t], { operations: [], fields: [] }),
      ).toMatchObject({
        status: "UNCHANGED",
        bannerId: "stable-id",
        issues: [],
      });
      expect(JSON.stringify(t)).toBe(before);
    });
    it("holds creation if the caller has only existing-target permissions", () => {
      expect(
        planBannerPickupImport(source(region), [], {
          ...all,
          operations: ["UPDATE", "ADOPT"],
        }),
      ).toMatchObject({
        status: "HELD",
        issues: ["BANNER_CREATION_NOT_PERMITTED"],
      });
    });
    it("preserves source holds rather than treating permissions as evidence", () => {
      const s = { ...source(region), issues: ["IMAGE_SCHEDULE_UNINTERPRETED"] };
      expect(planBannerPickupImport(s, [], all)).toMatchObject({
        status: "HELD",
        issues: ["IMAGE_SCHEDULE_UNINTERPRETED"],
      });
    });
    it("requires explicit adoption and keeps the legacy ID", () => {
      const s = source(region),
        t = { ...target(s), sourceKey: "opaque-legacy-key" };
      expect(planBannerPickupImport(s, [t], all)).toMatchObject({
        status: "HELD",
        candidateIds: ["stable-id"],
      });
      expect(
        planBannerPickupImport({ ...s, targetId: t.id }, [t], all),
      ).toMatchObject({
        status: "READY_TO_ADOPT",
        bannerId: "stable-id",
        operation: "ADOPT",
      });
      expect(t.sourceKey).toBe("opaque-legacy-key");
    });
    it("holds hidden targets, lineups and overlays rather than rewriting plan references", () => {
      const s = source(region);
      for (const t of [
        { ...target(s), hidden: true },
        { ...target(s), summonLineups: [{ id: "lineup" }] },
      ])
        expect(
          planBannerPickupImport({ ...s, targetId: t.id }, [t], all).issues,
        ).toContain("PROTECTED_OR_LINEUP_TARGET");
    });
    it("does not automatically change an existing source-owned pickup under create-only permission", () => {
      const s = source(region),
        t = published(s);
      const moved = {
        ...s,
        values: { ...s.values!, endsAt: "2028-02-14T03:59:00.000Z" },
      };
      expect(
        planBannerPickupImport(moved, [t], { ...all, operations: ["CREATE"] }),
      ).toMatchObject({
        status: "HELD",
        issues: ["EXISTING_IDENTITY_REQUIRES_REVIEW"],
      });
    });
    it("detects identity collisions even when an explicit target is selected", () => {
      const s = source(region),
        t = published(s),
        other = {
          ...target(s),
          id: "other-id",
          sourceKey: "legacy",
          sourceIdentities: t.sourceIdentities,
        };
      expect(
        planBannerPickupImport({ ...s, targetId: t.id }, [t, other], all)
          .issues,
      ).toContain("EXISTING_IDENTITY_REQUIRES_REVIEW");
    });
    it("holds a missing requested target rather than creating a replacement", () => {
      expect(
        planBannerPickupImport(
          { ...source(region), targetId: "deleted-id" },
          [],
          all,
        ),
      ).toMatchObject({ status: "HELD", issues: ["TARGET_NOT_FOUND"] });
    });
    it("recognises possible duplicates using IDs despite different regional names", () => {
      const s = source(region),
        t = { ...target(s), name: "異なる名前", sourceKey: "legacy" };
      expect(planBannerPickupImport(s, [t], all)).toMatchObject({
        status: "HELD",
        candidateIds: ["stable-id"],
        issues: ["POSSIBLE_EXISTING_BANNER"],
      });
    });
    it("allows a separate same-roster notice only when its exact owned window is disjoint", () => {
      const s = source(region);
      const suffix = region === "JP" ? "other_qa/" : "1109_other_qa/";
      const earlier = {
        ...s,
        sourceKey: `publisher:${region}:pickup:earlier-qa`,
        sourceUrl: new URL(`../${suffix}`, s.sourceUrl).href,
        values: {
          ...s.values!,
          startsAt: "2028-01-01T04:00:00.000Z",
          endsAt: "2028-01-22T03:59:00.000Z",
        },
      };
      const t = published({
        ...earlier,
        values: { ...earlier.values, sourceUrl: earlier.sourceUrl },
      });
      expect(planBannerPickupImport(s, [t], all).status).toBe(
        "READY_TO_CREATE",
      );
      expect(
        planBannerPickupImport(s, [{ ...t, endsAtPrecision: "DATE_ONLY" }], all)
          .issues,
      ).toContain("POSSIBLE_EXISTING_BANNER");
      expect(
        planBannerPickupImport(
          s,
          [{ ...t, endsAt: new Date(s.values!.startsAt) }],
          all,
        ).issues,
      ).toContain("POSSIBLE_EXISTING_BANNER");
      expect(
        planBannerPickupImport(s, [{ ...t, sourcePublication: null }], all)
          .issues,
      ).toContain("POSSIBLE_EXISTING_BANNER");
    });
    it("keeps two separately evidenced overlapping campaigns with distinct rosters and dates", () => {
      const original = source(region);
      const s = {
        ...original,
        familyId: null,
        campaignKey: `publisher:${region}:campaign:weekly`,
        values: { ...original.values!, familyId: null },
      };
      const related = {
        ...original,
        sourceKey: `publisher:${region}:pickup:solo`,
        sourceUrl: new URL(
          region === "JP" ? "../solo_pu/" : "../1109_solo_pu/",
          s.sourceUrl,
        ).href,
      };
      const t = published({
        ...related,
        values: {
          ...related.values!,
          sourceUrl: related.sourceUrl,
          startsAt: "2028-01-27T04:00:00.000Z",
          endsAt: "2028-01-29T03:59:00.000Z",
          featured: [{ servantId: 1, soloRateUp: true }],
        },
      });
      const identity = {
        ...t.sourceIdentities[0]!,
        campaignKey: `publisher:${region}:campaign:other`,
      };
      const target = { ...t, sourceIdentities: [identity] };
      expect(planBannerPickupImport(s, [target], all).status).toBe(
        "READY_TO_CREATE",
      );
      const imported = published(s);
      imported.sourceIdentities[0]!.campaignKey = s.campaignKey;
      expect(
        planBannerPickupImport(
          s,
          [imported, { ...target, id: "other-banner" }],
          all,
        ).status,
      ).toBe("UNCHANGED");
      for (const unsafe of [
        { ...target, featured: [...s.values.featured] },
        { ...target, endsAt: new Date(s.values.endsAt!) },
        { ...target, endsAtPrecision: "DATE_ONLY" as const },
        {
          ...target,
          sourceIdentities: [{ ...identity, campaignKey: s.campaignKey }],
        },
        {
          ...target,
          sourceIdentities: [{ ...identity, periodEvidenceHash: "stale" }],
        },
        { ...target, sourcePublication: null },
      ]) {
        expect(planBannerPickupImport(s, [unsafe], all).issues).toContain(
          "POSSIBLE_EXISTING_BANNER",
        );
      }
    });
    it("preserves independent source and metadata changes as reviewable updates", () => {
      const s = source(region),
        t = published(s);
      expect(
        planBannerPickupImport(
          { ...s, articleContentHash: "c".repeat(64) },
          [t],
          all,
        ),
      ).toMatchObject({ status: "READY_TO_UPDATE", operation: "UPDATE" });
    });
    it("keeps a campaign set independent of pickup names or shared date windows", () => {
      const first = source(region),
        second = {
          ...source(region),
          sourceKey: `publisher:${region}:pickup:second`,
          periodEvidenceHash: "e".repeat(64),
          values: {
            ...source(region).values!,
            name: "Completely different title",
            startsAt: "2028-01-25T04:00:00.000Z",
          },
        };
      const plan = planBannerCampaignImport(
        {
          sourceKey: "campaign-identity",
          sourceRegion: region,
          name: "Parent",
          pickups: [first, second],
        },
        [],
        all,
      );
      expect(plan.campaignKey).toBe("campaign-identity");
      expect(plan.rows.map((row) => row.sourceKey)).toEqual([
        first.sourceKey,
        second.sourceKey,
      ]);
    });
    it("rejects duplicate source identities in the same campaign", () => {
      expect(() =>
        planBannerCampaignImport(
          {
            sourceKey: "campaign",
            sourceRegion: region,
            name: "Parent",
            pickups: [source(region), source(region)],
          },
          [],
          all,
        ),
      ).toThrow("Duplicate pickup source identity");
    });
  });
it("uses field permissions to hold unsupported publication fields", () => {
  expect(
    planBannerPickupImport(source("JP"), [], {
      operations: ["CREATE"],
      fields: ["SOURCE", "TIMING"],
    }).issues,
  ).toContain("BANNER_FIELDS_NOT_PERMITTED");
});
it("protects an official target from a JP projection even with broad reviewed permissions", () => {
  const s = source("JP"),
    t = { ...target(s), status: "OFFICIAL" as const, sourceRegion: "NA" };
  expect(
    planBannerPickupImport({ ...s, targetId: t.id }, [t], all).issues,
  ).toContain("OFFICIAL_TARGET_PROTECTED");
});
it("preserves the legacy NA public-value hash and field ordering", () => {
  const s = source("NA");
  expect(bannerImportValues(target(s))).toEqual(s.values);
  expect(bannerImportContentHash(bannerImportValues(target(s)))).toBe(
    bannerImportContentHash(s.values),
  );
});

for (const region of ["JP", "NA"] as const)
  it(`${region} partial updates do not grant unselected name/roster publication`, () => {
    const s = source(region),
      t = published(s);
    const partial = {
      ...s,
      fields: ["SOURCE", "TIMING"] as const,
      values: {
        ...s.values!,
        name: "Unselected rename",
        featured: [{ servantId: 3, soloRateUp: true }],
        endsAt: "2028-02-14T03:59:00.000Z",
      },
    };
    const plan = planBannerPickupImport(partial, [t], {
      operations: ["UPDATE"],
      fields: ["SOURCE", "TIMING"],
    });
    expect(plan.changes).toEqual(["TIMING"]);
    expect(plan.values?.name).toBe(t.name);
    expect(plan.values?.featured).toEqual(t.featured);
  });
it("a partial field selection cannot create a half-defined new banner", () => {
  const s = { ...source("JP"), fields: ["SOURCE", "TIMING"] as const };
  expect(planBannerPickupImport(s, [], all)).toMatchObject({ status: "HELD" });
});
it("rejects invalid or reversed instants before planning a create", () => {
  for (const values of [
    { ...source("NA").values!, startsAt: "not-a-date" },
    { ...source("NA").values!, endsAt: "2027-01-01T00:00:00.000Z" },
  ])
    expect(
      planBannerPickupImport({ ...source("NA"), values }, [], all),
    ).toMatchObject({ status: "HELD" });
});
it("treats roster order as presentation rather than a different pickup", () => {
  const s = source("NA"),
    t = published(s);
  expect(
    planBannerPickupImport(
      {
        ...s,
        values: { ...s.values!, featured: [...s.values!.featured].reverse() },
      },
      [t],
      all,
    ).status,
  ).toBe("UNCHANGED");
});

it("rejects two review mappings to the same canonical ID", () => {
  const first = source("JP"),
    second = {
      ...first,
      sourceKey: "publisher:JP:pickup:other",
      periodEvidenceHash: "e".repeat(64),
      targetId: "stable-id",
    };
  expect(() =>
    planBannerCampaignImport(
      {
        sourceKey: "campaign",
        sourceRegion: "JP",
        name: "Parent",
        pickups: [first, second],
      },
      [target(first)],
      all,
    ),
  ).toThrow("same canonical banner");
});
it("rejects the same source section under a different key", () => {
  const first = source("NA"),
    second = { ...first, sourceKey: "publisher:NA:pickup:other" };
  expect(() =>
    planBannerCampaignImport(
      {
        sourceKey: "campaign",
        sourceRegion: "NA",
        name: "Parent",
        pickups: [first, second],
      },
      [],
      all,
    ),
  ).toThrow("same source section");
});
it("requires acknowledgement before removing a saved-plan target from a roster", () => {
  const s = source("JP"),
    t = published(s);
  const next = {
    ...s,
    values: { ...s.values!, featured: [s.values!.featured[0]!] },
    roster: [s.roster[0]!],
  };
  expect(planBannerPickupImport(next, [t], all).issues).toContain(
    "REMOVED_PLAN_TARGETS_REQUIRE_ACKNOWLEDGEMENT",
  );
  expect(
    planBannerPickupImport(
      { ...next, acknowledgeRemovedTargets: true },
      [t],
      all,
    ).status,
  ).toBe("READY_TO_UPDATE");
});
it("holds explicit adoption of an unrelated servant rather than trusting the selected ID", () => {
  const s = source("NA"),
    t = {
      ...target(s),
      sourceKey: "legacy",
      featured: [{ servantId: 987, soloRateUp: true }],
    };
  expect(
    planBannerPickupImport({ ...s, targetId: t.id }, [t], all).issues,
  ).toContain("TARGET_IDENTITY_REQUIRES_REVIEW");
});

it("uses the latest reviewed publication evidence for later automatic timing changes while leaving identity evidence immutable", () => {
  const s = {
      ...source("JP"),
      fields: ["SOURCE", "TIMING"] as const,
      articleContentHash: "c".repeat(64),
    },
    t = published(s);
  t.sourceIdentities[0]!.articleContentHash = "a".repeat(64);
  const moved = {
    ...s,
    values: { ...s.values!, endsAt: "2028-02-14T03:59:00.000Z" },
  };
  expect(
    planBannerPickupImport(moved, [t], {
      mode: "AUTOMATIC",
      operations: ["UPDATE"],
      fields: ["SOURCE", "TIMING"],
    }).status,
  ).toBe("READY_TO_UPDATE");
  expect(
    planBannerPickupImport(
      { ...moved, articleContentHash: "f".repeat(64) },
      [t],
      {
        mode: "AUTOMATIC",
        operations: ["UPDATE"],
        fields: ["SOURCE", "TIMING"],
      },
    ).issues,
  ).toContain("SOURCE_EVIDENCE_REQUIRES_REVIEW");
});

it("requires source provenance when publishing timing or rosters", () => {
  for (const fields of [["TIMING"], ["ROSTER"]] as const) {
    const s = { ...source("JP"), fields };
    expect(planBannerPickupImport(s, [target(s)], all).issues).toContain(
      "SOURCE_PROVENANCE_REQUIRED",
    );
  }
});

it("shares exact target matching while rejecting ambiguous, unrelated and protected targets", () => {
  const s = source("NA"),
    t = { ...target(s), sourceKey: "legacy", status: "PROJECTED" as const };
  expect(matchAutomaticBannerTarget(s, [t])?.id).toBe(t.id);
  expect(matchAutomaticBannerTarget(s, [t, { ...t, id: "other" }])).toBeNull();
  for (const row of [
    { ...t, familyId: "other" },
    { ...t, startsAt: new Date("2030-01-01") },
    { ...t, hidden: true },
    { ...t, featured: [{ servantId: 3, soloRateUp: true }] },
  ])
    expect(matchAutomaticBannerTarget(s, [row])).toBeNull();
});

it("corrects an unowned lower-rarity variant only with the same named roster, exact SSR identity and a unique family window", () => {
  const s = source("JP"),
    t = {
      ...target(s),
      sourceKey: "legacy-sheet",
      featured: [
        { servantId: 1, soloRateUp: true },
        { servantId: 3, soloRateUp: true },
      ],
    };
  const names = new Map([
    [1, "Main target"],
    [2, "Cú Chulainn"],
    [3, "Cú Chulainn"],
    [4, "Other"],
  ]);
  expect(matchAutomaticBannerTarget(s, [t], names)?.id).toBe(t.id);
  expect(
    matchAutomaticBannerTarget(s, [t, { ...t, id: "another" }], names),
  ).toBeNull();
  expect(
    matchAutomaticBannerTarget(
      s,
      [
        {
          ...t,
          featured: [
            { servantId: 4, soloRateUp: true },
            { servantId: 3, soloRateUp: true },
          ],
        },
      ],
      names,
    ),
  ).toBeNull();
  expect(
    matchAutomaticBannerTarget(
      s,
      [
        {
          ...t,
          sourceIdentities: [
            {
              sourceKey: "accepted",
              sourceUrl: "https://news.fate-go.jp/2026/accepted/",
              articleContentHash: "a".repeat(64),
              periodEvidenceHash: "b".repeat(64),
            },
          ],
        },
      ],
      names,
    ),
  ).toBeNull();
  expect(
    matchAutomaticBannerTarget(
      s,
      [t],
      new Map([
        [1, "Main target"],
        [2, "Cú Chulainn"],
        [3, "Other"],
      ]),
    ),
  ).toBeNull();
});

it("creates disjoint pickup lineups, preserves their identity on repeats, and holds drift", () => {
  const base = source("JP");
  const first = {
    sourceStartsAt: "2026-01-23T09:00:00.000Z",
    sourceEndsAt: "2026-01-28T03:59:00.000Z",
    startsAt: base.values!.startsAt,
    endsAt: "2028-01-28T03:59:00.000Z",
  };
  const last = {
    sourceStartsAt: "2026-02-08T09:00:00.000Z",
    sourceEndsAt: "2026-02-13T03:59:00.000Z",
    startsAt: "2028-02-08T04:00:00.000Z",
    endsAt: base.values!.endsAt!,
  };
  const s = { ...base, lineupWindows: [first, last] };
  const create = planBannerPickupImport(s, [], all);
  expect(create.status).toBe("READY_TO_CREATE");
  const existing = published(s);
  existing.sourcePublication!.publishedContentHash =
    create.publishedContentHash;
  existing.summonLineups = s.lineupWindows.map((window, index) => ({
    id: `persistent-${index}`,
    sourceKey: `${s.sourceKey}:window:${index + 1}`,
    startsAt: new Date(window.startsAt),
    endsAt: new Date(window.endsAt),
    evidenceUrl: s.sourceUrl,
    sourceRegion: s.values!.sourceRegion,
    featured: s.values!.featured,
  }));
  expect(planBannerPickupImport(s, [existing], all)).toMatchObject({
    status: "UNCHANGED",
    bannerId: "stable-id",
  });
  const drift = planBannerPickupImport(
    s,
    [{ ...existing, summonLineups: [existing.summonLineups[0]!] }],
    all,
  );
  expect(drift.status).toBe("HELD");
  expect(drift.issues).toContain("RECURRING_TARGET_REQUIRES_REVIEW");
  expect(
    planBannerPickupImport(
      {
        ...s,
        lineupWindows: [first, { ...last, startsAt: first.startsAt }],
      },
      [],
      all,
    ).issues,
  ).toContain("INVALID_PICKUP_LINEUP_WINDOWS");
});
