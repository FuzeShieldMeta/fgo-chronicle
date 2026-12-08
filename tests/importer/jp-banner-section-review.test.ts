import { describe, expect, it, vi } from "vitest";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PrismaClient, Prisma } from "../../generated/prisma";
import { inventoryJpBannerAnnouncements } from "~/server/services/jp-banner-inventory";
import {
  bannerDatasetSchema,
  bannerSourceKey,
} from "~/server/services/banner-dataset";
import {
  jpBannerIdentityTargetHash,
  previewJpBannerIdentityMap,
  jpBannerIdentityMapSchema,
} from "~/server/services/jp-banner-identity";
import { JP_BANNER_SERVANT_SOURCE } from "~/server/services/jp-banner-servants";
import { previewJpBannerFamilyTiming } from "~/server/services/jp-banner-family-timing";
import {
  bannerIdentityAcceptanceSchema,
  previewBannerSourceIdentities,
  registerBannerSourceIdentities,
} from "~/server/services/banner-source-identity";
import {
  bannerPublicationAcceptanceSchema,
  previewBannerSourcePublication,
  publishBannerSourceValues,
} from "~/server/services/banner-source-publication";

const url = "https://news.fate-go.jp/2025/review_test_pu/";
const id = 990001;
const baseline = bannerDatasetSchema.parse({
  banners: [
    {
      name: "Synthetic target",
      startDate: "2027-02-14",
      endDate: "2027-03-05",
      status: "PROJECTED",
      sourceSchedule: "JP",
      servants: [
        { id, name: "Synthetic", class: "Assassin", soloRateUp: false },
      ],
    },
  ],
});
const sourceKey = "publisher:JP:pickup:qa-section-review";
const anchors = {
  version: 1,
  anchors: [
    {
      familySourceKey: "qa-family",
      eventSourceKey: "qa-event",
      jpResetDay: "2025-02-12",
      naResetDay: "2027-10-01",
      pickupSourceKeys: [sourceKey],
    },
  ],
};
async function fixture(names = ["刑部姫"]) {
  let catalogueBody = "";
  const html = `<div class="article"><div class="wrap"><h2 class="title">テストピックアップ召喚</h2><p>「テストピックアップ召喚」期間 2025年2月12日 18:00～3月5日 12:59</p><div class="heading_ttl" id="ttl1"></div><p class="pu_day_tx">2025年2月14日 18:00～3月5日 12:59</p><p><span class="tips">恒常サーヴァント</span></p>${names.map((name) => `<div class="heading_ttl"><span class="hd_text">${name}</span></div>`).join("")}<p><span class="tips">期間限定概念礼装</span></p></div></div>`;
  const report = await inventoryJpBannerAnnouncements(
    { articleUrls: [url], resolveServants: true, projectNa: true },
    {
      fetchFn: async (input) => {
        const address = input instanceof Request ? input.url : input.toString();
        if (address === JP_BANNER_SERVANT_SOURCE) {
          const response = Response.json([
            {
              collectionNo: id,
              name: "刑部姫",
              originalName: "刑部姫",
              rarity: 5,
              className: "assassin",
            },
            {
              collectionNo: 990002,
              name: "アルトリア・ペンドラゴン",
              originalName: "アルトリア・ペンドラゴン",
              rarity: 5,
              className: "saber",
            },
            {
              collectionNo: 990003,
              name: "アルトリア・ペンドラゴン",
              originalName: "アルトリア・ペンドラゴン",
              rarity: 5,
              className: "lancer",
            },
          ]);
          catalogueBody = await response.clone().text();
          return response;
        }
        if (address !== url) throw new Error("Uncached request forbidden");
        return new Response(html, { headers: { "content-type": "text/html" } });
      },
    },
  );
  const inspection = report.articles[0]!.inspection!,
    section = inspection.htmlPickupSections.sections[0]!;
  const map = {
    version: 1 as const,
    mappings: [
      {
        sourceKey,
        sourceUrl: url,
        articleContentHash: inspection.contentHash,
        periodEvidenceHash: section.period!.evidenceHash,
        targetSourceKey: bannerSourceKey(baseline.banners[0]!),
        targetContentHash: jpBannerIdentityTargetHash(baseline.banners[0]!),
        htmlSection: {
          sectionId: section.sectionId,
          sectionEvidenceHash: section.evidenceHash,
          catalogueContentHash: report.servantCatalogue.contentHash!,
        },
      },
    ],
  };
  return { report, map, inspection, section, html, catalogueBody };
}
// A read-port fixture, not a SQL/transaction test. Any unlisted DB operation fails.
function database() {
  const banner = {
    id: "qa-banner",
    sourceKey: bannerSourceKey(baseline.banners[0]!),
    name: "Synthetic",
    familyId: "qa-family-id",
    family: { sourceKey: "qa-family", curation: null },
    startsAt: new Date("2027-10-03T18:00:00Z"),
    endsAt: new Date("2027-10-22T12:59:00Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    sourceRegion: "JP_PROJECTED",
    updatedAt: new Date("2026-10-29T00:00:00Z"),
    dateOverlay: null,
    sourcePublication: null,
    featured: [{ servantId: id }],
    summonLineups: [],
  };
  const event = {
    id: "qa-event-id",
    sourceKey: "qa-event",
    name: "Synthetic event",
    familyId: "qa-family-id",
    type: "MAIN_EVENT",
    sourceRegion: "JP",
    sourceUrl: url,
    sourceStartsAt: new Date("2025-02-12T09:00:00Z"),
    sourceEndsAt: new Date("2025-03-05T03:59:00Z"),
    sourceStartsAtPrecision: "EXACT",
    sourceEndsAtPrecision: "EXACT",
    sourceContentHash: "a".repeat(64),
    startsAt: new Date("2027-10-01T18:00:00Z"),
    endsAt: new Date("2027-10-22T12:59:00Z"),
    startsAtPrecision: "EXACT",
    endsAtPrecision: "EXACT",
    status: "PROJECTED",
    updatedAt: new Date("2026-10-29T00:00:00Z"),
    curation: null,
    dateOverlay: null,
    globalBaseline: null,
    dateEvidence: [],
  };
  const readOnly = vi.fn(async (_query: TemplateStringsArray) => 0);
  const identities: {
    sourceKey: string;
    bannerId: string;
    sourceUrl: string;
    articleContentHash: string;
    periodEvidenceHash: string;
  }[] = [];
  const port = {
    banner: { findMany: vi.fn(async () => [banner]) },
    bannerSourceIdentity: { findMany: vi.fn(async () => identities) },
    bannerFamilyTimingAnchor: { findMany: vi.fn(async () => []) },
    event: { findMany: vi.fn(async () => [event]) },
    $executeRaw: readOnly,
    $transaction: vi.fn(
      async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
        callback(port as unknown as Prisma.TransactionClient),
    ),
  };
  return {
    db: port as unknown as PrismaClient,
    port,
    banner,
    event,
    readOnly,
    identities,
  };
}

describe("section-backed identity and family timing review", () => {
  it("pins source and catalogue facts while keeping review consistency separate from registration authority", async () => {
    const { report, map, section } = await fixture();
    const result = previewJpBannerIdentityMap(report, baseline, map);
    expect(result).toMatchObject({
      consistentMappings: 1,
      heldMappings: 0,
      identityConfirmed: false,
      publicationAllowed: false,
      databaseWrites: 0,
    });
    expect(result.mappings[0]).toMatchObject({
      status: "CONSISTENT_REVIEW_REQUIRED",
      sourceEvidenceKind: "HTML_PICKUP_SECTION",
      knownServantIds: [id],
      sourceSubject: null,
      registrationHolds: ["HTML_SECTION_REGISTRATION_UNSUPPORTED"],
      sectionNames: section.names,
      htmlSection: map.mappings[0]!.htmlSection,
    });
    expect(result.mappings[0]!.unresolvedEvidence).toContain(
      "PICKUP_MEMBERSHIP_UNVERIFIED",
    );
  });
  it.each(["article", "section", "period", "catalogue"])(
    "holds stale %s evidence without fallback",
    async (kind) => {
      const { report, map } = await fixture();
      const m = map.mappings[0]!;
      if (kind === "article") m.articleContentHash = "a".repeat(64);
      if (kind === "section")
        m.htmlSection.sectionEvidenceHash = "a".repeat(64);
      if (kind === "period") m.periodEvidenceHash = "a".repeat(64);
      if (kind === "catalogue")
        m.htmlSection.catalogueContentHash = "a".repeat(64);
      expect(
        previewJpBannerIdentityMap(report, baseline, map).mappings[0]!.status,
      ).toBe("HELD");
    },
  );
  it.each(["missing", "duplicate"])(
    "requires exactly one selected section (%s)",
    async (kind) => {
      const { report, map, inspection, section } = await fixture();
      if (kind === "missing") map.mappings[0]!.htmlSection.sectionId = "absent";
      else inspection.htmlPickupSections.sections.push({ ...section });
      expect(
        previewJpBannerIdentityMap(report, baseline, map).mappings[0]!.issues,
      ).toContain("HTML_SECTION_NOT_UNIQUE_OR_UNAVAILABLE");
    },
  );
  it.each(["アルトリア・ペンドラゴン", "存在しない"])(
    "does not use a known subset when another name is unresolved (%s)",
    async (name) => {
      const { report, map } = await fixture(["刑部姫", name]);
      expect(
        previewJpBannerIdentityMap(report, baseline, map).mappings[0],
      ).toMatchObject({ status: "HELD", knownServantIds: [id] });
    },
  );
  it("holds missing catalogue metadata, failed catalogue and wrong catalogue provenance", async () => {
    for (const mode of ["metadata", "failure", "url"]) {
      const { report, map, section } = await fixture();
      if (mode === "metadata") delete section.names[0]!.catalogueIdentity;
      if (mode === "failure") report.servantCatalogue.status = "FAILED";
      if (mode === "url")
        section.names[0]!.catalogueIdentity!.sourceUrl = "https://example.com/";
      expect(
        previewJpBannerIdentityMap(report, baseline, map).mappings[0]!.status,
      ).toBe("HELD");
    }
  });
  it("holds source incompleteness, restricted notices and invalid section dates", async () => {
    for (const mode of ["incomplete", "restricted", "date"]) {
      const { report, map, inspection, section } = await fixture();
      if (mode === "incomplete")
        inspection.schedule.pendingEvidence.push("INCOMPLETE_ARTICLE_EVIDENCE");
      if (mode === "restricted") inspection.kind = "RESTRICTED_SUMMON_CONTENT";
      if (mode === "date") section.issues.push("CONDITIONAL_HTML_SECTION_DATE");
      expect(
        previewJpBannerIdentityMap(report, baseline, map).mappings[0]!.status,
      ).toBe("HELD");
    }
  });
  it("rechecks target fingerprints and membership", async () => {
    const { report, map } = await fixture();
    const changed = bannerDatasetSchema.parse({
      banners: [
        {
          ...baseline.banners[0]!,
          servants: [{ ...baseline.banners[0]!.servants[0]!, id: 990004 }],
        },
      ],
    });
    map.mappings[0]!.targetContentHash = jpBannerIdentityTargetHash(
      changed.banners[0]!,
    );
    expect(
      previewJpBannerIdentityMap(report, changed, map).mappings[0]!.issues,
    ).toContain("KNOWN_PICKUP_MEMBER_ABSENT_FROM_TARGET");
    map.mappings[0]!.targetContentHash = "a".repeat(64);
    expect(
      previewJpBannerIdentityMap(report, baseline, map).mappings[0]!.issues,
    ).toContain("TARGET_CONTENT_CHANGED");
  });
  it("does not accept an HTML period implicitly without its selector", async () => {
    const { report, map } = await fixture();
    const { htmlSection: _selector, ...legacy } = map.mappings[0]!;
    expect(_selector).toBeDefined();
    expect(
      previewJpBannerIdentityMap(report, baseline, {
        version: 1,
        mappings: [legacy],
      }).mappings[0]!.status,
    ).toBe("HELD");
  });
  it("rejects malformed selectors rather than stripping unknown review fields", () => {
    for (const selector of [
      {
        sectionId: "",
        sectionEvidenceHash: "a".repeat(64),
        catalogueContentHash: "b".repeat(64),
      },
      {
        sectionId: "ttl1",
        sectionEvidenceHash: "bad",
        catalogueContentHash: "b".repeat(64),
      },
      {
        sectionId: "ttl1",
        sectionEvidenceHash: "a".repeat(64),
        catalogueContentHash: "b".repeat(64),
        approve: true,
      },
    ]) {
      expect(
        jpBannerIdentityMapSchema.safeParse({
          version: 1,
          mappings: [
            {
              sourceKey,
              sourceUrl: url,
              articleContentHash: "a".repeat(64),
              periodEvidenceHash: "b".repeat(64),
              targetSourceKey: "target",
              targetContentHash: "c".repeat(64),
              htmlSection: selector,
            },
          ],
        }).success,
      ).toBe(false);
    }
  });
  it("detects two assignments of the same section even with differing proposed period hashes", async () => {
    const { report, map } = await fixture();
    map.mappings.push({
      ...map.mappings[0]!,
      sourceKey: "publisher:JP:pickup:another",
      targetSourceKey: "another",
      periodEvidenceHash: "a".repeat(64),
    });
    expect(
      previewJpBannerIdentityMap(report, baseline, map).mappings.every((m) =>
        m.issues.includes("DUPLICATE_SOURCE_ASSIGNMENT"),
      ),
    ).toBe(true);
  });
  it("projects the exact selected section using the chosen family reset pair without requiring registration", async () => {
    const { report, map } = await fixture();
    const { db, readOnly } = database();
    const result = await previewJpBannerFamilyTiming(
      db,
      report,
      baseline,
      map,
      anchors,
    );
    expect(readOnly.mock.calls[0]![0]).toEqual(["SET TRANSACTION READ ONLY"]);
    expect(result.mappings[0]).toMatchObject({
      status: "HELD",
      issues: ["HTML_SECTION_REGISTRATION_UNSUPPORTED"],
      sourceEvidenceKind: "HTML_PICKUP_SECTION",
      projection: {
        projectedStartsAt: "2027-10-03T04:00:00.000Z",
        projectedEndsAt: "2027-10-22T03:59:00.000Z",
      },
      comparison: { startDifferenceMs: -50400000, endDifferenceMs: -32400000 },
      publicationAllowed: false,
    });
    expect(result).toMatchObject({
      databaseWrites: 0,
      publicationAllowed: false,
    });
  });
  it.each(["family", "hidden", "source", "dates", "article"])(
    "retains family/source hold %s and prevents clock projection",
    async (mode) => {
      const { report, map, inspection } = await fixture();
      const { db, event, banner } = database();
      if (mode === "family") banner.family.sourceKey = "other";
      if (mode === "hidden")
        Object.assign(event, {
          curation: {
            active: true,
            hidden: true,
            ownedFields: ["hidden"],
            updatedAt: new Date("2026-10-29T00:00:00Z"),
          },
        });
      if (mode === "source") event.sourceStartsAtPrecision = "DATE_ONLY";
      if (mode === "dates")
        map.mappings[0]!.htmlSection.sectionEvidenceHash = "a".repeat(64);
      if (mode === "article")
        inspection.schedule.pendingEvidence.push("INCOMPLETE_ARTICLE_EVIDENCE");
      expect(
        (await previewJpBannerFamilyTiming(db, report, baseline, map, anchors))
          .mappings[0]!.projection,
      ).toBeNull();
    },
  );
  it("previews registration as held and never upgrades a section to ready-to-register", async () => {
    const { report, map } = await fixture();
    const { db } = database();
    expect(
      (await previewBannerSourceIdentities(db, report, baseline, map))
        .mappings[0],
    ).toMatchObject({
      registrationStatus: "HELD",
      identityConfirmed: false,
      issues: ["HTML_SECTION_REGISTRATION_UNSUPPORTED"],
    });
  });
  it("keeps existing registered identities from activating section-backed writes", async () => {
    const { report, map } = await fixture();
    const { db, identities } = database();
    const mapping = map.mappings[0]!;
    identities.push({
      sourceKey,
      bannerId: "qa-banner",
      sourceUrl: url,
      articleContentHash: mapping.articleContentHash,
      periodEvidenceHash: mapping.periodEvidenceHash,
    });
    expect(
      (await previewBannerSourceIdentities(db, report, baseline, map))
        .mappings[0]!.registrationStatus,
    ).toBe("HELD");
    const published = await previewBannerSourcePublication(
      db,
      report,
      baseline,
      map,
      ["SOURCE"],
    );
    expect(published.mappings[0]).toMatchObject({
      status: "HELD",
      issues: ["HTML_SECTION_REGISTRATION_UNSUPPORTED"],
    });
  });
  it("keeps different sections with identical date evidence distinct", async () => {
    const { report, map, inspection, section } = await fixture();
    inspection.htmlPickupSections.sections.push({
      ...section,
      sectionId: "ttl2",
      evidenceHash: "b".repeat(64),
    });
    map.mappings.push({
      ...map.mappings[0]!,
      sourceKey: "publisher:JP:pickup:second-section",
      targetSourceKey: "other-target",
      htmlSection: {
        ...map.mappings[0]!.htmlSection,
        sectionId: "ttl2",
        sectionEvidenceHash: "b".repeat(64),
      },
    });
    expect(
      previewJpBannerIdentityMap(report, baseline, map).mappings.every(
        (m) => !m.issues.includes("DUPLICATE_SOURCE_ASSIGNMENT"),
      ),
    ).toBe(true);
  });
  it("holds every section-backed publication field, including shared-family timing", async () => {
    const { report, map } = await fixture();
    const { db } = database();
    for (const fields of [["SOURCE"], ["NAME"], ["TIMING"], ["ROSTER"]]) {
      const result = await previewBannerSourcePublication(
        db,
        report,
        baseline,
        map,
        fields,
        fields.includes("TIMING") ? anchors : undefined,
      );
      expect(result.mappings[0]!.status).toBe("HELD");
      expect(result.mappings[0]!.issues).toContain(
        "HTML_SECTION_REGISTRATION_UNSUPPORTED",
      );
    }
  });
  it("rejects section selectors in registration and publication acceptance before any database operation", async () => {
    const { report, map } = await fixture();
    const binding = {
      ...map.mappings[0]!,
      bannerId: "qa-banner",
      expectedDatabaseFingerprint: "a".repeat(64),
    };
    const input = {
      version: 1,
      reason: "Reviewed synthetic section source",
      bindings: [binding],
    };
    expect(bannerIdentityAcceptanceSchema.safeParse(input).success).toBe(false);
    expect(
      bannerPublicationAcceptanceSchema.safeParse({
        ...input,
        bindings: [
          { ...binding, fields: ["SOURCE"], expectedPublicationRevision: null },
        ],
      }).success,
    ).toBe(false);
    const transaction = vi.fn();
    await expect(
      registerBannerSourceIdentities(
        { $transaction: transaction } as unknown as PrismaClient,
        "actor",
        report,
        baseline,
        input,
      ),
    ).rejects.toThrow();
    expect(transaction).not.toHaveBeenCalled();
    await expect(
      publishBannerSourceValues(
        { $transaction: transaction } as unknown as PrismaClient,
        "actor",
        report,
        baseline,
        {
          ...input,
          bindings: [
            {
              ...binding,
              fields: ["SOURCE"],
              expectedPublicationRevision: null,
            },
          ],
        },
      ),
    ).rejects.toThrow();
    const { htmlSection: selector, ...stripped } = binding;
    expect(selector).toBeDefined();
    await expect(
      registerBannerSourceIdentities(
        { $transaction: transaction } as unknown as PrismaClient,
        "actor",
        report,
        baseline,
        { ...input, bindings: [stripped] },
      ),
    ).rejects.toThrow();
    expect(transaction).not.toHaveBeenCalled();
  });
});

it("runs section identity and family-timing CLI review over saved responses and a read-only database port", async () => {
  const { map, html, catalogueBody } = await fixture();
  const directory = await mkdtemp(join(tmpdir(), "fgo-section-review-cli-"));
  const baselineFile = join(directory, "baseline.json"),
    mapFile = join(directory, "map.json"),
    anchorFile = join(directory, "anchors.json");
  await Promise.all([
    writeFile(baselineFile, JSON.stringify(baseline)),
    writeFile(mapFile, JSON.stringify(map)),
    writeFile(anchorFile, JSON.stringify(anchors)),
    writeFile(join(directory, "article.html"), html),
    writeFile(join(directory, "catalogue.json"), catalogueBody),
  ]);
  const { db, port } = database();
  const disconnect = vi.fn(async () => undefined);
  Object.assign(db, { $disconnect: disconnect });
  vi.doMock("../../generated/prisma/index.js", () => ({
    PrismaClient: class {
      constructor() {
        return db;
      }
    },
  }));
  const argv = process.argv,
    code = process.exitCode;
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input) => {
      const address = input instanceof Request ? input.url : input.toString();
      calls.push(address);
      if (address === url)
        return new Response(
          await readFile(join(directory, "article.html"), "utf8"),
          { headers: { "content-type": "text/html" } },
        );
      if (address === JP_BANNER_SERVANT_SOURCE)
        return new Response(
          await readFile(join(directory, "catalogue.json"), "utf8"),
          { headers: { "content-type": "application/json" } },
        );
      throw new Error("Uncached request forbidden");
    }),
  );
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined),
    error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    for (const family of [false, true]) {
      log.mockClear();
      error.mockClear();
      vi.resetModules();
      process.exitCode = undefined;
      process.argv = [
        "node",
        "review-jp-banner-announcements.ts",
        `--article=${url}`,
        "--resolve-servants",
        "--project-na",
        `--compare=${baselineFile}`,
        `--identity-map=${mapFile}`,
        "--database-preview",
        ...(family ? [`--family-anchors=${anchorFile}`] : []),
      ];
      await import("../../scripts/review-jp-banner-announcements");
      expect(error).not.toHaveBeenCalled();
      const result = JSON.parse(log.mock.calls.flat().join("\n")) as {
        identityMap: ReturnType<typeof previewJpBannerIdentityMap>;
        familyTimingPreview?: Awaited<
          ReturnType<typeof previewJpBannerFamilyTiming>
        >;
        databaseIdentityPreview?: Awaited<
          ReturnType<typeof previewBannerSourceIdentities>
        >;
      };
      expect(result.identityMap.mappings[0]).toMatchObject({
        sourceEvidenceKind: "HTML_PICKUP_SECTION",
        knownServantIds: [id],
        status: "CONSISTENT_REVIEW_REQUIRED",
      });
      if (family) {
        expect(result.familyTimingPreview!.mappings[0]).toMatchObject({
          status: "HELD",
          projection: {
            projectedStartsAt: "2027-10-03T04:00:00.000Z",
            projectedEndsAt: "2027-10-22T03:59:00.000Z",
          },
          issues: ["HTML_SECTION_REGISTRATION_UNSUPPORTED"],
        });
        expect(process.exitCode).toBe(1);
      } else
        expect(
          result.databaseIdentityPreview!.mappings[0]!.registrationStatus,
        ).toBe("HELD");
    }
    expect(calls).toEqual([
      url,
      JP_BANNER_SERVANT_SOURCE,
      url,
      JP_BANNER_SERVANT_SOURCE,
    ]);
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(port.$transaction).toHaveBeenCalledTimes(1);
  } finally {
    process.argv = argv;
    process.exitCode = code;
    log.mockRestore();
    error.mockRestore();
    vi.unstubAllGlobals();
    vi.doUnmock("../../generated/prisma/index.js");
    vi.resetModules();
    await rm(directory, { recursive: true, force: true });
  }
});
