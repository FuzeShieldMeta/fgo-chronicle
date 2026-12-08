import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { PrismaClient } from "../../generated/prisma";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import { jpBannerIdentityTargetHash } from "~/server/services/jp-banner-identity";
import { importBannerDataset } from "~/server/services/banner-import";
import {
  previewBannerSourceIdentities,
  registerBannerSourceIdentities,
} from "~/server/services/banner-source-identity";
import {
  jpBannerFamilyTimingSchema,
  previewJpBannerFamilyTiming,
} from "~/server/services/jp-banner-family-timing";

const url = process.env.CURATOR_QA_DATABASE_URL;
if (
  url &&
  url !==
    "postgresql://postgres:curator-test-only@127.0.0.1:55433/fgo_curator_qa"
)
  throw new Error("Disposable family timing database required.");
const db = url ? new PrismaClient({ datasourceUrl: url, log: [] }) : null;
const familyId = "family-timing-qa-family",
  eventId = "family-timing-qa-event";
const actorId = "family-timing-qa-curator",
  servantId = 996030;
const sourceUrls = [
  "https://news.fate-go.jp/2024/family_timing_a/",
  "https://news.fate-go.jp/2024/family_timing_b/",
];
const pickupKeys = [
  "publisher:JP:pickup:family-timing-a",
  "publisher:JP:pickup:family-timing-b",
];
const sourceBodies = sourceUrls.map((_, index) => {
  const start = index === 0 ? "2月28日 18:00" : "3月1日 00:00";
  return `<div class="article"><h2 class="title">架空ピックアップ召喚</h2><p>「架空ピックアップ召喚」期間 2024年${start}～3月2日 03:59</p><p>期間限定サーヴァント「★5(SSR)架空」をピックアップ！</p></div>`;
});
const catalogueFixture = [
  {
    collectionNo: servantId,
    name: "架空",
    originalName: "架空",
    rarity: 5,
    className: "rider",
  },
];
const baseline = bannerDatasetSchema.parse({
  banners: ["A", "B"].map((name, index) => ({
    name: `Family Timing QA ${name}`,
    startDate: index === 0 ? "2026-10-01" : "2026-10-03",
    endDate: "2026-10-04",
    status: "PROJECTED",
    sourceSchedule: "JP",
    servants: [
      { id: servantId, name: "架空", class: "Rider", soloRateUp: true },
    ],
  })),
});
const anchorInput = {
  version: 1,
  anchors: [
    {
      familySourceKey: familyId,
      eventSourceKey: eventId,
      jpResetDay: "2024-02-28",
      naResetDay: "2026-10-01",
      pickupSourceKeys: pickupKeys,
    },
  ],
};
let report: Awaited<ReturnType<typeof inventoryJpBannerAnnouncements>>;
let map: {
  version: number;
  mappings: {
    sourceKey: string;
    sourceUrl: string;
    articleContentHash: string;
    periodEvidenceHash: string;
    targetSourceKey: string;
    targetContentHash: string;
  }[];
};

describe("family timing review input", () => {
  it("accepts an explicit family/event and reset pair", () => {
    expect(jpBannerFamilyTimingSchema.parse(anchorInput)).toEqual(anchorInput);
  });
  it.each(["2024-02-30", "2026-2-01", "2026-10-01T04:00:00Z"])(
    "rejects invalid reset days: %s",
    (jpResetDay) => {
      const input = structuredClone(anchorInput);
      input.anchors[0]!.jpResetDay = jpResetDay;
      expect(jpBannerFamilyTimingSchema.safeParse(input).success).toBe(false);
    },
  );
  it("rejects duplicate families, repeated pickups and undeclared approval flags", () => {
    expect(
      jpBannerFamilyTimingSchema.safeParse({
        ...anchorInput,
        anchors: [...anchorInput.anchors, ...anchorInput.anchors],
      }).success,
    ).toBe(false);
    const repeated = structuredClone(anchorInput);
    repeated.anchors[0]!.pickupSourceKeys = [pickupKeys[0]!, pickupKeys[0]!];
    expect(jpBannerFamilyTimingSchema.safeParse(repeated).success).toBe(false);
    expect(
      jpBannerFamilyTimingSchema.safeParse({ ...anchorInput, verified: true })
        .success,
    ).toBe(false);
  });
});

async function cleanup() {
  if (!db) return;
  await db.curatorChange.deleteMany({ where: { actorId } });
  await db.bannerDateOverlay.deleteMany({ where: { anchorEventId: eventId } });
  await db.eventDateOverlay.deleteMany({ where: { eventId } });
  await db.globalEventCandidate.deleteMany({
    where: { id: "family-timing-qa-candidate" },
  });
  await db.bannerSourceIdentity.deleteMany({
    where: { sourceKey: { in: pickupKeys } },
  });
  await db.banner.deleteMany({
    where: { sourceKey: { in: baseline.banners.map(bannerSourceKey) } },
  });
  await db.eventCuration.deleteMany({ where: { eventId } });
  await db.event.deleteMany({ where: { id: eventId } });
  await db.eventFamily.deleteMany({
    where: { id: { in: [familyId, `${familyId}-other`] } },
  });
  await db.servant.deleteMany({ where: { id: servantId } });
  await db.user.deleteMany({ where: { id: actorId } });
}
async function snapshot() {
  return {
    banners: await db!.banner.findMany({
      where: { sourceKey: { in: baseline.banners.map(bannerSourceKey) } },
      orderBy: { id: "asc" },
      include: {
        sourcePublication: true,
        sourceIdentities: true,
        dateOverlay: true,
        featured: true,
        summonLineups: true,
      },
    }),
    event: await db!.event.findUnique({
      where: { id: eventId },
      include: { curation: true, dateOverlay: true, globalBaseline: true },
    }),
    family: await db!.eventFamily.findUnique({ where: { id: familyId } }),
    audits: await db!.curatorChange.findMany({
      where: { actorId },
      orderBy: { id: "asc" },
    }),
  };
}
function preview(input: unknown = anchorInput) {
  return previewJpBannerFamilyTiming(db!, report, baseline, map, input);
}

describe.skipIf(!db)("family timing read-only integration", () => {
  beforeAll(async () => {
    // Synthetic source text isolates reset arithmetic and independent notice boundaries.
    report = await inventoryJpBannerAnnouncements(
      { articleUrls: sourceUrls, resolveServants: true, projectNa: true },
      {
        fetchFn: async (input) => {
          const address =
            input instanceof Request ? input.url : input.toString();
          if (new URL(address).hostname === "api.atlasacademy.io")
            return Response.json(catalogueFixture);
          const index = sourceUrls.indexOf(address);
          if (index < 0) throw new Error("Unexpected fixture request.");
          return new Response(sourceBodies[index], {
            headers: { "content-type": "text/html" },
          });
        },
      },
    );
    map = {
      version: 1,
      mappings: sourceUrls.map((sourceUrl, index) => {
        const inspection = report.articles.find(
          (article) => article.url === sourceUrl,
        )!.inspection!;
        return {
          sourceKey: pickupKeys[index]!,
          sourceUrl,
          articleContentHash: inspection.contentHash,
          periodEvidenceHash:
            inspection.pickupEvidence!.windows[0]!.periodEvidenceHash,
          targetSourceKey: bannerSourceKey(baseline.banners[index]!),
          targetContentHash: jpBannerIdentityTargetHash(
            baseline.banners[index]!,
          ),
        };
      }),
    };
  });
  beforeEach(async () => {
    await cleanup();
    await db!.user.create({ data: { id: actorId, isCurator: true } });
    await importBannerDataset(db!, baseline);
    await db!.eventFamily.create({
      data: { id: familyId, sourceKey: familyId, name: "Family timing QA" },
    });
    await db!.event.create({
      data: {
        id: eventId,
        sourceKey: eventId,
        familyId,
        name: "Family timing QA event",
        type: "MAIN_EVENT",
        startsAt: new Date("2026-10-01T18:00:00Z"),
        startsAtPrecision: "EXACT",
        status: "PROJECTED",
        sourceRegion: "JP",
        sourceStartsAt: new Date("2024-02-28T09:00:00Z"),
        sourceEndsAt: new Date("2024-03-02T03:59:00Z"),
        sourceContentHash: "synthetic-anchor-source-v1",
        sourceUrl: sourceUrls[0],
      },
    });
    await db!.banner.updateMany({
      where: { sourceKey: { in: baseline.banners.map(bannerSourceKey) } },
      data: { familyId },
    });
    const identityPreview = await previewBannerSourceIdentities(
      db!,
      report,
      baseline,
      map,
    );
    await registerBannerSourceIdentities(db!, actorId, report, baseline, {
      version: 1,
      reason: "Synthetic family timing fixture",
      bindings: identityPreview.mappings.map((row, index) => ({
        ...map.mappings[index],
        bannerId: row.bannerId,
        expectedDatabaseFingerprint: row.databaseFingerprint,
      })),
    });
  });
  afterEach(cleanup);
  afterAll(async () => {
    await db?.$disconnect();
  });

  it("uses one reset pair across separate notices, retaining leap-day duration and pickup-day offsets without writes", async () => {
    const before = await snapshot();
    const result = await preview();
    expect(result).toMatchObject({
      databaseWrites: 0,
      publicationAllowed: false,
      heldMappings: 0,
    });
    expect(result.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      current: { startsAtPrecision: "DATE_ONLY" },
      projection: {
        sourceStartsAt: "2024-02-28T09:00:00.000Z",
        projectedStartsAt: "2026-10-01T04:00:00.000Z",
        projectedEndsAt: "2026-10-04T03:59:00.000Z",
      },
    });
    expect(result.mappings[1]!.projection).toMatchObject({
      projectedStartsAt: "2026-10-03T04:00:00.000Z",
      projectedEndsAt: "2026-10-04T03:59:00.000Z",
    });
    expect(result.mappings[0]!.unresolvedEvidence).toContain(
      "SOURCE_ANCHOR_PRECISION_UNVERIFIED",
    );
    expect(result.mappings[0]!.comparison).toEqual({
      startDifferenceMs: null,
      endDifferenceMs: null,
    });
    expect(await snapshot()).toEqual(before);
    expect(await preview()).toEqual(result);
  });
  it("runs the real review command end to end without network requests or database changes", async () => {
    const before = await snapshot();
    const directory = await mkdtemp(join(tmpdir(), "fgo-family-cli-"));
    try {
      const preload = join(directory, "sources.mjs");
      await writeFile(
        preload,
        `
const urls = ${JSON.stringify(sourceUrls)};
const bodies = ${JSON.stringify(sourceBodies)};
const catalogue = ${JSON.stringify(catalogueFixture)};
globalThis.fetch = async (input) => {
  const address = input instanceof Request ? input.url : input.toString();
  if (new URL(address).hostname === "api.atlasacademy.io") return Response.json(catalogue);
  const index = urls.indexOf(address);
  if (index < 0) throw new Error("Unexpected network request");
  return new Response(bodies[index], { headers: { "content-type": "text/html" } });
};
`,
      );
      const baselinePath = join(directory, "baseline.json"),
        mapPath = join(directory, "map.json"),
        anchorsPath = join(directory, "anchors.json");
      await writeFile(baselinePath, JSON.stringify(baseline));
      await writeFile(mapPath, JSON.stringify(map));
      await writeFile(anchorsPath, JSON.stringify(anchorInput));
      const result = await promisify(execFile)(
        process.execPath,
        [
          "--import",
          pathToFileURL(preload).href,
          "--import",
          "tsx",
          "scripts/review-jp-banner-announcements.ts",
          ...sourceUrls.map((sourceUrl) => `--article=${sourceUrl}`),
          "--resolve-servants",
          "--project-na",
          "--database-preview",
          `--compare=${baselinePath}`,
          `--identity-map=${mapPath}`,
          `--family-anchors=${anchorsPath}`,
        ],
        { timeout: 10_000, env: { ...process.env, DATABASE_URL: url } },
      );
      expect(result.stderr).toBe("");
      const output = JSON.parse(result.stdout) as Awaited<
        ReturnType<typeof inventoryJpBannerAnnouncements>
      > & {
        familyTimingPreview: Awaited<
          ReturnType<typeof previewJpBannerFamilyTiming>
        >;
      };
      expect(output.familyTimingPreview).toMatchObject({
        heldMappings: 0,
        databaseWrites: 0,
        publicationAllowed: false,
      });
      expect(output.familyTimingPreview.mappings[1]!.projection).toMatchObject({
        projectedStartsAt: "2026-10-03T04:00:00.000Z",
      });
      expect(output).not.toHaveProperty("identityRegistration");
      expect(output).not.toHaveProperty("publication");
      expect(await snapshot()).toEqual(before);
    } finally {
      await rm(directory, { recursive: true });
    }
  });
  it("preserves an individually confirmed child while its sibling remains reviewable", async () => {
    await db!.banner.update({
      where: { sourceKey: bannerSourceKey(baseline.banners[0]!) },
      data: {
        status: "OFFICIAL",
        sourceRegion: "NA",
        startsAtPrecision: "EXACT",
        startsAt: new Date("2026-10-02T04:00:00Z"),
      },
    });
    const before = await snapshot();
    const result = await preview();
    expect(result.mappings[0]).toMatchObject({
      status: "HELD",
      current: { startsAt: "2026-10-02T04:00:00.000Z" },
    });
    expect(result.mappings[0]!.issues).toContain(
      "PROTECTED_BANNER_START_CONFLICT",
    );
    expect(result.mappings[1]!.status).toBe("CONSISTENT_REVIEW_REQUIRED");
    expect(await snapshot()).toEqual(before);
  });
  it("projects known JP clocks without upgrading a date-only projected event", async () => {
    await db!.event.update({
      where: { id: eventId },
      data: {
        startsAtPrecision: "DATE_ONLY",
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: "EXACT",
      },
    });
    const before = await snapshot();
    const result = await preview();
    expect(result.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      event: {
        base: { startsAtPrecision: "DATE_ONLY" },
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: "EXACT",
      },
      projection: { projectedStartsAt: "2026-10-01T04:00:00.000Z" },
    });
    expect(result.mappings[0]!.issues).not.toContain("ANCHOR_DATE_ONLY");
    expect(result.mappings[0]!.anchor!.eventStartDifferenceMs).toBeNull();
    expect(await snapshot()).toEqual(before);
  });
  it("reports known source precision and changes the fingerprint without authorising publication", async () => {
    const unknown = await preview();
    await db!.event.update({
      where: { id: eventId },
      data: {
        sourceStartsAtPrecision: "EXACT",
        sourceEndsAtPrecision: "DATE_ONLY",
      },
    });
    const before = await snapshot();
    const known = await preview();
    expect(known.mappings[0]!.event).toMatchObject({
      sourceStartsAtPrecision: "EXACT",
      sourceEndsAtPrecision: "DATE_ONLY",
    });
    expect(known.mappings[0]!.unresolvedEvidence).not.toContain(
      "SOURCE_ANCHOR_PRECISION_UNVERIFIED",
    );
    expect(known.mappings[0]!.reviewFingerprint).not.toBe(
      unknown.mappings[0]!.reviewFingerprint,
    );
    expect(known.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      publicationAllowed: false,
    });
    expect(await snapshot()).toEqual(before);
  });
  it("holds a known date-only JP source even when its public anchor has an exact time", async () => {
    await db!.event.update({
      where: { id: eventId },
      data: { sourceStartsAtPrecision: "DATE_ONLY" },
    });
    const result = await preview();
    expect(result.mappings[0]!.issues).toContain("JP_ANCHOR_SOURCE_DATE_ONLY");
    expect(result.mappings[0]).toMatchObject({
      status: "HELD",
      projection: null,
      publicationAllowed: false,
    });
  });
  it("respects per-endpoint official overlays and fingerprints changes to the event overlay", async () => {
    await db!.globalEventCandidate.create({
      data: {
        id: "family-timing-qa-candidate",
        sourceKind: "PUBLISHER_ANNOUNCEMENT",
        sourceRecordId: "family-timing-qa",
        sourceUrl: "https://webview.fate-go.us/iframe/qa/",
        retrievedAt: new Date("2026-10-01T00:00:00Z"),
        contentHash: `sha256:${"a".repeat(64)}`,
        assessmentHash: "b".repeat(64),
        name: "QA official timing",
        reasons: [],
        snapshot: {},
      },
    });
    const banner = await db!.banner.findUniqueOrThrow({
      where: { sourceKey: bannerSourceKey(baseline.banners[0]!) },
    });
    await db!.bannerDateOverlay.create({
      data: {
        bannerId: banner.id,
        anchorEventId: eventId,
        candidateId: "family-timing-qa-candidate",
        startsAt: new Date("2026-10-01T18:00:00Z"),
        startsAtPrecision: "EXACT",
        startStatus: "PROJECTED",
        endsAt: new Date("2026-10-04T02:59:00Z"),
        endsAtPrecision: "EXACT",
        endStatus: "OFFICIAL",
        sourceUrl: "https://webview.fate-go.us/iframe/qa/",
        retrievedAt: new Date("2026-10-01T00:00:00Z"),
      },
    });
    const before = await snapshot();
    const result = await preview();
    expect(result.mappings[0]!.issues).toContain(
      "PROTECTED_BANNER_END_CONFLICT",
    );
    expect(result.mappings[0]!.issues).not.toContain(
      "PROTECTED_BANNER_START_CONFLICT",
    );
    expect(result.mappings[0]!.current).toMatchObject({
      endStatus: "OFFICIAL",
      endsAt: "2026-10-04T02:59:00.000Z",
    });
    expect(await snapshot()).toEqual(before);

    await db!.eventDateOverlay.create({
      data: {
        eventId,
        anchorEventId: eventId,
        candidateId: "family-timing-qa-candidate",
        startsAt: new Date("2026-10-01T04:00:00Z"),
        startsAtPrecision: "EXACT",
        startStatus: "OFFICIAL",
        sourceUrl: "https://webview.fate-go.us/iframe/qa/",
        retrievedAt: new Date("2026-10-01T00:00:00Z"),
      },
    });
    const confirmed = await preview();
    expect(confirmed.mappings[1]!.anchor).toMatchObject({
      basis: "OFFICIAL_EVENT_ALIGNMENT_REQUIRES_REVIEW",
      eventStartOffsetMs: 0,
    });
    expect(confirmed.mappings[1]!.reviewFingerprint).not.toBe(
      result.mappings[1]!.reviewFingerprint,
    );
    await db!.eventDateOverlay.update({
      where: { eventId },
      data: { startsAt: new Date("2026-10-02T18:00:00Z") },
    });
    const shifted = await preview();
    expect(shifted.mappings[1]!.issues).toContain(
      "PROTECTED_ANCHOR_START_CONFLICT",
    );
    expect(shifted.mappings[1]!.reviewFingerprint).not.toBe(
      confirmed.mappings[1]!.reviewFingerprint,
    );
  });
  it("maps standard sibling launch clocks to Global reset even when the parent launched at 20:00", async () => {
    await db!.event.update({
      where: { id: eventId },
      data: {
        sourceStartsAt: new Date("2024-02-28T11:00:00Z"),
        sourceStartsAtPrecision: "EXACT",
      },
    });
    const before = await snapshot();
    const result = await preview();
    expect(result.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      anchor: {
        launchHourJst: 20,
        eventStartOffsetMs: 0,
        eventStartBoundary: {
          sourceBoundaryAt: "2024-02-28T11:00:00.000Z",
          targetBoundaryAt: "2026-10-01T04:00:00.000Z",
        },
      },
      projection: {
        projectedStartsAt: "2026-10-01T04:00:00.000Z",
        startBoundary: { clockOffsetMs: 0 },
      },
    });
    expect(await snapshot()).toEqual(before);
  });
  it("holds an unusual family launch rather than forcing it to the standard reset", async () => {
    await db!.event.update({
      where: { id: eventId },
      data: {
        sourceStartsAt: new Date("2024-02-28T00:00:00Z"),
        sourceStartsAtPrecision: "EXACT",
      },
    });
    const before = await snapshot();
    const result = await preview();
    expect(result.mappings[0]).toMatchObject({
      status: "HELD",
      projection: null,
      anchor: { eventStartBoundary: null },
    });
    expect(result.mappings[0]!.issues).toContain(
      "NONSTANDARD_JP_START_REQUIRES_REVIEW",
    );
    expect(await snapshot()).toEqual(before);
  });
  it("keeps UTC projection independent of the player's display timezone", async () => {
    for (const [naResetDay, localHour] of [
      ["2026-01-01", "17"],
      ["2026-07-01", "16"],
    ] as const) {
      const input = structuredClone(anchorInput);
      input.anchors[0]!.naResetDay = naResetDay;
      const result = await preview(input);
      const instant = result.mappings[0]!.projection!.projectedStartsAt!;
      expect(instant).toBe(`${naResetDay}T04:00:00.000Z`);
      const display = new Intl.DateTimeFormat("en-NZ", {
        timeZone: "Pacific/Auckland",
        hour: "2-digit",
        hourCycle: "h23",
      });
      expect(display.format(new Date(instant))).toBe(localHour);
    }
  });
  it.each([
    "missing-family",
    "missing-event",
    "unregistered",
    "no-membership",
    "other-family",
  ])("holds %s without repairing records", async (fault) => {
    const input = structuredClone(anchorInput);
    if (fault === "missing-family")
      input.anchors[0]!.familySourceKey = "missing";
    if (fault === "missing-event") input.anchors[0]!.eventSourceKey = "missing";
    if (fault === "unregistered")
      await db!.bannerSourceIdentity.deleteMany({
        where: { sourceKey: pickupKeys[0] },
      });
    if (fault === "no-membership")
      await db!.banner.updateMany({
        where: { familyId },
        data: { familyId: null },
      });
    if (fault === "other-family") {
      await db!.eventFamily.create({
        data: {
          id: `${familyId}-other`,
          sourceKey: `${familyId}-other`,
          name: "Another family QA",
        },
      });
      await db!.event.update({
        where: { id: eventId },
        data: { familyId: `${familyId}-other` },
      });
    }
    const before = await snapshot();
    const result = await preview(input);
    const expected = {
      "missing-family": "BANNER_FAMILY_MISMATCH",
      "missing-event": "ANCHOR_EVENT_NOT_FOUND",
      unregistered: "IDENTITY_NOT_REGISTERED",
      "no-membership": "BANNER_FAMILY_MISMATCH",
      "other-family": "ANCHOR_EVENT_FAMILY_MISMATCH",
    }[fault]!;
    expect(result.mappings[0]!.issues).toContain(expected);
    expect(result.mappings[0]!.status).toBe("HELD");
    expect(await snapshot()).toEqual(before);
  });
  it("uses current curator precedence and invalidates the fingerprint when the anchor or source changes", async () => {
    const original = await preview();
    await db!.eventCuration.create({
      data: {
        eventId,
        name: "QA curator event",
        ownedFields: ["startsAt"],
        startsAt: new Date("2026-10-05T18:00:00Z"),
        startsAtPrecision: "EXACT",
      },
    });
    const changed = await preview();
    expect(changed.mappings[0]).toMatchObject({
      event: {
        base: { startsAt: "2026-10-01T18:00:00.000Z" },
        effective: { startsAt: "2026-10-05T18:00:00.000Z" },
      },
    });
    expect(changed.mappings[0]!.issues).toContain(
      "PROTECTED_ANCHOR_START_CONFLICT",
    );
    expect(changed.mappings[0]!.reviewFingerprint).not.toBe(
      original.mappings[0]!.reviewFingerprint,
    );
    await db!.event.update({
      where: { id: eventId },
      data: { sourceContentHash: "synthetic-anchor-source-v2" },
    });
    expect((await preview()).mappings[0]!.reviewFingerprint).not.toBe(
      changed.mappings[0]!.reviewFingerprint,
    );
  });
  it("rejects unknown selections and malformed input without writes", async () => {
    const before = await snapshot();
    const input = structuredClone(anchorInput);
    input.anchors[0]!.pickupSourceKeys = ["publisher:JP:pickup:unknown"];
    await expect(preview(input)).rejects.toThrow(
      "absent from the identity map",
    );
    await expect(preview({ ...anchorInput, verified: true })).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  });
});
