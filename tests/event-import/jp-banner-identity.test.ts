import { describe, expect, it } from "vitest";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import {
  JP_BANNER_IDENTITY_LIMITS,
  jpBannerIdentityMapSchema,
  jpBannerIdentityTargetHash,
  previewJpBannerIdentityMap,
} from "~/server/services/jp-banner-identity";

const url = "https://news.fate-go.jp/2025/example_pu/";
async function setup() {
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const source = input instanceof Request ? input.url : input.toString();
        if (source.includes("api.atlasacademy.io"))
          return Response.json([
            {
              collectionNo: 1,
              name: "架空",
              originalName: "架空",
              rarity: 5,
              className: "rider",
            },
          ]);
        return new Response(
          '<div class="article"><h2 class="title">キャンペーンピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2025年1月1日 18:00～1月15日 12:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>',
          { headers: { "content-type": "text/html" } },
        );
      },
    },
  );
  const baseline = bannerDatasetSchema.parse({
    banners: [
      {
        name: "Legacy",
        startDate: "2027-01-01",
        endDate: "2027-01-15",
        status: "PROJECTED",
        sourceSchedule: "JP",
        servants: [{ id: 1, name: "架空", class: "Rider", soloRateUp: false }],
      },
    ],
  });
  const inspection = report.articles[0]!.inspection!;
  const proposal = {
    version: 1,
    mappings: [
      {
        sourceKey: "publisher:JP:pickup:qa-a",
        sourceUrl: url,
        articleContentHash: inspection.contentHash,
        periodEvidenceHash:
          inspection.pickupEvidence!.windows[0]!.periodEvidenceHash,
        targetSourceKey: bannerSourceKey(baseline.banners[0]!),
        targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
      },
    ],
  };
  return { report, baseline, inspection, proposal };
}

describe("read-only explicit JP pickup identity mapping", () => {
  it("checks an explicit mapping without claiming confirmed identity, database preservation or publication", async () => {
    const { report, baseline, proposal } = await setup();
    const preview = previewJpBannerIdentityMap(report, baseline, proposal);
    expect(preview).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      consistentMappings: 1,
      heldMappings: 0,
      identityConfirmed: false,
      publicationAllowed: false,
      databaseWrites: 0,
    });
    expect(preview.mappings[0]).toMatchObject({
      sourceKey: proposal.mappings[0]!.sourceKey,
      knownServantIds: [1],
      identityConfirmed: false,
      publicationAllowed: false,
    });
    expect(preview.mappings[0]!.unresolvedEvidence).toContain(
      "DATABASE_TARGET_ID_AND_OWNERSHIP_UNVERIFIED",
    );
    expect(preview.mappings[0]!.unresolvedEvidence).toContain(
      "FAMILY_IDENTITY_UNVERIFIED",
    );
    expect(preview.mappings[0]!.unresolvedEvidence).toContain(
      "ROSTER_COMPLETENESS_UNVERIFIED",
    );
  });
  it("holds stale article and target snapshots without assigning another permanent identity", async () => {
    const { report, baseline, inspection, proposal } = await setup();
    inspection.contentHash = "b".repeat(64);
    baseline.banners[0]!.servants[0]!.soloRateUp = true;
    const entry = previewJpBannerIdentityMap(report, baseline, proposal)
      .mappings[0]!;
    expect(entry.status).toBe("HELD");
    expect(entry.issues).toEqual(
      expect.arrayContaining([
        "ARTICLE_CONTENT_CHANGED",
        "TARGET_CONTENT_CHANGED",
      ]),
    );
    expect(entry.sourceKey).toBe(proposal.mappings[0]!.sourceKey);
  });
  it("holds a corrected legacy name instead of guessing which renamed target to use", async () => {
    const { report, baseline, proposal } = await setup();
    baseline.banners[0]!.name = "Corrected name";
    const entry = previewJpBannerIdentityMap(report, baseline, proposal)
      .mappings[0]!;
    expect(entry.issues).toContain("TARGET_NOT_IN_BASELINE");
    expect(entry.sourceKey).toBe(proposal.mappings[0]!.sourceKey);
  });
  it("fingerprints parsed membership order canonically and detects actual rate changes", async () => {
    const { baseline } = await setup();
    baseline.banners[0]!.servants.push({
      ...baseline.banners[0]!.servants[0]!,
      id: 2,
    });
    const before = jpBannerIdentityTargetHash(baseline.banners[0]!);
    baseline.banners[0]!.servants.reverse();
    expect(jpBannerIdentityTargetHash(baseline.banners[0]!)).toBe(before);
    baseline.banners[0]!.servants[0]!.soloRateUp = true;
    expect(jpBannerIdentityTargetHash(baseline.banners[0]!)).not.toBe(before);
  });
  it("fingerprints lineup and member ordering canonically while detecting changed lineup periods", async () => {
    const { baseline } = await setup();
    const banner = baseline.banners[0]!;
    banner.servants.push({ ...banner.servants[0]!, id: 2 });
    const lineup = {
      sourceKey: "z",
      name: "Lineup",
      startsAt: "2027-01-01T00:00:00Z",
      endsAt: "2027-01-02T00:00:00Z",
      evidenceUrl: url,
      sourceRegion: "JP",
      servants: [
        { servantId: 1, soloRateUp: false },
        { servantId: 2, soloRateUp: false },
      ],
    };
    banner.summonLineups = [
      lineup,
      { ...lineup, sourceKey: "ä", servants: [...lineup.servants] },
    ];
    const before = jpBannerIdentityTargetHash(banner);
    banner.summonLineups.reverse();
    for (const item of banner.summonLineups) item.servants.reverse();
    expect(jpBannerIdentityTargetHash(banner)).toBe(before);
    banner.summonLineups[0]!.endsAt = "2027-01-03T00:00:00Z";
    expect(jpBannerIdentityTargetHash(banner)).not.toBe(before);
  });
  it("allows the full legacy source-key length, including its date suffix", async () => {
    const { report, baseline, proposal } = await setup();
    baseline.banners[0]!.name = "a".repeat(500);
    proposal.mappings[0]!.targetSourceKey = bannerSourceKey(
      baseline.banners[0]!,
    );
    proposal.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      baseline.banners[0]!,
    );
    expect(proposal.mappings[0]!.targetSourceKey).toHaveLength(522);
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .status,
    ).toBe("CONSISTENT_REVIEW_REQUIRED");
  });
  it("holds missing targets and does not select another overlapping baseline", async () => {
    const { report, baseline, proposal } = await setup();
    proposal.mappings[0]!.targetSourceKey = "missing";
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("TARGET_NOT_IN_BASELINE");
  });
  it("holds a pickup identity already attached to a different baseline target", async () => {
    const { report, baseline, proposal } = await setup();
    const existing = bannerDatasetSchema.parse({
      banners: [
        {
          name: "Existing source",
          startsAt: "2027-02-01T00:00:00Z",
          endsAt: null,
          timePrecision: "EXACT",
          status: "PROJECTED",
          sourceSchedule: "JP",
          sourceUrl: url,
          sourceKey: proposal.mappings[0]!.sourceKey,
          servants: baseline.banners[0]!.servants,
        },
      ],
    }).banners[0]!;
    baseline.banners.push(existing);
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("PICKUP_IDENTITY_ALREADY_USED_BY_OTHER_TARGET");
  });
  it("allows rechecking an existing publisher target without pretending to verify its database ID", async () => {
    const { report, baseline, proposal } = await setup();
    const exact = bannerDatasetSchema.parse({
      banners: [
        {
          name: "Existing source",
          startsAt: "2027-02-01T00:00:00Z",
          endsAt: null,
          timePrecision: "EXACT",
          status: "PROJECTED",
          sourceSchedule: "JP",
          sourceUrl: url,
          sourceKey: proposal.mappings[0]!.sourceKey,
          servants: baseline.banners[0]!.servants,
        },
      ],
    });
    proposal.mappings[0]!.targetSourceKey = proposal.mappings[0]!.sourceKey;
    proposal.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      exact.banners[0]!,
    );
    const entry = previewJpBannerIdentityMap(report, exact, proposal)
      .mappings[0]!;
    expect(entry.status).toBe("CONSISTENT_REVIEW_REQUIRED");
    expect(entry.unresolvedEvidence).toContain(
      "DATABASE_TARGET_ID_AND_OWNERSHIP_UNVERIFIED",
    );
  });
  it("does not hide a held row behind a consistent mapping", async () => {
    const { report, baseline, proposal, inspection } = await setup();
    const period = {
      ...inspection.schedule.periods[0]!,
      evidenceHash: "c".repeat(64),
    };
    inspection.schedule.periods.push(period);
    inspection.pickupEvidence!.windows.push({
      ...inspection.pickupEvidence!.windows[0]!,
      periodEvidenceHash: period.evidenceHash,
    });
    const other = { ...baseline.banners[0]!, name: "Second target" };
    baseline.banners.push(other);
    proposal.mappings.push({
      ...proposal.mappings[0]!,
      sourceKey: "publisher:JP:pickup:qa-b",
      periodEvidenceHash: period.evidenceHash,
      targetSourceKey: bannerSourceKey(other),
      targetContentHash: "a".repeat(64),
    });
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal),
    ).toMatchObject({
      status: "PARTIAL",
      heldMappings: 1,
      consistentMappings: 1,
    });
  });
  it.each(["sourceKey", "targetSourceKey", "source"])(
    "holds all conflicting assignments by %s rather than accepting first",
    async (field) => {
      const { report, baseline, proposal } = await setup();
      const other = { ...proposal.mappings[0]! };
      if (field !== "sourceKey") other.sourceKey = "publisher:JP:pickup:qa-b";
      if (field !== "targetSourceKey") other.targetSourceKey = "another-target";
      if (field !== "source") other.periodEvidenceHash = "c".repeat(64);
      proposal.mappings.push(other);
      const issue =
        field === "sourceKey"
          ? "DUPLICATE_PICKUP_IDENTITY"
          : field === "targetSourceKey"
            ? "DUPLICATE_TARGET_ASSIGNMENT"
            : "DUPLICATE_SOURCE_ASSIGNMENT";
      const preview = previewJpBannerIdentityMap(report, baseline, proposal);
      expect(
        preview.mappings.every(
          (mapping) =>
            mapping.status === "HELD" && mapping.issues.includes(issue),
        ),
      ).toBe(true);
    },
  );
  it("holds restricted, incomplete and non-summon sources", async () => {
    for (const kind of [
      "RESTRICTED_SUMMON_CONTENT",
      "UNRESOLVED",
      "NOT_RELEVANT",
    ] as const) {
      const { report, baseline, inspection, proposal } = await setup();
      inspection.kind = kind;
      expect(
        previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
          .issues,
      ).toContain("SOURCE_NOT_ELIGIBLE");
    }
  });
  it("does not use a campaign envelope as evidence of an individual pickup", async () => {
    const { report, baseline, inspection, proposal } = await setup();
    inspection.schedule.periods[0]!.scope = "ARTICLE_ENVELOPE";
    inspection.pickupEvidence!.windows[0]!.associations = [];
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("INDIVIDUAL_PICKUP_NOT_ESTABLISHED");
  });
  it("allows a named individual pickup that is also the notice envelope, using existing name evidence", async () => {
    const { report, baseline, inspection, proposal } = await setup();
    inspection.schedule.periods[0]!.scope = "ARTICLE_ENVELOPE";
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .status,
    ).toBe("CONSISTENT_REVIEW_REQUIRED");
    inspection.schedule.pendingEvidence.push("IMAGE_SCHEDULE_UNINTERPRETED");
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("INDIVIDUAL_PICKUP_NOT_ESTABLISHED");
  });
  it("holds missing, duplicate and unresolved period evidence", async () => {
    for (const variant of ["missing", "duplicate", "unresolved"] as const) {
      const { report, baseline, inspection, proposal } = await setup();
      if (variant === "missing") inspection.pickupEvidence!.windows = [];
      if (variant === "duplicate")
        inspection.schedule.periods.push({
          ...inspection.schedule.periods[0]!,
        });
      if (variant === "unresolved")
        inspection.pickupEvidence!.windows[0]!.issues.push("UNRESOLVED_TEST");
      expect(
        previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
          .status,
      ).toBe("HELD");
    }
  });
  it("holds known servant contradictions without deleting target-only members from a partial source", async () => {
    const { report, baseline, proposal } = await setup();
    baseline.banners[0]!.servants.push({
      ...baseline.banners[0]!.servants[0]!,
      id: 2,
    });
    proposal.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      baseline.banners[0]!,
    );
    const preview = previewJpBannerIdentityMap(report, baseline, proposal);
    expect(preview.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      targetServantIdsWithoutSourceEvidence: [2],
    });
    baseline.banners[0]!.servants = [baseline.banners[0]!.servants[1]!];
    proposal.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      baseline.banners[0]!,
    );
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("KNOWN_PICKUP_MEMBER_ABSENT_FROM_TARGET");
  });
  it("holds unverified pickup membership", async () => {
    const { report, baseline, inspection, proposal } = await setup();
    inspection.pickupEvidence!.windows[0]!.associations = [];
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("NO_VERIFIED_PICKUP_MEMBERSHIP");
  });
  it("never previews rekeying a confirmed NA or curated target as a projected JP target", async () => {
    for (const status of ["CONFIRMED_EN", "CURATED"] as const) {
      const { report, baseline, proposal } = await setup();
      baseline.banners[0]!.status = status;
      if (status === "CONFIRMED_EN") baseline.banners[0]!.sourceSchedule = "NA";
      proposal.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
        baseline.banners[0]!,
      );
      expect(
        previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
          .issues,
      ).toContain("TARGET_NOT_PROJECTED_JP");
    }
  });
  it("reports timing gaps without deriving permanent identity from dates", async () => {
    const { report, baseline, inspection, proposal } = await setup();
    inspection.naProjection = null;
    const entry = previewJpBannerIdentityMap(report, baseline, proposal)
      .mappings[0]!;
    expect(entry.status).toBe("CONSISTENT_REVIEW_REQUIRED");
    expect(entry.unresolvedEvidence).toContain("PROJECTED_TIME_UNAVAILABLE");
    expect(entry.sourceKey).toBe(proposal.mappings[0]!.sourceKey);
  });
  it("does not fetch arbitrary draft URLs, or infer a matching inspected source", async () => {
    const { report, baseline, proposal } = await setup();
    proposal.mappings[0]!.sourceUrl = "https://private.invalid/unselected/";
    expect(
      previewJpBannerIdentityMap(report, baseline, proposal).mappings[0]!
        .issues,
    ).toContain("SOURCE_NOT_UNIQUELY_INSPECTED");
  });
  it("validates bounded strict input and cannot be approved by adding fields", async () => {
    const { proposal } = await setup();
    expect(() =>
      jpBannerIdentityMapSchema.parse({ ...proposal, approved: true }),
    ).toThrow();
    expect(() =>
      jpBannerIdentityMapSchema.parse({
        ...proposal,
        mappings: [{ ...proposal.mappings[0]!, approved: true }],
      }),
    ).toThrow();
    expect(() =>
      jpBannerIdentityMapSchema.parse({ ...proposal, mappings: [] }),
    ).toThrow();
    expect(() =>
      jpBannerIdentityMapSchema.parse({
        ...proposal,
        mappings: Array.from(
          { length: JP_BANNER_IDENTITY_LIMITS.maxMappings + 1 },
          () => proposal.mappings[0],
        ),
      }),
    ).toThrow();
    expect(() =>
      jpBannerIdentityMapSchema.parse({
        ...proposal,
        mappings: [
          { ...proposal.mappings[0]!, sourceKey: "publisher:NA:pickup:qa" },
        ],
      }),
    ).toThrow();
  });
  it("does not mutate inputs", async () => {
    const { report, baseline, proposal } = await setup();
    const before = JSON.stringify([report, baseline, proposal]);
    previewJpBannerIdentityMap(report, baseline, proposal);
    expect(JSON.stringify([report, baseline, proposal])).toBe(before);
  });
});
